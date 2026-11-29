/**
 * Room Message Handlers — room creation, joining, spectating, leaving
 */

const logger = require('../logger');

const EMOTION_BURST = 8;
const EMOTION_REFILL_PER_SEC = 4;

function register(ws, ctx) {
  const { registry, wsManager, wireStatsReporting, userStore } = ctx;

  function requirePlayer() {
    if (!ws._requireLogin()) return false;
    if (!userStore.isPlayer(ws._currentUser.username)) {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: '管理员不能进入房间或查看牌局' } }));
      return false;
    }
    return true;
  }

  ws._on('room:list', () => {
    if (!ws._currentUser) {
      ws.send(JSON.stringify({ type: 'room:list', data: { rooms: [] } }));
      return;
    }
    if (!userStore.isPlayer(ws._currentUser.username)) {
      ws.send(JSON.stringify({ type: 'room:list', data: { rooms: [] } }));
      return;
    }
    ws.send(JSON.stringify({ type: 'room:list', data: { rooms: registry.getRoomList() } }));
  });

  ws._on('room:create', (data) => {
    if (!requirePlayer()) return;

    if (ws._currentRoom) registry.leaveRoom(ws._playerId);

    const options = { ...data.options, tableStyle: data.tableStyle };
    if (data.gameMode === 'turbo') {
      options.sb = 20; options.bb = 40; options.startStack = 1500;
    } else if (data.gameMode === 'shortdeck') {
      options.sb = 10; options.bb = 20; options.startStack = 2000; options.shortDeck = true;
    } else if (data.gameMode === 'highroller') {
      options.sb = 50; options.bb = 100; options.startStack = 10000;
    } else if (data.gameMode === 'allinfold') {
      options.sb = 10; options.bb = 20; options.startStack = 2000; options.allInOrFold = true;
    }

    const room = registry.createRoom(ws._playerId, ws._currentUser.username, ws, options);
    ws._currentRoom = room;
    ws.isSpectator = false;

    const roomPlayer = room.players.get(ws._playerId);
    if (roomPlayer) roomPlayer._username = ws._currentUser.username;

    wireStatsReporting(room);
    logger.info('ROOM', 'room_create', {
      roomCode: room.code,
      host: ws._currentUser.username,
      gameMode: data.gameMode || 'classic',
      msg: `房间 ${room.code} 创建，房主: ${ws._currentUser.username}`,
    });
    ws.send(JSON.stringify({
      type: 'room:created',
      data: { code: room.code, gameMode: data.gameMode || 'classic', tableStyle: room.tableStyle },
    }));
    room.broadcastPlayerList();
    room.sendMechanicalInteractionState(ws);
  });

  function enterRoom(data, watch) {
    if (!requirePlayer()) return;

    const code = String(data?.code || '').toUpperCase().trim();
    if (!code) {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: '请输入房间号' } }));
      return;
    }

    const room = registry.rooms.get(code);
    if (!room) {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: '房间不存在' } }));
      return;
    }
    const seated = room.players.has(ws._playerId);
    const spectating = room.tableStyle === 'mechanical' ? !seated : watch;
    if (ws._currentRoom && (ws._currentRoom !== room || (seated && spectating))) {
      registry.leaveRoom(ws._playerId);
    }

    const result = spectating
      ? registry.spectateRoom(code, ws._playerId, ws._currentUser.username, ws)
      : registry.joinRoom(code, ws._playerId, ws._currentUser.username, ws);
    if (result.error) {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: result.error } }));
      return;
    }
    confirmRoomEntry(room, spectating);
  }

  function confirmRoomEntry(room, isSpectator) {
    ws._currentRoom = room;
    ws.isSpectator = isSpectator;
    ws.send(JSON.stringify({
      type: 'room:joined',
      data: { code: room.code, tableStyle: room.tableStyle, isSpectator, hostId: room.hostId,
        gameRunning: room.gameRunning, receiptPending: !!room.nextReceipt },
    }));
    room.sendMechanicalTableState(ws);
    room.sendMechanicalInteractionState(ws);
    room.sendPendingReceipt(ws);
  }

  ws._on('room:join', data => enterRoom(data, false));
  ws._on('room:spectate', data => enterRoom(data, true));

  ws._on('room:sit', () => {
    if (!requirePlayer()) return;
    const room = ws._currentRoom;
    if (room?.tableStyle !== 'mechanical' || room.spectators.get(ws._playerId)?.ws !== ws) return;
    const result = registry.joinRoom(room.code, ws._playerId, ws._currentUser.username, ws);
    if (result.error) {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: result.error } }));
      return;
    }
    confirmRoomEntry(room, false);
    room.resumeExpiredMechanicalCountdown();
  });

  ws._on('room:leave', () => {
    if (ws._currentUser && !userStore.isPlayer(ws._currentUser.username)) return;
    if (ws._playerId && ws._currentRoom) {
      wsManager.clearPendingDisconnect(ws._playerId);
      registry.leaveRoom(ws._playerId);
      ws._currentRoom = null;
      ws.isSpectator = false;
      ws.send(JSON.stringify({ type: 'room:left', data: {} }));
    }
  });

  ws._on('room:addBot', () => {
    if (!requirePlayer() || !ws._currentRoom) return;
    const message = ws._currentRoom.addBot(ws._playerId);
    if (message) ws.send(JSON.stringify({ type: 'room:error', data: { message } }));
  });

  ws._on('room:start', () => {
    if (!ws._currentUser || !userStore.isPlayer(ws._currentUser.username)) return;
    if (!ws._currentRoom || ws._currentRoom.nextReceipt) return;
    ws._currentRoom.startGame(ws._playerId);
  });

  ws._on('room:mechanicalInteract', data => {
    if (!requirePlayer()) return;
    const room = ws._currentRoom;
    const sender = room?.players.get(ws._playerId);
    if (room?.tableStyle !== 'mechanical' || sender?.ws !== ws) return;
    const target = room.players.get(data?.targetId);
    if (!target?.connected || target.id === ws._playerId) {
      room.sendMechanicalInteractionState(ws, '请选择另一位在桌玩家');
      return;
    }
    const actionId = data?.actionId;
    const { error, profile } = userStore.chargeMechanicalInteraction(ws._username, actionId);
    if (profile) ws.send(JSON.stringify({ type: 'user:profileUpdated', data: { profile } }));
    room.sendMechanicalInteractionState(ws, error);
    if (!error) room.broadcast('room:mechanicalInteract', {
      code: room.code, senderName: sender.name, targetId: target.id, targetName: target.name, actionId,
    });
  });

  ws._on('room:ready', (data) => {
    if (!ws._currentUser || !userStore.isPlayer(ws._currentUser.username)) return;
    if (!ws._currentRoom) return;
    ws._currentRoom.setReady(ws._playerId, !!data.ready);
  });

  // Token bucket: bursts of EMOTION_BURST sends, refilled at EMOTION_REFILL_PER_SEC.
  let emotionTokens = EMOTION_BURST;
  let emotionRefilledAt = Date.now();
  function takeEmotionToken() {
    const now = Date.now();
    emotionTokens = Math.min(
      EMOTION_BURST,
      emotionTokens + ((now - emotionRefilledAt) / 1000) * EMOTION_REFILL_PER_SEC,
    );
    emotionRefilledAt = now;
    if (emotionTokens < 1) return false;
    emotionTokens -= 1;
    return true;
  }

  ws._on('room:interact', (data) => {
    if (!requirePlayer()) return;
    if (!ws._currentRoom) return;
    const room = ws._currentRoom;
    if (room.tableStyle === 'mechanical') {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: '机械牌桌关闭了表情互动' } }));
      return;
    }
    const targetId = data && data.targetId;
    const emotionId = data && data.emotionId;
    if (!targetId || targetId === ws._playerId) {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: '不能给自己发表情' } }));
      return;
    }

    const sender = room.players.get(ws._playerId);
    const target = room.players.get(targetId);
    if (!sender || !target || !sender._username || (!target._username && !target.isBot)) {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: '只能给本局玩家发表情' } }));
      return;
    }

    if (!takeEmotionToken()) {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: '发送太快了，请稍后再试' } }));
      return;
    }

    const result = userStore.sendEmotion(sender._username, target.isBot ? null : target._username, emotionId);
    if (result.error) {
      ws.send(JSON.stringify({ type: 'room:error', data: { message: result.error } }));
      return;
    }

    // Only the target's charm changes publicly; later state broadcasts pick it up.
    if (result.targetPublic && typeof room.updatePlayerPublicProfile === 'function') {
      room.updatePlayerPublicProfile(targetId, result.targetPublic, { silent: true });
    }

    room.broadcast('room:interact', {
      fromId: ws._playerId,
      toId: targetId,
      emotion: result.emotion,
      targetCharm: result.targetPublic ? result.targetPublic.charm : null,
    });

    ws.send(JSON.stringify({
      type: 'user:profileUpdated',
      data: { profile: result.senderProfile },
    }));
    if (result.targetProfile && target.ws && target.ws.readyState === 1) {
      target.ws.send(JSON.stringify({
        type: 'user:profileUpdated',
        data: { profile: result.targetProfile },
      }));
    }
  });
}

module.exports = { register };
