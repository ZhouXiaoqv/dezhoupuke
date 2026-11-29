// ===== GAME RENDERER =====
let gameState = null;
let myPlayerId = null;
let myHand = [];
let roomCode = "";
let isHost = false;
let prevPhase = "";
let prevCommunityLen = 0;
let prevPot = 0;
let prevMyHandIds = null; // track my hand cards to avoid re-animating
let lastTurnActionData = null;
let isLayoutTestRoom = false;
window.lastSeatCenters = window.lastSeatCenters || Object.create(null);

function clearMyHandView(resetSignature = true) {
  myHand = [];
  if (resetSignature) {
    prevMyHandIds = null;
    MechanicalTable.clearHandStrength();
  }
  document
    .querySelectorAll("#table-container .my-hand")
    .forEach((el) => el.remove());
  $("handRankLabel")?.classList.remove("visible");
}

function cacheSeatCenter(playerId, seatEl) {
  if (!playerId || !seatEl) return;
  const rect = seatEl.getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  window.lastSeatCenters[String(playerId)] = {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}

function makeLayoutTestCard(rankStr, suit) {
  const suits = ["\u2660", "\u2665", "\u2666", "\u2663"];
  const ranks = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
  return {
    suit,
    rank: ranks.indexOf(rankStr),
    rankStr,
    suitStr: suits[suit],
  };
}

function buildLayoutTestState(tableStyle = "classic") {
  const cardBacks = [
    "default-blue",
    "solid-purple",
    "solid-pink",
    "solid-yellow",
    "solid-black",
    "pattern-diagonal-pop",
    "pattern-geo-party",
    "pattern-night-stars",
  ];
  const pets = ["fox", "cat", "dog", "panda", "bee", "penguin", "lion", "tiger"];
  return {
    handNum: 1,
    phase: "river",
    gameMode: "classic",
    tableStyle,
    pot: 240,
    roundBet: 40,
    minRaise: 20,
    dealerIdx: 4,
    sbIdx: 5,
    bbIdx: 6,
    currentIdx: 2,
    community: [
      makeLayoutTestCard("A", 0),
      makeLayoutTestCard("K", 1),
      makeLayoutTestCard("Q", 2),
      makeLayoutTestCard("J", 3),
      makeLayoutTestCard("10", 0),
    ],
    players: Array.from({ length: tableStyle === "mechanical" ? 9 : 8 }, (_, i) => ({
      id: `layout-ai-${i}`,
      name: `\u7535\u8111 ${i + 1}`,
      stack: 2000 - i * 75,
      bet: i < 2 ? 40 : 20,
      totalBet: i < 2 ? 45 : 25,
      folded: false,
      allIn: false,
      lastAction: "",
      connected: true,
      avatar: PLAYER_AVATARS[(i + 1) % PLAYER_AVATARS.length],
      avatarColor: PLAYER_COLORS[i % PLAYER_COLORS.length],
      cardBack: cardBacks[i % cardBacks.length],
      pet: pets[i % pets.length],
      publicProfile: {
        username: `\u7535\u8111 ${i + 1}`,
        avatar: PLAYER_AVATARS[(i + 1) % PLAYER_AVATARS.length],
        avatarColor: PLAYER_COLORS[i % PLAYER_COLORS.length],
        pet: pets[i % pets.length],
        charm: 12 - i,
        stats: {
          handsPlayed: 80 + i * 9,
          handsWon: 28 + i * 3,
          winRate: Math.round(((28 + i * 3) / (80 + i * 9)) * 100),
          totalProfit: i % 2 === 0 ? 260 - i * 30 : -120 + i * 15,
        },
      },
      hand: [],
    })),
  };
}

function enterLayoutTestRoom() {
  if (!canUseTestRooms() || roomCode) return;
  isLayoutTestRoom = true;
  $("effectPreview").hidden = false;
  isSpectator = true;
  isHost = false;
  roomCode = "LAYOUT";
  lastTurnActionData = null;
  prevMyHandIds = null;
  window._prevOtherHands = {};

  if (typeof hideActions === "function") hideActions();
  if (typeof hideShowHandBar === "function") hideShowHandBar();
  if (typeof hideNextHandBar === "function") hideNextHandBar();
  clearMyHandView();
  $("actionLogToggle")?.classList.remove("visible");
  $("scoreboardToggle")?.classList.remove("visible");
  TableDrawers.reset();
  $("spectatorBadge")?.classList.add("visible");

  const state = buildLayoutTestState();
  prevPhase = state.phase;
  logPrevPhase = state.phase;
  prevCommunityLen = state.community.length;
  prevPot = state.pot;
  showScreen("table");
  renderGame(state);
  toast("\u5df2\u8fdb\u5165\u5e03\u5c40\u6d4b\u8bd5\u623f\u95f4");
}

function leaveLayoutTestRoom() {
  if (!isLayoutTestRoom) return false;
  isLayoutTestRoom = false;
  $("effectPreview").hidden = true;
  isSpectator = false;
  gameState = null;
  roomCode = "";
  lastTurnActionData = null;
  prevPhase = "";
  logPrevPhase = "";
  prevCommunityLen = 0;
  prevPot = 0;
  prevMyHandIds = null;
  window._prevOtherHands = {};

  if (typeof hideActions === "function") hideActions();
  if (typeof hideShowHandBar === "function") hideShowHandBar();
  if (typeof hideNextHandBar === "function") hideNextHandBar();
  $("table")?.querySelectorAll(".seat,.dealer-btn,.blind-btn").forEach((el) => el.remove());
  clearMyHandView();
  if ($("community")) $("community").innerHTML = "";
  if ($("potAmount")) $("potAmount").textContent = "0";
  $("turnLabel")?.classList.remove("visible");
  $("handRankLabel")?.classList.remove("visible");
  $("spectatorBadge")?.classList.remove("visible");
  $("actionLogToggle")?.classList.remove("visible");
  $("scoreboardToggle")?.classList.remove("visible");
  TableDrawers.reset();
  window.Pets3D?.clear();
  showScreen("lobbyScreen");
  toast("\u5df2\u9000\u51fa\u5e03\u5c40\u6d4b\u8bd5\u623f\u95f4");
  return true;
}

// ===== ACTION LOG =====
let logPrevPhase = "";
let logPrevActions = {}; // playerId → lastAction
let logPrevPot = 0;
const tableNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 12 });
const signedTableNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 12, signDisplay: "exceptZero" });

