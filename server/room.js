/**
 * Room Manager - handles room lifecycle, player assignment, and game orchestration
 */

const { Game, START_STACK, evaluateHand } = require('./game');
const { startingChips } = require('./chips');
const crypto = require('crypto');
const logger = require('./logger');
const { BOT_AVATAR, resolveAvatar } = require('./avatars');

const ROOM_RESUME_TTL = 30 * 60 * 1000;
const MAX_PLAYERS = 8;
const MECHANICAL_MAX_PLAYERS = 9;
const MECHANICAL_NEXT_HAND_MS = 20_000;
const RECEIPT_READY_TIMEOUT_MS = 20_000;
const KEEPSAKE_RANK_TYPES = { 7: 'FOUR_OF_A_KIND', 8: 'STRAIGHT_FLUSH', 9: 'ROYAL_FLUSH' };
const KEEPSAKE_PRIORITY = ['ROYAL_FLUSH', 'STRAIGHT_FLUSH', 'FOUR_OF_A_KIND', 'MASSIVE_POT'];

class Room {
  constructor(code, hostId, hostName, hostWs, options = {}) {
    this.code = code;
    this.hostId = hostId;
    this.createdAt = Date.now();
    this.tableStyle = options.tableStyle === 'mechanical' ? 'mechanical' : 'classic';
    const capacity = this.tableStyle === 'mechanical' ? MECHANICAL_MAX_PLAYERS : MAX_PLAYERS;
    const requestedMaxPlayers = Number(options.maxPlayers) || capacity;
    this.maxPlayers = Math.min(Math.max(2, requestedMaxPlayers), capacity);
    this.startStack = options.startStack || START_STACK;
    this.sb = options.sb || 10;
    this.bb = options.bb || 20;
    this.gameMode = options.gameMode || 'classic';
    this.shortDeck = options.shortDeck || false;
    this.allInOrFold = options.allInOrFold || false;
    this.userStore = options.userStore || null;

    this.players = new Map();
    this.spectators = new Map();
    this.game = null;
    this.gameRunning = false;
    this.handNum = 0;
    this.scoreboard = new Map();
    this.handStartStacks = new Map();
    this.handSnapshots = [];
    this.scoreboardImbalanceReports = [];
    this.autoStartTimer = null;
    this.nextHandTimer = null;
    this.nextReceipt = null;
    this.lastVacantAt = null;

    this.addPlayer(hostId, hostName, hostWs);
  }

  addBot(requesterId) {
    if (requesterId !== this.hostId) return '只有房主可以添加人机';
    if (this.gameRunning) return '请在等待房间中添加人机';
    if (this.players.size >= this.maxPlayers) return '房间已满';
    const number = [...this.players.values()].filter(p => p.isBot).length + 1;
    this.addPlayer(crypto.randomUUID(), '人机 ' + number, null, true);
    return null;
  }

  getScoreEntry(scores, player) {
    const key = this.tableStyle === 'mechanical' && player._username
      ? `account:${player._username}`
      : player.id;
    if (!scores.has(key)) {
      scores.set(key, { id: player.id, name: player.name, score: 0 });
    }
    return scores.get(key);
  }

  updateScoreIdentity(player) {
    const score = this.getScoreEntry(this.scoreboard, player);
    score.id = player.id;
    score.name = player.name;
    if (this.tableStyle === 'mechanical') score.avatar = player.avatar;
  }

  addPlayer(id, name, ws, isBot = false) {
    if (this.players.size >= this.maxPlayers) return false;
    if (this.players.has(id)) return false;

    this.lastVacantAt = null;
    this.spectators.delete(id);

    if (!this.hostId && !isBot) this.hostId = id;
    const player = {
      id,
      name,
      ws,
      stack: this.startStack,
      ...(this.tableStyle === 'mechanical' && {
        chips: startingChips(this.startStack),
        ...(this.game?.handNum && { joinsFromHand: this.game.handNum + 1 }),
      }),
      ready: isBot,
      isBot,
      connected: true,
      _username: ws?._username || null,
      avatar: isBot ? BOT_AVATAR : resolveAvatar(ws?._playerAvatar, ws?._username || id),
      avatarColor: ws?._playerColor || null,
      cardBack: ws?._playerCardBack || 'default-blue',
      pet: ws?._playerPet || '',
      publicProfile: this.getPublicProfileForUsername(ws?._username),
    };
    this.players.set(id, player);
    this.updateScoreIdentity(player);

    this.broadcast('room:playerJoined', {
      code: this.code,
      tableStyle: this.tableStyle,
      playerId: id,
      name,
      playerCount: this.players.size,
      maxPlayers: this.maxPlayers,
    });

    ws?.send(JSON.stringify({
      type: 'room:state',
      data: { code: this.code, hostId: this.hostId, gameRunning: this.gameRunning, tableStyle: this.tableStyle },
    }));

    logger.info('ROOM', 'player_join', {
      roomCode: this.code,
      playerId: id,
      playerName: name,
      playerCount: this.players.size,
      msg: `${name} 加入房间 ${this.code}`,
    });

    this.broadcastPlayerList();
    this.broadcastScoreboard();
    return true;
  }

