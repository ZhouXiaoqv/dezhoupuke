window.MechanicalLab = (() => {
  const account = "jujku";
  const code = "MECH-LAB";
  const archiveKey = "poker_mechanical_lab_receipts";
  const minSeats = 2;
  const maxSeats = 9;
  const fullStack = 4000;
  const fullChips = [20, 20, 24, 30, 36, 40];
  const zeroChips = [0, 0, 0, 0, 0, 0];
  const denominations = [100, 50, 20, 10, 5, 1];
  const ranks = {
    "皇家同花顺": "As Ks Qs Js Ts 3d 2c",
    "同花顺": "9s 8s 7s 6s 5s Kd 2c",
    "四条": "As Ah Ad Ac 7s 4d 2c",
    "葫芦": "Ks Kh Kd 7s 7h 3d 2c",
    "同花": "As 9s Js 6s 3s Kd 2c",
    "顺子": "9s 8h 7s 6d 5c Kd 2c",
    "三条": "As Ah Ad 8s 6h 3d 2c",
    "两对": "As Ah 8d 8s 6h 3d 2c",
    "一对": "As Ah Kd 8s 6h 3d 2c",
    "高牌": "As Jh Kd 8s 6h 3d 2c",
  };
  const actions = [
    { id: "avatar", name: "丢飞头像" }, { id: "laser", name: "激光烧焦" },
    { id: "knock", name: "敲桌" }, { id: "shakeCards", name: "抖牌" },
    { id: "sprayWater", name: "喷水" }, { id: "sendGift", name: "送礼" },
  ];
  const entry = $("mechanicalLabEntry");
  const panel = $("mechanicalLabPanel");
  const controls = panel.querySelector(".mechanical-lab-controls");
  const target = $("mechanicalLabTarget");
  const status = $("mechanicalLabStatus");
  const addBotKey = panel.querySelector('[data-lab-flow="addBot"]');
  const layoutKey = panel.querySelector('[data-lab-flow="layout"]');
  let session, saved, serial = 0;

  function fitPanel() {
    if (!session || !panel.open) return;
    const controlsBox = controls.getBoundingClientRect();
    const lamp = $("mechanicalStrength").getBoundingClientRect();
    const clearance = Math.floor(lamp.top - controlsBox.top - 12);
    const limit = controlsBox.right > lamp.left && controlsBox.left < lamp.right && clearance >= 160;
    controls.style.setProperty("--lab-clearance", limit ? clearance + "px" : "");
  }

  function confirmState() {
    Net.emit("room:mechanicalInteractionState", {
      code, unlimited: true, cooldownMs: 0, remainingMs: 0,
      actions: actions.slice(0, 3).map(action => ({ ...action, cost: 0 })),
    });
  }

  function parseCard(value) {
    return makeLayoutTestCard(value[0] === "T" ? "10" : value[0], "shdc".indexOf(value[1]));
  }

  function createFixture(rank) {
    const cards = ranks[rank].split(" ");
    const hand = cards.slice(0, 2).map(parseCard);
    const board = cards.slice(2).map(parseCard);
    // Keep the scripted all-in winner ahead of the other seats' distinct cards.
    const deck = [..."QJKT98765432A"].flatMap(value => [..."cdhs"].map(suit => value + suit))
      .filter(card => !cards.includes(card));
    const botHands = Array.from({ length: session.count - 1 }, (_, index) => deck.slice(index * 2, index * 2 + 2).map(parseCard));
    return { rank, hand, board, botHands };
  }

  function seating(fixture) {
    return Array.from({ length: session.count }, (_, index) => ({
      id: index ? "lab-bot-" + index : Net.playerId,
      name: index ? "试验人机 " + index : account,
      avatar: index ? "crt-mech" : userProfile.avatar,
      avatarColor: index ? PLAYER_COLORS[index % PLAYER_COLORS.length] : userProfile.avatarColor,
      cardBack: index ? DEFAULT_CARD_BACK : getEquippedCardBack(userProfile),
      connected: true,
      folded: false,
      allIn: false,
      stack: fullStack,
      totalBet: 0,
      bet: 0,
      lastAction: "",
      hand: index ? [null, null] : fixture.hand,
    }));
  }

  function publish(patch) {
    session.state = { ...session.state, ...patch };
    Net.emit("game:state", session.state);
  }

  function later(callback, delay) {
    const current = session;
    const token = current.scenario;
    const timer = setTimeout(() => {
      current.timers.delete(timer);
      if (session === current && token === current.scenario) callback();
    }, delay);
    current.timers.add(timer);
    return timer;
  }

  function clearTimers() {
    for (const timer of session.timers) clearTimeout(timer);
    session.timers.clear();
  }

  function begin(rank, community = [], phase = "preflop") {
    clearTimers();
    session.scenario++;
    session.runout = session.receipt = session.completed = undefined;
    session.fixture = createFixture(rank);
    MechanicalTable.reset();
    const handNum = ++session.hand;
    session.state = {
      tableStyle: "mechanical", gameMode: "classic", handNum, phase, community,
      players: seating(session.fixture), sb: 10, bb: 20, dealerIdx: 0, sbIdx: 1,
      bbIdx: session.count > 2 ? 2 : 0, currentIdx: -1, turn: null, cardGate: null,
      roundBet: 0, minRaise: 20, pot: 0, potChips: zeroChips, myChips: fullChips,
      winners: [], refunds: [],
    };
    lastTurnActionData = null;
    clearMyHandView();
    hideActions();
    hideShowHandBar();
    hideNextHandBar();
    clearActionLog();
    prevPhase = logPrevPhase = "";
    prevCommunityLen = prevPot = 0;
    window._prevOtherHands = {};
    $("actionLogToggle").classList.add("visible");
    $("scoreboardToggle").classList.add("visible");
    Net.emit("room:scoreboard", { scores: [] });
    publish({});
    confirmState();
    const selected = target.value;
    target.replaceChildren(...session.state.players.slice(1).map(player => new Option(player.name, player.id)));
    if (session.state.players.some(player => player.id === selected)) target.value = selected;
    addBotKey.disabled = session.count === maxSeats;
    layoutKey.textContent = session.count === maxSeats ? "切换双人座" : "切换满座";
  }

  function setSeatCount(count) {
    session.count = count;
    begin("高牌");
    status.textContent = `已重新发牌 · ${count}/${maxSeats} 席 · ${count - 1} 个人机`;
  }

  function showRank(rank) {
    begin(rank, ranks[rank].split(" ").slice(2).map(parseCard), "river");
    status.textContent = rank + " · 灯柱试验";
    const { right, left, bottom } = panel.getBoundingClientRect();
    const lamp = $("mechanicalStrength").getBoundingClientRect();
    if (right > lamp.left && left < lamp.right && bottom > lamp.top) panel.open = false;
  }

  function log(player, action, amount = 0, timedOut = false) {
    Net.emit("game:actionLog", { playerId: player.id, playerName: player.name, action, amount, timedOut,
      phase: session.state.phase, pot: session.state.pot });
  }

  function allIn() {
    begin("三条");
    status.textContent = "全桌全下，正在汇入底池";
    const pot = fullStack * session.count;
    const potChips = fullChips.map(count => count * session.count);
    const id = session.runout = code + "-" + ++serial;
    const players = session.state.players.map(player => ({
      ...player, stack: 0, bet: fullStack, totalBet: fullStack, betChips: fullChips, allIn: true, lastAction: "allin",
    }));
    publish({ players, pot, potChips, myChips: zeroChips, roundBet: fullStack });
    players.forEach(player => log(player, "allinRaise", fullStack));
    later(() => {
      publish({ phase: "river", players: players.map(player => ({ ...player, bet: 0 })), roundBet: 0,
        community: session.fixture.board, cardGate: { id, boardFrom: 0 } });
      status.textContent = "正在补齐公共牌";
    }, 650);
  }

  function printKeepsake(withPayout, previewType) {
    const snapshot = session.state;
    const fixture = session.fixture;
    const result = evaluateHand([...fixture.hand, ...snapshot.community]);
    const previewPayout = previewType === "MASSIVE_POT";
    const hasWinner = withPayout || previewPayout;
    const pot = previewPayout ? fullStack * session.count : snapshot.pot;
    const contribution = previewPayout ? fullStack : snapshot.players[0].totalBet;
    const net = hasWinner ? pot - contribution : 0;
    const stamp = result?.rank >= 7 ? result.name : hasWinner ? "大底池制霸" : "试验纪念";
    const triggerType = previewType ?? ReceiptThemes.typeForStamp(stamp);
    const players = snapshot.players.map((player, index) => {
      const hand = index ? fixture.botHands[index - 1] : fixture.hand;
      return { ...player, hand, handRank: evaluateHand([...hand, ...snapshot.community])?.name,
        stack: withPayout && !index ? pot : player.stack,
        delta: hasWinner ? (index ? -(previewPayout ? fullStack : player.totalBet) : net) : 0 };
    });
    const winners = hasWinner ? [{
      id: players[0].id, name: account, hand: result?.name, amount: pot,
      ...(withPayout && { chips: snapshot.potChips }),
    }] : [];
    if (!withPayout && !result) players[0].handRank = "试验打印";
    // The lab also runs over plain HTTP on local networks, where randomUUID is unavailable.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    const receiptId = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
    const settlement = { winners, refunds: [], receiptId };
    const paper = { ...snapshot, phase: "showdown", pot, players };
    const record = { id: receiptId, ownerId: Net.playerId, roomCode: code, triggerType, stamp, net, recordedAt: Date.now(),
      snapshot: paper, settlement };
    session.receipt = receiptId;
    saved.unshift(record);
    saveArchive();
    Net.emit("archive:earned", { code, record });
    if (withPayout) {
      session.completed = record;
      publish({ ...paper, winners, cardGate: null, currentIdx: -1, turn: null, myChips: snapshot.potChips });
    }
    MechanicalTable.showResult(paper, { ...settlement, keepsake: record }, false, !withPayout);
    status.textContent = (withPayout ? "正在吸筹并打印 · " : "正在打印 · ") + stamp;
  }

  function printNow() {
    if (session.completed) {
      const record = session.completed;
      session.receipt = record.id;
      MechanicalTable.showResult(record.snapshot, { ...record.settlement, keepsake: record }, false, true);
      status.textContent = "补印本手结算 · " + record.stamp;
      return;
    }
    if (session.runout) {
      const { fixture, state } = session;
      begin(fixture.rank, state.community, state.community.length ? "river" : "preflop");
    }
    printKeepsake(false);
  }

  function previewReceipt(type) {
    showRank(RECEIPT_THEMES[type].previewRank);
    printKeepsake(false, type);
  }

  function foldBots() {
    if (session.runout || session.receipt || !session.state.players.some((player, index) => index && !player.folded)) {
      const { fixture, state } = session;
      begin(fixture.rank, state.community, state.community.length ? "river" : "preflop");
    }
    status.textContent = "人机弃牌已排入回收队列";
    session.state.players.slice(1).forEach(({ id }, index) => later(() => {
      const player = session.state.players.find(player => player.id === id);
      if (player.folded) return;
      publish({ players: session.state.players.map(row => row.id === id ? { ...row, folded: true, lastAction: "fold" } : row) });
      log(player, "fold");
    }, index * 90));
  }

  function warning() {
    const { fixture, state } = session;
    if (session.runout || session.receipt || state.players[0].folded || state.players[0].allIn) {
      begin(fixture.rank, state.community, state.community.length ? "river" : "preflop");
    }
    const current = session.state;
    const call = $("mechanicalLabFacingBet").checked;
    const deadline = Date.now() + 5000;
    const turn = { playerId: Net.playerId, deadline, remainingMs: 5000, durationMs: 30_000 };
    const roundBet = current.players[0].bet + (call ? 20 : 0);
    publish({ currentIdx: 0, turn, roundBet });
    Net.emit("game:yourTurn", { ...buildTurnActionDataFromState(), playerId: Net.playerId, turnDeadline: deadline });
    status.textContent = call ? "5 秒警告 · 超时弃牌" : "5 秒警告 · 超时过牌";
    later(() => {
      if (session.state.turn?.deadline === deadline) play(call ? "fold" : "check", 0, true);
    }, 5000);
  }

  function play(action, amount, timedOut = false) {
    const current = session.state;
    if (!current.turn || current.currentIdx !== 0 || !["allin", "fold", "check", "call", "raise"].includes(action)) return;
    if (action === "allin") { allIn(); return; }
    const me = current.players[0];
    const payment = action === "raise" ? amount - me.bet : action === "call" ? current.roundBet - me.bet : 0;
    const request = Number.isFinite(payment) ? Math.max(0, Math.min(me.stack, payment)) : 0;
    const chips = current.myChips.slice();
    let remaining = request;
    denominations.forEach((value, index) => {
      const used = Math.min(chips[index], Math.floor(remaining / value));
      chips[index] -= used;
      remaining -= used * value;
    });
    const paid = request - remaining;
    publish({ currentIdx: -1, turn: null, roundBet: 0, pot: current.pot + paid,
      potChips: current.potChips.map((count, index) => count + current.myChips[index] - chips[index]), myChips: chips,
      players: [{ ...me, stack: me.stack - paid, totalBet: me.totalBet + paid,
        folded: action === "fold", lastAction: action }, ...current.players.slice(1)] });
    hideActions();
    log(me, action, paid, timedOut);
    status.textContent = timedOut ? (action === "fold" ? "超时弃牌" : "超时过牌") : "本轮操作已完成";
  }

  function runAction(actionId, id) {
    const action = actions.find(item => item.id === actionId);
    const player = session.state.players.find(player => player.id === id && id !== Net.playerId);
    if (!action || !player) return;
    Net.emit("room:mechanicalInteract", { code, actionId, senderName: account, targetId: id, targetName: player.name, trial: true });
    status.textContent = action.name + "已加入队列";
  }

  function saveArchive() {
    try { localStorage.setItem(archiveKey, JSON.stringify(saved)); } catch { /* This session can still show its receipts. */ }
  }

  function readArchive() {
    try {
      const stored = JSON.parse(localStorage.getItem(archiveKey) || "[]");
      return Array.isArray(stored) ? stored.filter(record => record?.roomCode === code) : [];
    } catch { return []; }
  }

  function showcase() {
    const { pinnedTicketIds } = session;
    return { pinnedTicketIds, pinnedRecords: saved.filter(record => pinnedTicketIds.includes(record.id)) };
  }

  function setPinned(id, pinned) {
    if (typeof pinned !== "boolean" || !saved.some(record => record.id === id)) return "收藏柜中没有这张票据";
    const slots = session.pinnedTicketIds;
    const current = slots.indexOf(id);
    if (pinned === (current >= 0)) return;
    const index = pinned ? slots.indexOf(null) : current;
    if (index < 0) return "置顶展位已满（4/4），请先取消置顶其他票据";
    slots[index] = pinned ? id : null;
    saveShowcase();
  }

  function saveShowcase() {
    try { localStorage.setItem(archiveKey + "_pinned", JSON.stringify(session.pinnedTicketIds)); } catch {}
  }

  function readShowcase() {
    let ids;
    try { ids = JSON.parse(localStorage.getItem(archiveKey + "_pinned") || "null"); } catch {}
    const pins = Array(4).fill(null);
    for (let i = 0; i < pins.length; i++) {
      const id = Array.isArray(ids) ? ids[i] : null;
      if (id && !pins.includes(id) && saved.some(record => record.id === id)) pins[i] = id;
    }
    return pins;
  }

  function intercepts(type) {
    return !!session && /^(game|room|archive):/.test(type);
  }

  function dispatch(type, data) {
    if (!intercepts(type)) return false;
    const current = session;
    queueMicrotask(() => {
      if (session !== current || !canUseTestRooms()) return;
      if (type === "room:leave") leave();
      else if (type === "room:mechanicalInteract") {
        confirmState();
        runAction(data.actionId, data.targetId);
      }
      else if (type === "game:cardsReady" && session.runout === data.id) {
        session.runout = undefined;
        printKeepsake(true);
      } else if (type === "game:action" && data.turnDeadline === session.state.turn?.deadline) play(data.action, data.amount);
      else if (type === "game:nextHand" && data.receiptId === session.receipt) begin("高牌");
      else if (type === "game:revealHole" && data.handNum === session.state.handNum && !session.state.players[0].folded &&
          session.state.players[0].shownHoleIndex == null && (data.slot === 0 || data.slot === 1)) {
        const [me, ...bots] = session.state.players;
        publish({ players: [{ ...me, shownHoleIndex: data.slot }, ...bots] });
      } else if (type === "archive:list") {
        const after = data.after ?? null;
        const start = after ? saved.findIndex(record => record.id === after) + 1 : 0;
        const page = saved.slice(start, start + 24);
        Net.emit("archive:list", { records: page, after, total: saved.length, ...showcase(),
          next: start + page.length < saved.length ? page.at(-1).id : null });
      } else if (type === "archive:visit") {
        const bot = current.state.players.find(player => player.id === data.targetId && player.id.startsWith("lab-bot-"));
        if (bot) Net.emit("archive:visit", { code, targetId: bot.id, requestId: data.requestId,
          name: bot.name, demo: true, full: data.full === true });
      } else if (type === "archive:pin") {
        const error = setPinned(data.id, data.pinned);
        Net.emit("archive:pin", { id: data.id, error, ...showcase() });
      } else if (type === "archive:remove" && saved.some(record => record.id === data.id)) {
        saved = saved.filter(record => record.id !== data.id);
        session.pinnedTicketIds = session.pinnedTicketIds.map(id => id === data.id ? null : id);
        saveArchive();
        saveShowcase();
        Net.emit("archive:removed", { id: data.id, ...showcase() });
      }
    });
    return true;
  }

  function enter() {
    if (!canUseTestRooms() || roomCode || session) return;
    session = { count: minSeats, hand: 0, scenario: 0, timers: new Set() };
    saved = readArchive();
    session.pinnedTicketIds = readShowcase();
    ReceiptArchive.clear();
    trackRoom(code);
    isSpectator = false;
    isHost = true;
    MechanicalTable.setStyle("mechanical");
    MobileTable.beginEntry(true);
    showScreen("table");
    panel.hidden = false;
    panel.open = true;
    begin("高牌");
    status.textContent = "机械试验房 · 双人座";
  }

  function leave(showLobby = true) {
    if (!session) return false;
    clearTimers();
    session = undefined;
    panel.hidden = true;
    ReceiptArchive.clear();
    trackRoom("");
    gameState = null;
    lastTurnActionData = null;
    isHost = isSpectator = false;
    if (showLobby) showScreen("lobbyScreen");
    return true;
  }

  function key(label, fn, group, data) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset[group] = data;
    button.addEventListener("click", () => { if (session && canUseTestRooms()) fn(); });
    return button;
  }

  $("mechanicalLabActions").append(...actions.map(({ id, name }) => key(name, () => runAction(id, target.value), "labAction", id)));
  $("mechanicalLabRanks").append(...Object.keys(ranks).map(rank => key(rank, () => showRank(rank), "labRank", rank)));
  $("mechanicalLabReceiptThemes").append(...Object.entries(RECEIPT_THEMES)
    .map(([type, theme]) => key(theme.name, () => previewReceipt(type), "labReceiptTheme", type)));
  const flows = {
    allin: allIn, receipt: printNow, fold: foldBots, warning,
    addBot() {
      if (session.count < maxSeats) setSeatCount(session.count + 1);
    },
    layout() {
      setSeatCount(session.count === maxSeats ? minSeats : maxSeats);
    },
  };
  panel.addEventListener("click", event => {
    const flow = event.target.closest("[data-lab-flow]")?.dataset.labFlow;
    if (flow && session && canUseTestRooms()) flows[flow]();
  });
  entry.addEventListener("click", enter);
  panel.addEventListener("toggle", fitPanel);
  window.addEventListener("resize", () => { if (session) requestAnimationFrame(fitPanel); });
  Net.on("user:loggedIn", data => { if (session && data.resume) leave(false); });
  return { leave, intercepts, dispatch, get active() { return !!session; } };
})();