function addLogEntry(name, actionText, amount, pot, actionType) {
  const body = $("actionLogBody");
  // Remove empty placeholder
  const empty = body.querySelector(".action-log-empty");
  if (empty) empty.remove();

  const entry = document.createElement("div");
  entry.className = `log-entry log-${actionType}`;

  entry.innerHTML = '<span class="log-name"></span><span class="log-detail"><span class="log-action-tag"></span></span><span class="log-pot"></span>';
  const label = entry.querySelector(".log-name");
  label.textContent = label.title = name;
  entry.querySelector(".log-action-tag").textContent = actionText;
  if (amount > 0) {
    const paid = document.createElement("span");
    paid.className = "log-amount";
    paid.textContent = ` ${tableNumber.format(amount)}`;
    entry.querySelector(".log-detail").append(paid);
  }
  const potLabel = entry.querySelector(".log-pot");
  potLabel.textContent = potLabel.title = `底池 ${tableNumber.format(pot)}`;
  body.appendChild(entry);
  TableDrawers.scrollToLatest();

  // Flash the toggle dot
  const dot = $("logDot");
  dot.classList.add("active");
  setTimeout(() => dot.classList.remove("active"), 1500);
}

function addLogPhaseSeparator(phaseName) {
  const body = $("actionLogBody");
  const empty = body.querySelector(".action-log-empty");
  if (empty) empty.remove();

  const sep = document.createElement("div");
  sep.className = "log-phase-sep";
  sep.append(document.createElement("span"));
  sep.firstElementChild.textContent = phaseName;
  body.appendChild(sep);
  TableDrawers.scrollToLatest();
}

function clearActionLog() {
  const body = $("actionLogBody");
  body.innerHTML = '<div class="action-log-empty">等待发牌...</div>';
  $("logResultBar").style.display = "none";
  logPrevPhase = "";
  logPrevActions = {};
  logPrevPot = 0;
}

function showLogResult(winners) {
  const bar = $("logResultBar");
  bar.style.display = "";
  bar.textContent = winners
    .map((w) => `${w.name}「${w.hand || ""}」+${w.amount}`)
    .join("  ");
}

function addLogPhaseIfNeeded(phase) {
  if (!phase || phase === "idle" || phase === logPrevPhase) return;
  const LOG_PHASE_NAMES = {
    preflop: "\u7ffb\u724c\u524d",
    flop: "翻牌圈",
    turn: "转牌圈",
    river: "河牌圈",
    showdown: "\u644a\u724c",
  };
  if (LOG_PHASE_NAMES[phase]) addLogPhaseSeparator(LOG_PHASE_NAMES[phase]);
  logPrevPhase = phase;
}