  addSpectator(id, name, ws) {
    this.lastVacantAt = null;

    if (this.spectators.has(id)) {
      const spec = this.spectators.get(id);
      if (spec.ws && spec.ws !== ws && spec.ws.readyState === 1) {
        try { spec.ws.close(); } catch {}
      }
      spec.ws = ws;
      spec.name = name;
      spec.connected = true;
      spec._username = ws._username || spec._username || null;
      this.sendSpectatorState(id, ws);
      this.broadcastPlayerList();
      this.broadcastScoreboard();
      return true;
    }

    this.spectators.set(id, {
      id,
      name,
      ws,
      connected: true,
      _username: ws._username || null,
    });

    this.broadcast('room:spectatorJoined', {
      code: this.code,
      tableStyle: this.tableStyle,
      playerId: id,
      name,
      spectatorCount: this.spectators.size,
    });
    this.broadcastPlayerList();
    this.sendSpectatorState(id, ws);
    this.broadcastScoreboard();
    return true;
  }

  removeSpectator(id) {
    const spec = this.spectators.get(id);
    if (!spec) return;
    this.spectators.delete(id);
    this.broadcast('room:spectatorLeft', {
      playerId: id,
      name: spec.name,
      spectatorCount: this.spectators.size,
    });
    this.broadcastPlayerList();
    this._markVacantIfNeeded();
  }

  sendSpectatorState(id, ws) {
    ws.send(JSON.stringify({
      type: 'room:state',
      data: { code: this.code, hostId: this.hostId, gameRunning: this.gameRunning, tableStyle: this.tableStyle, isSpectator: true },
    }));

    ws.send(JSON.stringify({ type: 'room:players', data: this.getPlayerList() }));

    if (this.game && this.gameRunning && this.tableStyle !== 'mechanical') {
      const state = this.game.getStateForSpectator();
      ws.send(JSON.stringify({ type: 'game:state', data: state }));
    }
  }

  maskHostHand(state) {
    return {
      ...state,
      players: state.players.map(player => player.id === this.hostId
        ? { ...player, hand: player.hand.map((card, index) => index === player.shownHoleIndex ? card : null) }
        : player),
    };
  }

  getSpectatorGameState(game) {
    const state = game.getStateForSpectator();
    return this.tableStyle === 'mechanical' ? this.maskHostHand(state) : state;
  }

  isWaitingForHand(player) {
    return !!this.game && player?.joinsFromHand > this.game.handNum;
  }

  sendMechanicalTableState(ws) {
    if (this.tableStyle !== 'mechanical') return;
    const player = this.players.get(ws._playerId);
    const seated = player?.ws === ws;
    const waiting = seated && this.isWaitingForHand(player);
    let state;
    if (this.game) {
      state = seated && !waiting ? this.game.getStateForPlayer(player.id) : this.getSpectatorGameState(this.game);
      if (waiting) {
        delete state.isSpectatorView;
        // An account can leave and take another seat before its previous hand ends.
        const previousSeat = state.players.find(entry => entry.id === player.id);
        if (previousSeat) {
          previousSeat.hand = [];
          previousSeat.folded = true;
        }
      }
    } else {
      state = {
        tableStyle: this.tableStyle, sb: this.sb, bb: this.bb, handNum: this.handNum,
        phase: 'idle', players: [], community: [], pot: 0, currentIdx: -1,
      };
    }
    if (seated && !state.myChips) state.myChips = player.chips.slice();
    if (!seated) state.isSpectatorView = true;
    ws.send(JSON.stringify({ type: 'game:state', data: state }));
  }

  sendMechanicalInteractionState(ws, message) {
    if (this.tableStyle !== 'mechanical' || this.players.get(ws._playerId)?.ws !== ws) return;
    const state = this.userStore?.mechanicalInteractionState(ws._username);
    if (state) ws.send(JSON.stringify({ type: 'room:mechanicalInteractionState', data: { code: this.code, ...state, message } }));
  }

  disconnectPlayer(id) {
    const player = this.players.get(id);
    if (!player) return false;

    player.connected = false;
    this.skipReceiptView(id);

    if (this.game && this.gameRunning) {
      this.game.handleDisconnect(id);
    }

    logger.warn('ROOM', 'player_disconnect', {
      roomCode: this.code,
      playerId: id,
      playerName: player.name,
      gameRunning: !!this.gameRunning,
      msg: `${player.name} 断线，等待重连（15分钟）[房间 ${this.code}]`,
    });

    this.broadcast('room:playerDisconnected', {
      playerId: id,
      name: player.name,
      playerCount: this.players.size,
    });
    this.broadcastPlayerList();
    this._markVacantIfNeeded();
    return true;
  }

