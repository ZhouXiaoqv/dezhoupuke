/**
 * Texas Hold'em Online — Server Entry Point
 * Wires together HTTP serving, WebSocket management, and message handlers
 */

const path = require('path');
const logger = require('./logger');
const { httpServer, mountCompanion, setRegistrationMode } = require('./http');
const { createCompanion } = require('./companion');
const { createEmailRegistration, emailRegistrationConfig } = require('./emailRegistration');
const { requestAddress, requestOrigin } = require('./requestOrigin');
const { WebSocketManager } = require('./ws');
const { RoomRegistry } = require('./room');
const { UserStore } = require('./userStore');
const { CatalogStore } = require('./catalogStore');
const { StatsTracker } = require('./stats');
const { evaluateHand: evaluateForStats } = require('./game');

const authHandler = require('./handlers/auth');
const roomHandler = require('./handlers/room');
const gameHandler = require('./handlers/game');
const miscHandler = require('./handlers/misc');
const adminHandler = require('./handlers/admin');
const shopHandler = require('./handlers/shop');
const holidayHandler = require('./handlers/holiday');

const PORT = process.env.PORT || 3000;

// === Shared state ===
const userStore = new UserStore();
const registrationConfig = emailRegistrationConfig(process.env);
const emailRegistration = createEmailRegistration(registrationConfig);
setRegistrationMode(registrationConfig, emailRegistration?.remainingCooldown);
mountCompanion(createCompanion(token => userStore.sessionIdentity(token)));
const catalogStore = new CatalogStore();
userStore.setCatalogStore(catalogStore);
const stats = new StatsTracker(userStore);
const registry = new RoomRegistry(userStore);
const wsManager = new WebSocketManager(httpServer);

setInterval(() => registry.cleanup(), 60000);

// === Stats reporting wiring ===
function wireStatsReporting(room) {
  room.onStatsReport = (game) => {
    for (const gp of game.players) {
      if (gp.isBot) continue;
      const won = game.winners.some((winner) => winner.id === gp.id);
      const winData = game.winners.find((winner) => winner.id === gp.id);
      const stackBefore = room.handStartStacks.get(gp.id) ?? gp.stack;
      const net = gp.stack - stackBefore;
      let handRank = -1;
      let handName = '';

      if (gp.hand.length === 2 && game.community.length >= 3 && !gp.folded) {
        try {
          const evaluated = evaluateForStats([...gp.hand, ...game.community]);
          handRank = evaluated.rank;
          handName = evaluated.name;
        } catch {}
      }

      const recordData = {
        won,
        amount: won ? (winData?.amount || 0) : 0,
        net,
        handRank,
        handName,
        allIn: gp.lastAction === 'allin' || gp.allIn,
        stackBefore,
      };

      stats.record(gp.name, recordData);

      if (gp._username) {
        const result = userStore.recordGame(gp._username, recordData);
        if (result.profile) {
          const playerWs = wsManager.playerSockets.get(gp.id);
          if (playerWs && playerWs.readyState === 1) {
            playerWs.send(JSON.stringify({
              type: 'user:profileUpdated',
              data: { profile: result.profile },
            }));
          }
          const publicProfile = userStore.getPublicProfile(gp._username);
          if (publicProfile && typeof room.updatePlayerPublicProfile === 'function') {
            room.updatePlayerPublicProfile(gp.id, publicProfile, { silent: true });
          }
        }
        if (result.newAchievements && result.newAchievements.length > 0) {
          const playerWs = wsManager.playerSockets.get(gp.id);
          if (playerWs && playerWs.readyState === 1) {
            for (const ach of result.newAchievements) {
              playerWs.send(JSON.stringify({
                type: 'user:achievement',
                data: { achievement: ach },
              }));
            }
          }
        }
      }
    }
  };
}

// === WebSocket connection handler ===
wsManager.wss.on('connection', (ws, request) => {
  ws._playerId = null;
  ws._currentRoom = null;
  ws._currentUser = null;
  ws.lastPongAt = Date.now();
  ws.lastPingAt = 0;

  // Message handler registry
  const messageHandlers = {};
  ws._on = (type, handler) => { messageHandlers[type] = handler; };

  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
    ws.lastPongAt = Date.now();
  });

  // Register all message handlers
  const handlerCtx = {
    userStore,
    registry,
    wsManager,
    stats,
    playerSockets: wsManager.playerSockets,
    wireStatsReporting,
    catalogStore,
    emailRegistration,
    registrationSource: requestAddress(request),
    registrationOriginMatches: request.headers.origin === registrationConfig.origin &&
      requestOrigin(request)?.origin === registrationConfig.origin,
  };

  authHandler.register(ws, handlerCtx);
  adminHandler.register(ws, handlerCtx);
  shopHandler.register(ws, handlerCtx);
  holidayHandler.register(ws, handlerCtx);
  roomHandler.register(ws, handlerCtx);
  gameHandler.register(ws, handlerCtx);
  miscHandler.register(ws, handlerCtx);

  // Message dispatch
  ws.on('message', (raw) => {
    if (ws.readyState !== 1) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      ws.send(JSON.stringify({ type: 'error', data: { message: '无效的消息格式' } }));
      return;
    }

    const { type, data = {} } = msg;
    const handler = messageHandlers[type];
    if (handler) {
      handler(data);
    } else {
      ws.send(JSON.stringify({ type: 'error', data: { message: `未知消息类型: ${type}` } }));
    }
  });

  // Connection close
  ws.on('close', () => {
    if (!ws._playerId) return;
    const currentSocket = wsManager.playerSockets.get(ws._playerId);
    if (currentSocket && currentSocket !== ws) return;
    wsManager.playerSockets.delete(ws._playerId);
    if (!ws._currentRoom) return;
    if (!ws.isSpectator) ws._currentRoom.skipReceiptView(ws._playerId, ws);

    if (ws.isSpectator) {
      wsManager.schedulePendingDisconnect(ws._playerId, ws._currentRoom, true, ws);
    } else if (ws._currentUser) {
      wsManager.schedulePendingDisconnect(ws._playerId, ws._currentRoom, false, ws);
    } else {
      ws._currentRoom.removePlayer(ws._playerId);
    }
  });

  ws.on('error', (err) => {
    logger.error('NET', 'websocket_error', {
      playerId: ws._playerId || null,
      playerName: ws.playerName || null,
      err: err.message,
    });
  });
});

// Signals skip the 'exit' event unless handled; exiting here lets UserStore flush pending writes.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => process.exit(0));
}

// === Start server ===
wsManager.start();

httpServer.listen(PORT, process.env.POKER_HOST, () => {
  const port = httpServer.address().port;
  const staticDir = path.join(__dirname, '..', 'public');
  const dataDir   = require('./dataDir');
  logger.info('SYS', 'server_start', {
    port,
    staticDir,
    dataDir,
    msg: `服务器启动，监听端口 ${port}`,
  });
  console.log(`
Server listening on http://localhost:${port}
Static files: ${staticDir}
User data: ${dataDir}
  `);
});

module.exports = { httpServer, wss: wsManager.wss };