const ACTION_LOG_LABELS = {
  smallBlind: "\u5c0f\u76f2",
  bigBlind: "\u5927\u76f2",
  fold: "\u5f03\u724c",
  check: "\u8fc7\u724c",
  call: "\u8ddf\u6ce8",
  raise: "\u52a0\u6ce8",
  allin: "全下",
  allinCall: "全下跟注",
  allinRaise: "全下加注",
};

function playActionSound(action) {
  if (action === "fold") SFX.fold();
  else if (action === "check") SFX.check();
  else if (action === "call") SFX.call();
  else if (action === "raise") SFX.raise();
  else if (
    action === "allin" ||
    action === "allinCall" ||
    action === "allinRaise"
  )
    SFX.allin();
}

function playBetFeedback(entry) {
  if (MechanicalTable.enabled() && entry.amount > 0) {
    SFX.wagerChip();
    return;
  }
  const allIn = ["allin", "allinCall", "allinRaise"].includes(entry.action);
  const bigRaise = entry.action === "raise" && entry.raiseBy >= 500;
  if (!MechanicalTable.enabled() && (allIn || bigRaise)) playTableLights(entry.playerId, allIn);
  if (bigRaise) SFX.bigRaise();
  else playActionSound(entry.action);
}

function previewBetFeedback(action) {
  if (!isLayoutTestRoom || !gameState?.players.length) return;
  const player = gameState.players[action === "raise" ? 0 : 4];
  playBetFeedback({ playerId: player.id, action, raiseBy: action === "raise" ? 500 : 0 });
}
$("previewRaise").onclick = () => previewBetFeedback("raise");
$("previewAllIn").onclick = () => previewBetFeedback("allin");

function handleActionLog(entry) {
  if (!entry) return;
  if (!MechanicalTable.enabled()) window.Pets3D?.handleAction(entry);
  addLogPhaseIfNeeded(entry.phase);
  playBetFeedback(entry);
  const timeoutLabel = entry.timedOut ? (entry.action === "fold" ? "超时弃牌" : "超时过牌") : "";
  if (timeoutLabel && MechanicalTable.enabled() && entry.playerId === Net.playerId) {
    MechanicalTable.syncTurn(null);
    hideActions();
  }
  if (timeoutLabel && entry.action === "fold" && MechanicalTable.enabled()) {
    toast(entry.playerId === Net.playerId ? timeoutLabel : `${entry.playerName} ${timeoutLabel}`, "warning");
  }
  addLogEntry(
    entry.playerName || "",
    timeoutLabel || (entry.action === "raise" && entry.raiseBy > 0 && entry.raiseTo === entry.raiseBy ? "下注" :
      ACTION_LOG_LABELS[entry.action]) || entry.action || "",
    entry.amount || 0,
    entry.pot || 0,
    entry.action === "allinCall" || entry.action === "allinRaise"
      ? "allin"
      : entry.action || "action",
  );
  if (!MechanicalTable.enabled() && (entry.amount || 0) > 0) bumpPot();
}

function isMyTurnState(state = gameState) {
  if (!state || state.cardGate || isSpectator || !Net.playerId) return false;
  const me = state.players?.find((p) => p.id === Net.playerId);
  const current = state.players?.[state.currentIdx];
  return (
    !!me &&
    !me.folded &&
    !me.allIn &&
    me.connected !== false &&
    !!current &&
    current.id === Net.playerId &&
    (!MechanicalTable.enabled() || MechanicalTable.canAct(state.turn)) &&
    ["preflop", "flop", "turn", "river"].includes(state.phase)
  );
}

function sendGameAction(action, amount) {
  const deadline = MechanicalTable.enabled() ? gameState?.turn?.deadline : undefined;
  if (deadline !== undefined) MechanicalTable.submitTurn(deadline);
  Net.send("game:action", { action, ...(amount !== undefined && { amount }), ...(deadline !== undefined && { turnDeadline: deadline }) });
}

function buildTurnActionDataFromState(state = gameState) {
  if (!isMyTurnState(state)) return null;
  const me = state.players.find((p) => p.id === Net.playerId);
  const toCall = Math.max(0, (state.roundBet || 0) - (me.bet || 0));
  return {
    playerId: Net.playerId,
    toCall,
    minRaise: (state.roundBet || 0) + (state.minRaise || 0),
    maxRaise: (me.stack || 0) + (me.bet || 0),
    pot: state.pot || 0,
    gameMode: state.gameMode || lastTurnActionData?.gameMode || "classic",
    allInOrFold:
      state.allInOrFold ?? lastTurnActionData?.allInOrFold ?? false,
  };
}