  removePlayer(id) {
    const player = this.players.get(id);
    if (!player) return false;

    this.players.delete(id);
    this.skipReceiptView(id);

    if (this.game && this.gameRunning) {
      this.game.handleDisconnect(id);
    }

    logger.info('ROOM', 'player_leave', {
      roomCode: this.code,
      playerId: id,
      playerName: player.name,
      msg: `${player.name} 离开房间 ${this.code}`,
    });

    this.broadcast('room:playerLeft', {
      playerId: id,
      name: player.name,
      playerCount: this.players.size,
    });

    if (this.hostId === id) this.hostId = null;
    if (!this.hostId) {
      const first = [...this.players.values()].find(p => !p.isBot);
      if (!first) {
        this.players.clear();
        this.broadcastPlayerList();
        this._markVacantIfNeeded();
        return true;
      }
      this.hostId = first.id;
      this.broadcast('room:hostChanged', { hostId: this.hostId });
      if (first.ws && first.ws.readyState === 1) {
        first.ws.send(JSON.stringify({
          type: 'room:state',
          data: { code: this.code, hostId: this.hostId, gameRunning: this.gameRunning, tableStyle: this.tableStyle },
        }));
      }
    }

    this.broadcastPlayerList();
    this._markVacantIfNeeded();
    return true;
  }

  handleReconnect(id, ws) {
    const player = this.players.get(id);
    if (!player) return false;

    if (player.ws && player.ws !== ws && player.ws.readyState === 1) {
      try { player.ws.close(); } catch {}
    }

    player.ws = ws;
    player.connected = true;
    player.name = ws.playerName || player.name;
    player._username = ws._username || player._username || null;
    player.avatar = ws._playerAvatar || player.avatar;
    player.avatarColor = ws._playerColor || player.avatarColor || null;
    player.cardBack = ws._playerCardBack || player.cardBack || 'default-blue';
    player.pet = ws._playerPet || player.pet || '';
    player.publicProfile = this.getPublicProfileForUsername(player._username);
    if (this.tableStyle === 'mechanical') this.updateScoreIdentity(player);
    this.lastVacantAt = null;

    logger.info('ROOM', 'player_reconnect', {
      roomCode: this.code,
      playerId: id,
      playerName: player.name,
      gameRunning: !!this.gameRunning,
      msg: `${player.name} 重连成功 [房间 ${this.code}]`,
    });

    ws.send(JSON.stringify({
      type: 'room:state',
      data: { code: this.code, hostId: this.hostId, gameRunning: this.gameRunning, tableStyle: this.tableStyle },
    }));
    this.broadcastPlayerList();
    this.broadcastScoreboard();

    if (this.game && this.gameRunning && !this.isWaitingForHand(player)) {
      this.game.handleReconnect(id, ws);
    }

    return true;
  }

  restoreUserSession(username, ws) {
    if (!username) return null;

    for (const player of this.players.values()) {
      if (player._username === username) {
        this.handleReconnect(player.id, ws);
        return {
          room: this,
          playerId: player.id,
          name: player.name,
          isSpectator: false,
        };
      }
    }

    for (const spectator of this.spectators.values()) {
      if (spectator._username === username) {
        this.addSpectator(spectator.id, spectator.name, ws);
        return {
          room: this,
          playerId: spectator.id,
          name: spectator.name,
          isSpectator: true,
        };
      }
    }

    return null;
  }

  setReady(id, ready) {
    const player = this.players.get(id);
    if (!player || this.gameRunning) return;
    player.ready = ready;
    this.broadcastPlayerList();
  }

