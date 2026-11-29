/**
 * Game Message Handlers — player actions, next hand
 */

function register(ws, ctx = {}) {
  const { userStore } = ctx;

  function isPlayer() {
    return !!(
      ws._currentUser &&
      (!userStore || userStore.isPlayer(ws._currentUser.username))
    );
  }

  ws._on('game:action', (data) => {
    if (!isPlayer()) return;
    if (!ws._currentRoom) return;
    ws._currentRoom.handlePlayerAction(ws._playerId, data);
  });

  ws._on('game:cardsReady', (data) => {
    if (isPlayer() && !ws.isSpectator) ws._currentRoom?.handleCardsReady(ws._playerId, data?.id);
  });

  ws._on('game:showHand', (data) => {
    if (!isPlayer()) return;
    if (!ws._currentRoom) return;
    ws._currentRoom.handleShowHandChoice(ws._playerId, !!data?.show);
  });

  ws._on('game:revealHole', data => {
    if (!isPlayer() || ws.isSpectator) return;
    const room = ws._currentRoom;
    if (room?.tableStyle !== 'mechanical' || room.players.get(ws._playerId)?.ws !== ws) return;
    const error = room.gameRunning && !room.isWaitingForHand(room.players.get(ws._playerId))
      ? room.game.revealHoleCard(ws._playerId, data?.handNum, data?.slot)
      : '当前不能亮牌';
    if (error) ws.send(JSON.stringify({ type: 'game:holeRevealDenied', data: { handNum: data?.handNum, message: error } }));
  });

  ws._on('game:receiptReady', (data) => {
    const room = ws._currentRoom;
    if (isPlayer() && room?.players.get(ws._playerId)?.ws === ws) room.handleReceiptReady(ws._playerId, data?.receiptId);
  });

  ws._on('game:receiptShowHand', (data) => {
    if (isPlayer() && !ws.isSpectator) ws._currentRoom?.handleReceiptShowHand(ws._playerId, data?.receiptId);
  });

  ws._on('game:nextHand', (data) => {
    const room = ws._currentRoom;
    if (isPlayer() && room?.players.get(ws._playerId)?.ws === ws) room.handleNextHand(ws._playerId, data?.receiptId);
  });

  ws._on('archive:list', data => {
    if (!isPlayer() || !userStore) return;
    const after = typeof data?.after === 'string' ? data.after : null;
    const page = userStore.listKeepsakes(ws._username, after);
    ws.send(JSON.stringify({ type: 'archive:list', data: { ...page, after } }));
  });

  ws._on('archive:remove', data => {
    if (!isPlayer() || !userStore || typeof data?.id !== 'string') return;
    userStore.removeKeepsake(ws._username, data.id);
    const showcase = userStore.getKeepsakeShowcase(ws._username);
    ws.send(JSON.stringify({ type: 'archive:removed', data: { id: data.id, ...showcase } }));
  });

  ws._on('archive:pin', data => {
    if (!isPlayer() || !userStore || typeof data?.id !== 'string' || typeof data.pinned !== 'boolean') return;
    const showcase = userStore.setKeepsakePinned(ws._username, data.id, data.pinned);
    ws.send(JSON.stringify({ type: 'archive:pin', data: { id: data.id, ...showcase } }));
  });

  ws._on('archive:visit', data => {
    if (!isPlayer() || !userStore || typeof data?.targetId !== 'string' ||
        typeof data.requestId !== 'number' || !Number.isSafeInteger(data.requestId)) return;
    const room = ws._currentRoom;
    const viewer = room?.players.get(ws._playerId);
    const target = room?.players.get(data.targetId);
    const response = { code: room?.code, targetId: data.targetId, requestId: data.requestId };
    if (room?.tableStyle !== 'mechanical' || ws.isSpectator || viewer?.ws !== ws || !viewer.connected ||
        !target?.connected || viewer === target) {
      ws.send(JSON.stringify({ type: 'archive:visit', data: { ...response, error: '对方档案柜当前不可查看' } }));
      return;
    }
    const after = typeof data.after === 'string' ? data.after : null;
    const full = data.full === true;
    const archive = target.isBot ? { demo: true, full } : userStore.visitKeepsakes(target._username, full, after);
    ws.send(JSON.stringify({ type: 'archive:visit', data: { ...response, name: target.name, ...archive } }));
  });
}

module.exports = { register };