function restoreActionPanelIfMyTurn({ notify = false } = {}) {
  const actionData = buildTurnActionDataFromState();
  if (!actionData) return false;
  const wasActive = $("actionPanel").classList.contains("active");
  lastTurnActionData = { ...lastTurnActionData, ...actionData };
  showActions(lastTurnActionData);
  if (notify && !wasActive) {
    SFX.yourTurn();
    if (navigator.vibrate) navigator.vibrate(60);
  }
  return true;
}

const SEAT_VISUAL_SLOTS = {
  2: [0, 4],
  3: [0, 3, 5],
  4: [0, 2, 4, 6],
  5: [0, 2, 3, 5, 6],
  6: [0, 2, 3, 4, 5, 6],
  7: [0, 1, 2, 3, 5, 6, 7],
  8: [0, 1, 2, 3, 4, 5, 6, 7],
};

function getSeatVisualSlot(seatIndex, playerCount) {
  const slots = SEAT_VISUAL_SLOTS[playerCount] || SEAT_VISUAL_SLOTS[8];
  return slots[seatIndex] ?? seatIndex;
}

function getMySeatEl() {
  if (!Net.playerId) return document.querySelector(".seat-pos-0");
  return (
    [...document.querySelectorAll(".seat")].find(
      (seat) => seat.dataset.playerId === Net.playerId,
    ) || document.querySelector(".seat-pos-0")
  );
}

let tableScores = [];
function renderScoreboard(scores = tableScores) {
  tableScores = scores;
  const body = $("scoreboardBody");
  const seatsById = new Map([...$("table").querySelectorAll(".seat[data-player-id]")].map(seat => [seat.dataset.playerId, seat]));
  if (!scores.length) {
    body.innerHTML =
      '<div class="action-log-empty">&#26242;&#26080;&#35760;&#24405;</div>';
    return;
  }
  body.replaceChildren(...scores.map((s, index) => {
    const row = document.createElement("div");
    row.className = "score-row";
    const score = Number(s.score || 0);
    const cls = score > 0 ? "positive" : score < 0 ? "negative" : "zero";
    row.innerHTML = `<span class="score-avatar" aria-hidden="true"></span><span class="score-name"></span><span class="score-value ${cls}"></span>`;
    const label = row.querySelector(".score-name");
    label.textContent = label.title = s.name || "";
    row.querySelector(".score-value").textContent = signedTableNumber.format(score);
    const portrait = row.querySelector(".score-avatar");
    const medallion = seatsById.get(s.id)?.querySelector(".seat-medallion");
    if (medallion?.hasChildNodes()) portrait.append(...[...medallion.childNodes].map(node => node.cloneNode(true)));
    else if (s.avatar) renderAvatar(portrait, s.avatar);
    else portrait.textContent = Array.from(label.textContent)[0] ?? "";
    if (index === 0 && score > 0) {
      const leader = document.createElement("span");
      leader.className = "score-leader";
      leader.title = "当前领跑";
      label.after(leader);
    }
    return row;
  }));
}