  startGame(starterId) {
    if (this.gameRunning) return;
    if (starterId !== this.hostId) return;

    const connected = [...this.players.values()].filter((p) => p.connected);
    if (connected.filter((p) => p.stack > 0).length < 2) {
      this.sendTo(starterId, 'room:error', { message: '至少需要 2 名玩家' });
      return;
    }

    this.clearNextHand();
    this.checkScoreboardBalanceBeforeHand();

    this.gameRunning = true;

    const gamePlayers = connected.map((p) => ({
      id: p.id,
      name: p.name,
      stack: p.stack,
      chips: p.chips,
      connected: true,
      isBot: !!p.isBot,
      _username: p._username || null,
      avatar: resolveAvatar(p.avatar, p._username || p.id),
      avatarColor: p.avatarColor || null,
      cardBack: p.cardBack || 'default-blue',
      pet: p.pet || p.publicProfile?.pet || '',
      publicProfile: p.publicProfile || this.getPublicProfileForUsername(p._username),
    }));

    this.game = new Game(gamePlayers, {
      sb: this.sb,
      bb: this.bb,
      startStack: this.startStack,
      shortDeck: this.shortDeck,
      allInOrFold: this.allInOrFold,
      gameMode: this.gameMode,
      tableStyle: this.tableStyle,
    });
    const game = this.game;
    game.roomCode = this.code;        // inject roomCode for gameLogger
    this.game.handNum = this.handNum;

    logger.info('ROOM', 'game_start', {
      roomCode: this.code,
      playerCount: gamePlayers.length,
      players: gamePlayers.map((p) => p.name),
      config: { sb: this.sb, bb: this.bb, startStack: this.startStack, mode: this.gameMode },
      msg: `游戏开始 [房间 ${this.code}]，${gamePlayers.length}人参与`,
    });

    game.onBroadcast = (type, data) => {
      if (type === 'game:state') return;
      if (type === 'game:handEnd' && this.tableStyle === 'mechanical') {
        const id = crypto.randomUUID();
        const waiting = new Set([...this.players.values()]
          .filter(p => p.connected && !p.isBot && p.ws?.readyState === 1 &&
            !this.isWaitingForHand(p) &&
            game.players.some(active => active.id === p.id)).map(p => p.id));
        const showHandPlayerIds = game.players.filter(p => !p.isBot && p.hand.length === 2 &&
          (p.folded || (game.phase !== 'showdown' && game.winners.some(winner => winner.id === p.id))))
          .map(p => p.id);
        const settlement = { ...data, winners: data.winners.map(winner => ({ ...winner })), showHandPlayerIds };
        const snapshot = game.getStateForSpectator();
        const keepsakes = this.collectKeepsakeReceipts(game, id, snapshot);
        if (keepsakes.length) {
          const featured = keepsakes.reduce((best, entry) =>
            KEEPSAKE_PRIORITY.indexOf(entry.triggerType) < KEEPSAKE_PRIORITY.indexOf(best.triggerType) ? entry : best);
          settlement.keepsake = { ...featured, recipients: keepsakes.map(({ ownerId, name, stamp }) => ({ ownerId, name, stamp })) };
        }
        const receipt = this.nextReceipt = {
          id, waiting, ready: new Set(), snapshot, settlement,
          approvers: keepsakes.map(entry => entry.ownerId), votes: new Set(),
        };
        data = { ...settlement, receiptId: id, nextHand: this.receiptVotes(receipt) };
      }
      this.broadcast(type, data);
    };

    game.broadcastState = () => {
      if (this.tableStyle === 'mechanical') {
        for (const player of this.players.values()) {
          if (player.connected && player.ws?.readyState === 1) {
            this.sendMechanicalTableState(player.ws);
          }
        }
      } else {
        for (const p of game.players) {
          if (p._ws && p.connected && p._ws.readyState === 1) {
            const state = game.getStateForPlayer(p.id);
            p._ws.send(JSON.stringify({ type: 'game:state', data: state }));
          }
        }
      }

      if (this.spectators.size > 0) {
        const specState = this.getSpectatorGameState(game);
        const msg = JSON.stringify({ type: 'game:state', data: specState });
        for (const spectator of this.spectators.values()) {
          if (spectator.ws && spectator.ws.readyState === 1) spectator.ws.send(msg);
        }
      }

      if (this.game === game && this.isCurrentHandSettled(game)) this.broadcastScoreboard();
    };

    game.onGameEnd = () => {
      if (!this.gameRunning || this.game !== game) return;
      if (game.winners.length > 0 && this.onStatsReport) {
        this.onStatsReport(game);
      }

      this.settleFinishedHand();

      const receipt = this.nextReceipt;
      if (!receipt || !receipt.waiting.size) this.startNextHandCountdown(receipt);
      else receipt.timer = setTimeout(() => this.startNextHandCountdown(receipt), RECEIPT_READY_TIMEOUT_MS);
    };

    for (const gp of game.players) {
      const rp = this.players.get(gp.id);
      if (rp) gp._ws = rp.ws;
    }
    this.handStartStacks = new Map(game.players.map((p) => [p.id, p.stack]));

    this.broadcast('room:gameStarted', {});
    this.broadcastScoreboard();
    game.startHand();
  }

  clearNextHand() {
    clearTimeout(this.nextHandTimer);
    clearTimeout(this.nextReceipt?.timer);
    this.nextHandTimer = this.nextReceipt = null;
  }

  receiptClock(receipt) {
    return {
      receiptId: receipt.id,
      nextHandDelay: MECHANICAL_NEXT_HAND_MS / 1000,
      deadline: receipt.deadline ?? null,
      remainingMs: receipt.deadline ? Math.max(0, receipt.deadline - Date.now()) : null,
      canStart: this.canStartHand(),
      nextHand: this.receiptVotes(receipt),
    };
  }

  receiptVotes(receipt) {
    return { approvers: receipt.approvers, confirmed: [...receipt.votes] };
  }

  startNextHandCountdown(receipt) {
    if (receipt !== this.nextReceipt || this.nextHandTimer || receipt?.deadline) return;
    const duration = receipt ? MECHANICAL_NEXT_HAND_MS : 15_000;
    if (receipt) {
      clearTimeout(receipt.timer);
      if (receipt.approvers.length && receipt.votes.size === receipt.approvers.length && this.canStartHand()) {
        this.startGame(this.hostId);
        return;
      }
      receipt.deadline = Date.now() + duration;
    }
    this.nextHandTimer = setTimeout(() => {
      this.nextHandTimer = null;
      if (this.canStartHand()) this.startGame(this.hostId);
      else if (receipt) this.broadcast('game:waitingForNext', this.receiptClock(receipt));
    }, duration);
    this.broadcast('game:waitingForNext', receipt ? this.receiptClock(receipt) : { nextHandDelay: duration / 1000 });
  }

  sendPendingReceipt(ws) {
    const receipt = this.nextReceipt;
    if (!receipt) return;
    const player = this.players.get(ws._playerId);
    const chips = !ws.isSpectator && player?.ws === ws ? player.chips : undefined;
    const ownsKeepsake = !!(chips && this.userStore?.getKeepsake(ws._username, receipt.id));
    ws.send(JSON.stringify({ type: 'game:receipt', data: {
      ...this.receiptClock(receipt), hostId: this.hostId,
      snapshot: ws.isSpectator ? this.maskHostHand(receipt.snapshot) : receipt.snapshot,
      settlement: receipt.settlement, ownsKeepsake,
      ...(chips && { myChips: chips.slice() }),
    }}));
  }

  collectKeepsakeReceipts(game, id, snapshot) {
    const keepsakes = [];
    if (!this.userStore || game.players.some(player => player.isBot)) return keepsakes;
    const won = new Map(game.winners.map(entry => [entry.id, entry]));
    const returned = new Map(game.refunds.map(entry => [entry.id, entry.amount]));
    const recordedAt = Date.now();
    const results = snapshot.players.map(player => ({
      id: player.id, name: player.name, folded: player.folded, handRank: player.handRank,
      totalBet: player.totalBet, hand: [],
      delta: (won.get(player.id)?.amount ?? 0) + (returned.get(player.id) ?? 0) - player.totalBet,
    }));
    const settlement = {
      winners: game.winners.map(({ id, name, amount, hand }) => ({ id, name, amount, hand })),
      refunds: game.refunds.map(({ id, amount }) => ({ id, amount })),
    };
    for (const player of game.players) {
      if (!player._username || player.hand.length !== 2) continue;
      const award = won.get(player.id);
      const matchedBet = player.totalBet - (returned.get(player.id) ?? 0);
      const net = (award?.amount ?? 0) - matchedBet;
      const rank = award || game.showdownRanks?.has(player.id)
        ? evaluateHand([...player.hand, ...game.community]) : null;
      const triggerType = KEEPSAKE_RANK_TYPES[rank?.rank] ?? (award && net >= 2000 ? 'MASSIVE_POT' : null);
      const stamp = triggerType === 'MASSIVE_POT' ? '大底池制霸' : rank?.name;
      if (!triggerType) continue;
      const record = {
        id, recordedAt, roomCode: this.code, triggerType, stamp, net, ownerId: player.id, settlement,
        snapshot: {
          handNum: snapshot.handNum, phase: snapshot.phase, pot: snapshot.pot, community: snapshot.community,
          dealerIdx: snapshot.dealerIdx, sbIdx: snapshot.sbIdx, bbIdx: snapshot.bbIdx,
          players: results.map(row => row.id === player.id ? { ...row, hand: player.hand.slice() } : row),
        },
      };
      const saved = this.userStore.saveKeepsake(player._username, record);
      // The table receives only the printed theme and its owner, never the archive snapshot.
      keepsakes.push({ ownerId: player.id, name: player.name, triggerType, stamp, recordedAt, roomCode: this.code });
      if (saved && this.players.get(player.id)?.ws?._username === player._username) {
        this.sendTo(player.id, 'archive:earned', { code: this.code, record });
      }
    }
    return keepsakes;
  }

  skipReceiptView(playerId, ws) {
    if (ws && this.players.get(playerId)?.ws !== ws) return;
    const receipt = this.nextReceipt;
    if (receipt?.waiting.delete(playerId) && !receipt.waiting.size && !this.gameRunning) this.startNextHandCountdown(receipt);
  }

  handleReceiptReady(playerId, receiptId) {
    const receipt = this.nextReceipt;
    const player = this.players.get(playerId);
    if (!receipt || receipt.id !== receiptId || !player?.connected || player.isBot) return;
    receipt.ready.add(playerId);
    this.skipReceiptView(playerId);
  }

  handleReceiptShowHand(playerId, receiptId) {
    const receipt = this.nextReceipt;
    const seated = this.players.get(playerId);
    if (!receipt || receipt.id !== receiptId || this.gameRunning || !seated?.connected || seated.isBot ||
        this.isWaitingForHand(seated)) return;
    if (receipt.deadline && Date.now() >= receipt.deadline) return;
    if (!receipt.settlement.showHandPlayerIds.includes(playerId)) return;
    const printedPlayer = receipt.snapshot.players.find(p => p.id === playerId);
    const player = this.game.players.find(p => p.id === playerId);
    if (!printedPlayer || !player || printedPlayer.hand.filter(Boolean).length === 2) return;
    printedPlayer.hand = player.hand.slice();
    const award = receipt.settlement.winners.find(winner => winner.id === playerId);
    if (award) award.revealedRank = this.game.getRevealedRank(player.hand);
    this.broadcast('game:handShown', {
      receiptId, playerId, name: printedPlayer.name, hand: printedPlayer.hand, rank: award?.revealedRank,
    }, { toSpectators: playerId !== this.hostId });
  }

  handleNextHand(playerId, receiptId) {
    if (this.gameRunning) return;
    const receipt = this.nextReceipt;
    if (receipt ? receipt.id !== receiptId || !receipt.ready.has(playerId) : !this.nextHandTimer) return;
    if (receipt?.approvers.length) {
      if (!receipt.approvers.includes(playerId) || !this.players.get(playerId)?.connected || receipt.votes.has(playerId)) return;
      receipt.votes.add(playerId);
      if (receipt.deadline && receipt.votes.size === receipt.approvers.length && this.canStartHand()) {
        this.startGame(this.hostId);
      } else {
        this.broadcast('game:receiptProgress', this.receiptClock(receipt));
      }
      return;
    }
    if (playerId !== this.hostId) return;
    if (this.canStartHand()) this.startGame(this.hostId);
    else this.sendTo(playerId, 'room:error', { message: '至少需要 2 名玩家' });
  }