function renderGame(state) {
  gameState = state;
  const table = $("table");
  const mechanical = MechanicalTable.setStyle(state.tableStyle);
  TableDrawers.updateChips(state.myChips);
  const roster = mechanical && roomRoster?.code === roomCode ? roomRoster : null;
  const handPlayers = new Set(state.players.map(player => player.id));
  const seatedIds = roster && new Set(roster.players.map(player => player.id));
  const waiting = new Map(roster?.players
    .filter(player => state.handNum > 0 && player.joinsFromHand > state.handNum)
    .map(player => [player.id, player]));
  const players = roster
    ? [...state.players.map(player => waiting.get(player.id) ?? player),
      ...roster.players.filter(player => !handPlayers.has(player.id))]
    : state.players;
  const focusId = mechanical && isSpectator ? roster?.hostId : Net.playerId;
  const viewerIndex = Math.max(0, players.findIndex(player => player.id === focusId));
  if (mechanical) {
    MechanicalTable.beforeRender(state);
    MechanicalTable.setSeatInvitation(isSpectator, !!roster && roster.players.length < roster.maxPlayers,
      !isSpectator && waiting.has(Net.playerId));
  }

  // Detect phase transitions for sounds/animations
  const phaseChanged = state.phase !== prevPhase;
  const previousCardCount = prevCommunityLen;
  const communityGrew = state.community.length > previousCardCount;
  const potGrew = state.pot > prevPot;
  if (phaseChanged) addLogPhaseIfNeeded(state.phase);

  // Pot bump on increase
  if (!mechanical && potGrew && prevPot > 0) bumpPot();

  // Phase change sounds
  if (phaseChanged) {
    if (!MechanicalTable.animatesArm() && ["flop", "turn", "river"].includes(state.phase)) {
      // Card flip sounds with stagger
      const newCards = state.community.length - prevCommunityLen;
      for (let i = 0; i < newCards; i++) {
        setTimeout(() => SFX.flip(), i * 200 + 100);
      }
    }
    if (state.phase === "showdown") {
      setTimeout(() => SFX.win(), 600);
    }
  }

  // Update tracking
  prevPhase = state.phase;
  logPrevPhase = state.phase;
  prevCommunityLen = state.community.length;
  prevPot = state.pot;

  // Only remove seats/dealer/blinds if player count changed (prevents flickering)
  const mechanicalSeats = mechanical ? MechanicalTable.bindSeats(players, viewerIndex, seatedIds) : null;
  if (mechanical) MechanicalTable.syncTurn(waiting.has(state.turn?.playerId) ? null : state.turn);
  if (!mechanical) {
    const existingSeats = [...table.querySelectorAll(".seat")];
    if (existingSeats.length !== state.players.length ||
        existingSeats.some((seat, i) => seat.dataset.playerId !== state.players[i]?.id)) {
      existingSeats.forEach(seat => seat.remove());
    }
    table.querySelectorAll(".dealer-btn,.blind-btn").forEach(button => button.remove());
  }

  const isMyTurn = !waiting.has(Net.playerId) && isMyTurnState(state);
  if (isMyTurn) table.classList.add("table-your-turn");
  else table.classList.remove("table-your-turn");
  const turnLabel = $("turnLabel");
  if (isMyTurn) turnLabel.classList.add("visible");
  else turnLabel.classList.remove("visible");
  if (!isMyTurn) {
    lastTurnActionData = null;
    if ($("actionPanel").classList.contains("active")) hideActions();
  } else if (!$("actionPanel").classList.contains("active") || (mechanical && phaseChanged)) {
    restoreActionPanelIfMyTurn();
  }

  const me = waiting.has(Net.playerId) ? null : state.players.find((p) => p.id === Net.playerId);
  const viewerCardBack = isSpectator
    ? DEFAULT_CARD_BACK
    : (mechanical && me?.cardBack) || getEquippedCardBack(userProfile);
  // Detect if my hand cards actually changed (new deal vs re-render)
  const currentHandIds =
    me?.hand
      ?.filter((c) => c)
      .map((c) => c.suit + "-" + c.rank)
      .join(",") || "";
  const myHandChanged = currentHandIds !== prevMyHandIds;
  if (me && me.hand && me.hand[0]) {
    myHand = me.hand;
    prevMyHandIds = currentHandIds;
  } else {
    clearMyHandView(false);
  }
  const privateHint = mechanical ? describeOwnHand(state, me) : "";

  // Track which players we've seen cards for (to avoid re-animating other players)
  if (!window._prevOtherHands) window._prevOtherHands = {};

  // Seats
  players.forEach((p, i) => {
    if (mechanical && !mechanicalSeats[i]) return;
    const waitingForHand = waiting.has(p.id);
    const hand = mechanical && isSpectator && p.id === focusId
      ? p.hand?.map((card, index) => index === p.shownHoleIndex ? card : null)
      : p.hand;
    const hasBacks = !p.folded && state.phase !== "idle" && (!mechanical || p.hand?.length > 0);
    const playerBack = getCardBackDef(p.cardBack).id;
    let seat = mechanicalSeats?.[i].seat ?? table.querySelector(`.seat-${i}`);
    const seatExisted = !!seat;

    if (!seatExisted) {
      seat = document.createElement("div");
      const visualSlot = getSeatVisualSlot(i, state.players.length);
      seat.className = `seat seat-${i} seat-pos-${visualSlot}`;
      seat.dataset.playerId = p.id;
    }

    // Update classes
    seat.classList.toggle("folded", !!p.folded || waitingForHand);
    seat.toggleAttribute("data-waiting-for-hand", waitingForHand);
    seat.classList.toggle("disconnected", !p.connected);
    seat.classList.toggle(
      "active",
      !waitingForHand && state.currentIdx === i &&
        !state.cardGate &&
        state.phase !== "showdown" &&
        state.phase !== "idle",
    );
    seat.classList.toggle("seat-allin", !!p.allIn && state.phase !== "idle");
    seat.classList.toggle("winner", p.lastAction === "winner");

    const cardsDiv = seatExisted
      ? p.id === Net.playerId
        ? seat.querySelector(".my-hand") ||
          $("table-container").querySelector(":scope > .my-hand")
        : seat.querySelector(".seat-cards")
      : null;
    const existingInfo = seatExisted
      ? seat.querySelector(".seat-info")
      : null;

    // Rebuild cards only if seat is new or cards changed
    let cardsEl = cardsDiv;
    // For other players: compute card signature to detect changes
    let otherCardSig = "";
    if (p.id !== Net.playerId) {
      if (hand?.some(Boolean) && (!mechanical || !p.folded)) {
        otherCardSig = "f:" + hand.map(card => card ? card.suit + "-" + card.rank : playerBack).join(",");
      } else if (hasBacks) {
        otherCardSig = "b:2:" + playerBack + (mechanical ? ":" + state.handNum : "");
      } else {
        otherCardSig = "e";
      }
    }
    const otherCardsChanged =
      p.id !== Net.playerId
        ? otherCardSig !== (window._prevOtherHands[p.id] || "")
        : false;
    const isMySeat = p.id === Net.playerId;
    const hasMyCards = isMySeat && !!p.hand?.[0] && (!mechanical || !p.folded);
    if (mechanical && isMySeat && !hasMyCards && cardsEl) {
      cardsEl.remove();
      cardsEl = null;
    }
    const needsCardRebuild =
      (!cardsEl && (!isMySeat || hasMyCards)) ||
      (isMySeat ? hasMyCards && myHandChanged : otherCardsChanged);
    if (needsCardRebuild) {
      if (cardsEl) cardsEl.remove();
      cardsEl = document.createElement("div");
      if (isMySeat) cardsEl.className = "my-hand";
      else cardsEl.className = "seat-cards";
      const backFor = slot => createCardBackEl(mechanical
        ? MechanicalTable.deliveryCardBack(p.id, slot, state.handNum) ?? playerBack
        : playerBack);

      if (isMySeat) {
        for (const card of p.hand || []) {
          if (card) {
            const el = createCardEl(card);
            if (!mechanical && myHandChanged) el.classList.add("seat-card-deal");
            cardsEl.appendChild(el);
          }
        }
      } else if (hand?.some(Boolean) && (!mechanical || !p.folded)) {
        const isNew = !cardsDiv;
        for (const [slot, card] of hand.entries()) {
          const el = card
            ? createCardEl(card)
            : backFor(slot);
          if (isNew || otherCardsChanged)
            el.classList.add("card-flip-in");
          cardsEl.appendChild(el);
        }
      } else if (hasBacks) {
        const isNew = !cardsDiv;
        for (let j = 0; j < 2; j++) {
          const el = backFor(j);
          if (!mechanical && (isNew || otherCardsChanged)) {
            el.classList.add("seat-card-deal");
            el.style.animationDelay = `${j * 0.15}s`;
          }
          cardsEl.appendChild(el);
        }
      }
      // Store signature after rebuild
      if (p.id !== Net.playerId)
        window._prevOtherHands[p.id] = otherCardSig;
    }
    if (mechanical && !isMySeat) {
      cardsEl?.classList.toggle("mechanical-spectator-hand", isSpectator && p.id === focusId);
    }

    // Player color and avatar
    const seatColor =
      p.avatarColor || PLAYER_COLORS[i % PLAYER_COLORS.length];
    const seatAvatar =
      p.avatar || PLAYER_AVATARS[i % PLAYER_AVATARS.length];

    // Keep mechanical reel nodes mounted while new snapshots arrive.
    const actionMap = {
      fold: "弃牌",
      check: "过牌",
      call: "跟注",
      raise: "加注",
      allin: "ALL IN",
      winner: "🏆 WIN",
    };
    const actionClass = p.lastAction ? `act-${p.lastAction}` : "";
    const infoEl = existingInfo || document.createElement("div");
    if (!mechanical) {
      infoEl.className = "seat-info";
      infoEl.style.borderLeftWidth = "3px";
      infoEl.style.borderLeftStyle = "solid";
      infoEl.style.borderLeftColor = seatColor;
      if (seat.classList.contains("active")) {
        infoEl.style.borderColor = seatColor;
        infoEl.style.borderLeftColor = seatColor;
        infoEl.style.boxShadow = `0 0 20px ${seatColor}66, 0 0 40px ${seatColor}33`;
      } else if (p.lastAction === "winner") {
        infoEl.style.borderColor = "#40e080";
        infoEl.style.boxShadow = "0 0 24px rgba(64,224,128,0.4)";
      } else {
        infoEl.style.boxShadow = "none";
        infoEl.style.borderColor = "";
      }
      infoEl.innerHTML = `
<div class="seat-name"><span class="seat-medallion"></span><span class="seat-player-name"></span></div>
<div class="seat-stack"></div>
<div class="seat-action"></div>
    `;
    }
    const stack = infoEl.querySelector(".seat-stack");
    const result = state.winners?.find(w => w.id === p.id);
    const shownRank = result?.revealedRank ||
      (state.phase === "showdown" && (result?.hand || (mechanical && p.handRank)));
    if (mechanical) {
      MechanicalTable.updateStack(stack, p, state, mechanicalSeats[i].changed);
      MechanicalTable.updateSeatMarkers(infoEl, waitingForHand ? -1 : i, state);
    } else {
      stack.textContent = p.stack;
      const badge = infoEl.querySelector(".seat-action");
      badge.className = shownRank ? "seat-action revealed-rank"
        : `seat-action ${actionClass} ${p.lastAction ? "seat-action-anim" : ""}`;
      badge.textContent = shownRank ? "🏆 " + shownRank
        : actionMap[p.lastAction] || (p.allIn && state.phase !== "idle" ? "ALL IN" : "");
    }
    const medallion = infoEl.querySelector(".seat-medallion");
    renderAvatar(medallion, seatAvatar);
    medallion.style.borderColor = seatColor;
    const name = infoEl.querySelector(".seat-player-name");
    name.textContent = p.name + (!mechanical && isMySeat ? " (你)" : "");
    if (mechanical) name.title = [p.name, waitingForHand ? "等待下一手" : shownRank || (isMySeat ? privateHint : "")]
      .filter(Boolean).join(" · ");
    infoEl.title = mechanical ? "" : "\u67e5\u770b\u73a9\u5bb6\u4fe1\u606f";
    infoEl.onclick = mechanical ? null : (e) => {
      e.stopPropagation();
      showInteractPanel(p.id, seat, p);
    };

    // Assemble seat if new
    if (!seatExisted) {
      if (p.id === Net.playerId) {
        if (cardsEl) seat.appendChild(cardsEl);
        seat.appendChild(infoEl);
      } else {
        seat.appendChild(infoEl);
        seat.appendChild(cardsEl);
      }
      if (!mechanical && !isMySeat) {
        // Add interact trigger button for other players
        const trigBtn = document.createElement("div");
        trigBtn.className = "interact-trigger";
        trigBtn.textContent = "😊";
        trigBtn.style.right = "4px";
        trigBtn.style.top = "50%";
        trigBtn.style.transform = "translateY(-50%)";
        trigBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          showInteractPanel(p.id, seat, p);
        });
        seat.appendChild(trigBtn);
        if (window.innerWidth > 700) {
          trigBtn.style.display = "none";
          seat.addEventListener(
            "mouseenter",
            () => (trigBtn.style.display = "flex"),
          );
          seat.addEventListener("mouseleave", () => {
            if (!interactPanel.classList.contains("active"))
              trigBtn.style.display = "none";
          });
        } else {
          trigBtn.style.display = "flex";
        }
      }
    } else {
      // Seat existed — re-append rebuilt elements if needed
      if (needsCardRebuild && cardsEl) seat.appendChild(cardsEl);
      if (!existingInfo && infoEl)
        seat.insertBefore(infoEl, seat.firstChild);
    }

    // Bet display
    const existingBet = seat.querySelector(".seat-bet");
    if (p.bet > 0) {
      if (existingBet?.textContent !== String(p.bet)) {
        const bet = existingBet || document.createElement("div");
        bet.className = "seat-bet";
        bet.textContent = p.bet;
        bet.setAttribute("aria-label", `${p.name} 本轮已下注 ${p.bet}`);
        if (!existingBet) seat.appendChild(bet);
        if (!mechanical && !isLayoutTestRoom) SFX.chip();
      }
    } else if (existingBet) {
      existingBet.remove();
    }

    if (!seatExisted) table.appendChild(seat);
    cacheSeatCenter(p.id, seat);
    requestAnimationFrame(() => cacheSeatCenter(p.id, seat));
  });

  // Move my hand cards outside the table (fixed at bottom of screen, Dou Dizhu style)
  const myHandEl = table.querySelector(".my-hand");
  if (!mechanical && myHandEl) {
    const container = $("table-container");
    container.appendChild(myHandEl);
  }

  // Dealer button
  if (!mechanical && state.dealerIdx !== undefined && state.dealerIdx !== null) {
    const dealerSeat = table.querySelector(`.seat-${state.dealerIdx}`);
    if (dealerSeat) {
      const dBtn = document.createElement("div");
      dBtn.className = "dealer-btn";
      dBtn.textContent = "D";
      dBtn.style.position = "absolute";
      dBtn.style.top = "-8px";
      dBtn.style.left = "-4px";
      dealerSeat.appendChild(dBtn);
    }
  }

  // Small blind button — attach to seat
  if (!mechanical && state.sbIdx !== undefined && state.sbIdx !== null) {
    const sbSeat = table.querySelector(`.seat-${state.sbIdx}`);
    if (sbSeat) {
      const sbBtn = document.createElement("div");
      sbBtn.className = "blind-btn blind-sb";
      sbBtn.textContent = "SB";
      sbBtn.style.position = "absolute";
      sbBtn.style.top = "-8px";
      sbBtn.style.right = "-4px";
      sbSeat.appendChild(sbBtn);
    }
  }

  // Big blind button — attach to seat
  if (!mechanical && state.bbIdx !== undefined && state.bbIdx !== null) {
    const bbSeat = table.querySelector(`.seat-${state.bbIdx}`);
    if (bbSeat) {
      const bbBtn = document.createElement("div");
      bbBtn.className = "blind-btn blind-bb";
      bbBtn.textContent = "BB";
      bbBtn.style.position = "absolute";
      bbBtn.style.top = "-8px";
      bbBtn.style.right = "-4px";
      bbSeat.appendChild(bbBtn);
    }
  }

  // Community cards with flip animation
  const comm = $("community");
  for (let i = 0; i < 5; i++) {
    const slot = mechanical ? MechanicalTable.communitySlot(i) : comm;
    const card = state.community[i];
    const backKey = mechanical ? "mechanical-slot" : viewerCardBack;
    const key = JSON.stringify([state.handNum, card ? [card.rank, card.suit] : backKey]);
    const previous = mechanical ? slot.querySelector(".card") : comm.children[i];
    if (previous?.dataset.cardKey === key) continue;
    const el = card
      ? createCardEl(card)
      : mechanical
        ? MechanicalTable.emptyCardSlot()
        : createCardBackEl(viewerCardBack);
    el.dataset.cardKey = key;
    if (!mechanical && card && communityGrew && i >= previousCardCount) {
      el.classList.add("card-flip-in");
      el.style.animationDelay = `${(i - previousCardCount) * 0.2}s`;
    }
    if (previous) previous.replaceWith(el);
    else slot.appendChild(el);
  }

  // Pot
  $("potAmount").textContent = state.pot;

  // Status
  const phaseNames = {
    idle: "等待",
    preflop: "翻牌前",
    flop: "翻牌",
    turn: "转牌",
    river: "河牌",
    showdown: "摊牌",
    show_choice: "亮牌选择",
  };
  $("connDot").className = "connection-dot " + (Net.connected ? "online" : "offline");
  $("handStatus").textContent = `第 ${state.handNum} 手 · ${phaseNames[state.phase] || state.phase}`;

  // Hand rank label
  if (mechanical) $("handRankLabel").classList.remove("visible");
  else updateHandLabel(state);
  if (mechanical) {
    MechanicalTable.render(state, viewerCardBack);
  } else {
    requestAnimationFrame(() => {
      if (gameState === state && $("table-container").classList.contains("active"))
        window.Pets3D?.sync(state);
    });
  }
}

function describeOwnHand(state, me) {
  if (!me || me.folded || !myHand || myHand.length < 2) return "";

  if (state.community.length >= 3) {
    const validCards = [...myHand, ...state.community].filter((c) => c);
    if (validCards.length >= 5) return evaluateHand(validCards).name;
  } else if (state.community.length === 0) {
    const r1 = myHand[0]?.rankStr,
      r2 = myHand[1]?.rankStr;
    if (r1 && r2) {
      const suited = myHand[0].suit === myHand[1].suit;
      return `${r1}${r2}${suited ? " 同花" : ""}`;
    }
  }
  return "";
}

function updateHandLabel(state) {
  const label = $("handRankLabel");
  const hint = describeOwnHand(state, state.players.find((p) => p.id === Net.playerId));
  if (hint) label.textContent = hint;
  label.classList.toggle("visible", !!hint);
}