  resumeExpiredMechanicalCountdown() {
    if (this.nextHandTimer || !this.nextReceipt?.deadline ||
        Date.now() < this.nextReceipt.deadline || !this.canStartHand()) return;
    this.startGame(this.hostId);
  }

  settleFinishedHand() {
    if (!this.game || !this.gameRunning) return;
    let stacksRefilled = false;
    const playerSnapshots = [];
    for (const gp of this.game.players) {
      const rp = this.players.get(gp.id);
      const startStack = this.handStartStacks.get(gp.id) ?? this.startStack;
      const delta = gp.stack - startStack;
      const finalStack = gp.stack;
      const score = this.getScoreEntry(this.scoreboard, gp);
      score.name = gp.name;
      score.score += delta;
      playerSnapshots.push({
        id: gp.id,
        name: gp.name,
        startStack,
        finalStack,
        delta,
        refilled: finalStack <= 0,
        nextStack: finalStack <= 0 ? this.startStack : finalStack,
      });
      if (rp && !this.isWaitingForHand(rp)) {
        const refill = gp.stack <= 0;
        const nextStack = refill ? this.startStack : gp.stack;
        rp.stack = nextStack;
        gp.stack = nextStack;
        if (gp.chips) {
          if (refill) gp.chips = startingChips(nextStack);
          rp.chips = gp.chips.slice();
        }
        if (refill) {
          gp.folded = false;
          gp.allIn = false;
          gp.bet = 0;
        }
        stacksRefilled = stacksRefilled || refill;
      }
    }
    this.handNum = this.game.handNum;
    this.gameRunning = false;
    this.recordHandSnapshot(playerSnapshots);
    this.broadcastScoreboard();
    if (this.game.broadcastState) this.game.broadcastState();
    if (stacksRefilled) this.broadcastPlayerList();
  }

  recordHandSnapshot(players) {
    const snapshot = {
      roomCode: this.code,
      handNum: this.game?.handNum ?? this.handNum,
      recordedAt: Date.now(),
      players: players.map((player) => ({ ...player })),
      scoreboard: this.getScoreboard().map((score) => ({ ...score })),
    };
    this.handSnapshots.push(snapshot);
    if (this.handSnapshots.length > 8) {
      this.handSnapshots.splice(0, this.handSnapshots.length - 8);
    }
  }

  getLastHandSnapshotsForReport() {
    const snapshots = this.handSnapshots
      .slice(-2)
      .map((snapshot) => ({
        ...snapshot,
        players: snapshot.players.map((player) => ({ ...player })),
        scoreboard: snapshot.scoreboard.map((score) => ({ ...score })),
      }));
    while (snapshots.length < 2) {
      snapshots.unshift({ missing: true, label: '没有' });
    }
    return snapshots;
  }

  checkScoreboardBalanceBeforeHand() {
    const scores = this.getScoreboard().map((score) => ({ ...score }));
    const total = scores.reduce((sum, score) => sum + Number(score.score || 0), 0);
    if (total === 0) return null;

    const report = {
      id: crypto.randomUUID(),
      roomCode: this.code,
      hostId: this.hostId,
      hostName: this.players.get(this.hostId)?.name || '',
      nextHandNum: this.handNum + 1,
      total,
      createdAt: Date.now(),
      players: [...this.players.values()].map((player) => ({
        id: player.id,
        name: player.name,
        stack: player.stack,
        connected: !!player.connected,
      })),
      scoreboard: scores,
      handSnapshots: this.getLastHandSnapshotsForReport(),
    };

    this.scoreboardImbalanceReports.push(report);
    if (this.scoreboardImbalanceReports.length > 20) {
      this.scoreboardImbalanceReports.splice(0, this.scoreboardImbalanceReports.length - 20);
    }
    if (this._registry && typeof this._registry.recordScoreboardImbalance === 'function') {
      this._registry.recordScoreboardImbalance(report);
    }

    logger.error('ROOM', 'scoreboard_imbalance', {
      reportId: report.id,
      roomCode: report.roomCode,
      nextHandNum: report.nextHandNum,
      total,
      players: report.players,
      scoreboard: scores,
      msg: `计分板失衡：房间 ${report.roomCode} 第 ${report.nextHandNum} 手开始前，所有玩家盈亏总和为 ${total}（应为 0）`,
    });

    this.broadcast('room:scoreboardImbalance', {
      reportId: report.id,
      roomCode: report.roomCode,
      nextHandNum: report.nextHandNum,
      total: report.total,
      message: `计分板异常：正负分总和为 ${report.total}，已记录到后台。`,
    });
    return report;
  }

  handlePlayerAction(playerId, actionData) {
    if (!this.game || !this.gameRunning) return;
    if (this.spectators.has(playerId) || this.isWaitingForHand(this.players.get(playerId))) return;
    this.game.handleAction(playerId, actionData);
  }

  handleCardsReady(playerId, id) {
    if (this.gameRunning && !this.isWaitingForHand(this.players.get(playerId))) this.game?.acknowledgeCards(playerId, id);
  }

  handleShowHandChoice(playerId, show) {
    if (!this.game || !this.gameRunning) return;
    if (this.spectators.has(playerId)) return;
    this.game.handleShowHandChoice(playerId, !!show);
  }

  sendTo(playerId, type, data) {
    const player = this.players.get(playerId);
    if (player && player.ws && player.ws.readyState === 1) {
      player.ws.send(JSON.stringify({ type, data }));
    }
  }

  updatePlayerCardBack(playerId, cardBack) {
    const nextCardBack = cardBack || 'default-blue';
    const player = this.players.get(playerId);
    if (player) player.cardBack = nextCardBack;

    if (this.game && this.game.players) {
      const gp = this.game.players.find((p) => p.id === playerId);
      if (gp) gp.cardBack = nextCardBack;
      if (this.gameRunning && this.game.broadcastState) {
        this.game.broadcastState();
      }
    }

    this.broadcastPlayerList();
  }

  updatePlayerPublicProfile(playerId, publicProfile, options = {}) {
    const player = this.players.get(playerId);
    if (player && publicProfile) {
      player.publicProfile = publicProfile;
      player.avatar = publicProfile.avatar || player.avatar;
      player.avatarColor = publicProfile.avatarColor || player.avatarColor || null;
      player.pet = publicProfile.pet || '';
    }

    if (this.game && this.game.players) {
      const gp = this.game.players.find((p) => p.id === playerId);
      if (gp && publicProfile) {
        gp.publicProfile = publicProfile;
        gp.avatar = publicProfile.avatar || gp.avatar;
        gp.avatarColor = publicProfile.avatarColor || gp.avatarColor || null;
        gp.pet = publicProfile.pet || '';
      }
      if (!options.silent && this.gameRunning && this.game.broadcastState) {
        this.game.broadcastState();
      }
    }

    if (!options.silent) this.broadcastPlayerList();
  }

  broadcast(type, data = {}, { toSpectators = true } = {}) {
    const msg = JSON.stringify({ type, data });
    for (const player of this.players.values()) {
      if (player.ws && player.ws.readyState === 1) player.ws.send(msg);
    }
    if (!toSpectators) return;
    for (const spectator of this.spectators.values()) {
      if (spectator.ws && spectator.ws.readyState === 1) spectator.ws.send(msg);
    }
  }

  getPlayerList() {
    const players = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      stack: p.stack,
      ...(p.joinsFromHand && { joinsFromHand: p.joinsFromHand }),
      ready: p.ready,
      isBot: !!p.isBot,
      connected: p.connected,
      avatar: resolveAvatar(p.avatar, p._username || p.id),
      avatarColor: p.avatarColor || null,
      cardBack: p.cardBack || 'default-blue',
      pet: p.pet || p.publicProfile?.pet || '',
      publicProfile: p.publicProfile || this.getPublicProfileForUsername(p._username),
    }));
    const spectators = [...this.spectators.values()].map((s) => ({
      id: s.id,
      name: s.name,
    }));
    return { code: this.code, players, spectators, maxPlayers: this.maxPlayers, hostId: this.hostId };
  }

  broadcastPlayerList() {
    this.broadcast('room:players', this.getPlayerList());
  }

  canStartHand() {
    const eligible = [...this.players.values()].filter(p => p.connected && p.stack > 0);
    return eligible.length >= 2 && eligible.some(p => !p.isBot);
  }

  getScoreboard() {
    const scores = new Map([...this.scoreboard.entries()].map(([id, score]) => [id, { ...score }]));

    if (this.game && this.gameRunning && this.isCurrentHandSettled()) {
      for (const gp of this.game.players) {
        const startStack = this.handStartStacks.get(gp.id);
        if (typeof startStack !== 'number') continue;
        const score = this.getScoreEntry(scores, gp);
        score.name = gp.name;
        score.score += gp.stack - startStack;
      }
    }

    return [...scores.values()]
      .map((s) => ({ ...s }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  isCurrentHandSettled(game = this.game) {
    if (!game) return false;
    return (game.winners && game.winners.length > 0) ||
      (game.refunds && game.refunds.length > 0);
  }

  broadcastScoreboard() {
    this.broadcast('room:scoreboard', { scores: this.getScoreboard() });
  }

  getPublicProfileForUsername(username) {
    if (!this.userStore || !username) return null;
    return this.userStore.getPublicProfile(username);
  }

  _markVacantIfNeeded() {
    const hasConnectedPlayers = [...this.players.values()].some((p) => p.connected && !p.isBot);
    const hasConnectedSpectators = [...this.spectators.values()].some((s) => s.connected);
    if (hasConnectedPlayers || hasConnectedSpectators) {
      this.lastVacantAt = null;
      return;
    }
    if (!this.lastVacantAt) this.lastVacantAt = Date.now();
  }

  destroy() {
    if (this.autoStartTimer) clearTimeout(this.autoStartTimer);
    this.clearNextHand();
    if (this.game && this.game.actionTimeout) clearTimeout(this.game.actionTimeout);
    this.game?.clearTurn();
    this.game?.clearCardGate();
    if (this.game && this.game.showHandTimeout) clearTimeout(this.game.showHandTimeout);
    this.broadcast('room:destroyed', {});
    this.players.clear();
    this.spectators.clear();
    this.game = null;
    if (this._registry) {
      this._registry.rooms.delete(this.code);
    }
  }
}

class RoomRegistry {
  constructor(userStore = null) {
    this.rooms = new Map();
    this.playerRoom = new Map();
    this.userStore = userStore;
    this.scoreboardImbalanceReports = [];
  }

  generateCode() {
    let code;
    do {
      code = crypto.randomBytes(3).toString('hex').toUpperCase();
    } while (this.rooms.has(code));
    return code;
  }

  createRoom(hostId, hostName, hostWs, options = {}) {
    const code = this.generateCode();
    const room = new Room(code, hostId, hostName, hostWs, {
      ...options,
      userStore: this.userStore,
    });
    room._registry = this;
    this.rooms.set(code, room);
    this.playerRoom.set(hostId, code);
    return room;
  }

  joinRoom(code, playerId, playerName, ws) {
    const room = this.rooms.get(code);
    if (!room) return { error: '房间不存在' };

    if (room.players.has(playerId)) {
      room.handleReconnect(playerId, ws);
      this.playerRoom.set(playerId, code);
      return { room };
    }

    if (room.players.size >= room.maxPlayers) return { error: '房间已满' };

    const ok = room.addPlayer(playerId, playerName, ws);
    if (!ok) return { error: '无法加入房间' };
    this.playerRoom.set(playerId, code);
    return { room };
  }

  spectateRoom(code, playerId, playerName, ws) {
    const room = this.rooms.get(code);
    if (!room) return { error: '房间不存在' };

    if (room.spectators.has(playerId)) {
      room.addSpectator(playerId, playerName, ws);
      this.playerRoom.set(playerId, code);
      return { room };
    }

    const ok = room.addSpectator(playerId, playerName, ws);
    if (!ok) return { error: '无法观战' };
    this.playerRoom.set(playerId, code);
    return { room };
  }

  restoreUserSession(username, ws) {
    for (const room of this.rooms.values()) {
      const restored = room.restoreUserSession(username, ws);
      if (restored) {
        this.playerRoom.set(restored.playerId, room.code);
        return restored;
      }
    }
    return null;
  }

  leaveRoom(playerId) {
    const code = this.playerRoom.get(playerId);
    if (!code) return;
    const room = this.rooms.get(code);
    if (room) {
      if (room.spectators.has(playerId)) {
        room.removeSpectator(playerId);
      } else {
        room.removePlayer(playerId);
      }
      if (room.players.size === 0 && room.spectators.size === 0) {
        room.destroy();
      }
    }
    this.playerRoom.delete(playerId);
  }

  getRoomForPlayer(playerId) {
    const code = this.playerRoom.get(playerId);
    return code ? this.rooms.get(code) : null;
  }

  getRoomList() {
    return [...this.rooms.values()].map((room) => ({
      code: room.code,
      playerCount: room.players.size,
      spectatorCount: room.spectators.size,
      maxPlayers: room.maxPlayers,
      gameRunning: room.gameRunning,
      hostName: room.players.get(room.hostId)?.name || 'Unknown',
      gameMode: room.gameMode || 'classic',
      tableStyle: room.tableStyle,
    }));
  }

  recordScoreboardImbalance(report) {
    this.scoreboardImbalanceReports.push({
      ...report,
      players: report.players.map((player) => ({ ...player })),
      scoreboard: report.scoreboard.map((score) => ({ ...score })),
      handSnapshots: report.handSnapshots.map((snapshot) => ({
        ...snapshot,
        players: snapshot.players ? snapshot.players.map((player) => ({ ...player })) : [],
        scoreboard: snapshot.scoreboard ? snapshot.scoreboard.map((score) => ({ ...score })) : [],
      })),
    });
    if (this.scoreboardImbalanceReports.length > 50) {
      this.scoreboardImbalanceReports.splice(0, this.scoreboardImbalanceReports.length - 50);
    }
  }

  getScoreboardDiagnostics() {
    return this.scoreboardImbalanceReports
      .slice()
      .reverse()
      .map((report) => ({
        ...report,
        players: report.players.map((player) => ({ ...player })),
        scoreboard: report.scoreboard.map((score) => ({ ...score })),
        handSnapshots: report.handSnapshots.map((snapshot) => ({
          ...snapshot,
          players: snapshot.players ? snapshot.players.map((player) => ({ ...player })) : [],
          scoreboard: snapshot.scoreboard ? snapshot.scoreboard.map((score) => ({ ...score })) : [],
        })),
      }));
  }

  cleanup() {
    for (const [code, room] of this.rooms) {
      const hasConnectedPlayers = [...room.players.values()].some((p) => p.connected && !p.isBot);
      const hasConnectedSpectators = [...room.spectators.values()].some((s) => s.connected);

      if (hasConnectedPlayers || hasConnectedSpectators) {
        room.lastVacantAt = null;
        continue;
      }

      if (!room.lastVacantAt) {
        room.lastVacantAt = Date.now();
        continue;
      }

      if (Date.now() - room.lastVacantAt >= ROOM_RESUME_TTL) {
        room.destroy();
        this.rooms.delete(code);
      }
    }
  }
}

module.exports = { Room, RoomRegistry, ROOM_RESUME_TTL, MAX_PLAYERS };
