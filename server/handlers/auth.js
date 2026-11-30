/**
 * Auth Message Handlers — user registration, login, token validation, profile
 */

const crypto = require('crypto');
const { ACHIEVEMENTS, DEFAULT_CARD_BACK } = require('../userStore');
const { normalizeEmail } = require('../emailRegistration');
const logger = require('../logger');

function register(ws, ctx) {
  const { userStore, registry, wsManager, playerSockets, emailRegistration, registrationSource, registrationOriginMatches } = ctx;

  function requireLogin() {
    if (ws._currentUser) return true;
    ws.send(JSON.stringify({ type: 'user:error', data: { message: '请先登录' } }));
    return false;
  }

  function bindIdentity(nextPlayerId, nextPlayerName) {
    ws._playerId = nextPlayerId;
    wsManager.clearPendingDisconnect(nextPlayerId);
    ws.playerId = nextPlayerId;
    ws.playerName = nextPlayerName;
    playerSockets.set(nextPlayerId, ws);
  }

  function buildResume(room, isSpectator) {
    if (!room) return null;
    return {
      code: room.code,
      isSpectator: !!isSpectator,
      gameRunning: !!room.gameRunning,
      receiptPending: !!room.nextReceipt,
      tableStyle: room.tableStyle,
      hostId: room.hostId,
    };
  }

  function finalizeAuthenticatedSession(result, token, responseType) {
    const isAdmin = result.profile && result.profile.role === 'admin';
    const checkIn = isAdmin ? null : userStore.applyDailyCheckIn(result.username);
    if (checkIn && checkIn.profile) result.profile = checkIn.profile;

    ws._currentUser = { username: result.username, token };
    ws._username = result.username;
    ws._playerAvatar = result.profile.avatar || 'A';
    ws._playerColor = result.profile.avatarColor || null;
    ws._playerCardBack = result.profile.equippedCardBack || DEFAULT_CARD_BACK;
    ws._playerPet = result.profile.equippedPet || '';

    let resume = null;

    if (isAdmin) {
      bindIdentity(ws._playerId || crypto.randomUUID(), result.username);
      ws.isSpectator = false;
    } else {
      const restored = registry.restoreUserSession(result.username, ws);
      if (restored) {
        bindIdentity(restored.playerId, restored.name || result.username);
        ws._currentRoom = restored.room;
        ws.isSpectator = !!restored.isSpectator;
        resume = buildResume(restored.room, restored.isSpectator);
      } else {
        bindIdentity(ws._playerId || crypto.randomUUID(), result.username);
        ws.isSpectator = false;
      }
    }

    ws.send(JSON.stringify({
      type: responseType,
      data: {
        token,
        username: result.username,
        profile: result.profile,
        playerId: ws._playerId,
        resume,
        dailyCheckIn: checkIn
          ? {
              date: checkIn.date,
              weekday: checkIn.weekday,
              dailyReward: checkIn.dailyReward,
              bonus: checkIn.bonus,
              totalReward: checkIn.totalReward,
              coins: checkIn.coins,
              emotionRewards: checkIn.emotionRewards,
              emotionInventory: checkIn.emotionInventory,
              mechanicalInteractionReward: checkIn.mechanicalInteractionReward,
              weekStart: checkIn.weekStart,
              checkedDays: checkIn.checkedDays,
              fullWeek: checkIn.fullWeek,
            }
          : null,
      },
    }));
    ws._currentRoom?.sendMechanicalTableState(ws);
    ws._currentRoom?.sendMechanicalInteractionState(ws);
    ws._currentRoom?.sendPendingReceipt(ws);
    if (!ws.isSpectator) ws._currentRoom?.resumeExpiredMechanicalCountdown();
  }

  // Expose helpers for other handlers
  ws._requireLogin = requireLogin;
  ws._bindIdentity = bindIdentity;
  ws._finalizeSession = finalizeAuthenticatedSession;

  // === Auth message handlers ===

  ws._on('auth', () => {
    ws.send(JSON.stringify({ type: 'error', data: { message: '请先登录账号' } }));
  });

  ws._on('user:requestRegistrationCode', async (data) => {
    if (!emailRegistration) return;
    const email = normalizeEmail(data?.email);
    const result = !registrationOriginMatches ? { error: '请从大厅的 HTTPS 地址注册' }
      : userStore.hasEmail(email) ? { error: '这个邮箱已用于其他账号，可以使用邮箱找回密码' }
      : await emailRegistration.request(email, registrationSource);
    if (result.deliveryFailed) logger.warn('AUTH', 'registration_email_failed', { msg: '注册验证码发送失败' });
    if (ws.readyState !== 1) return;
    ws.send(JSON.stringify({ type: 'user:registrationCodeResult', data: {
      sent: !result.error, message: result.error, retryAfterMs: result.retryAfterMs,
    } }));
  });

  function emailReply(type, data) {
    if (ws.readyState === 1) ws.send(JSON.stringify({ type, data }));
  }

  function emailAccessError() {
    if (!emailRegistration) return '当前入口未启用邮箱服务';
    return registrationOriginMatches ? null : '请从大厅的 HTTPS 地址使用邮箱服务';
  }

  function bindingError(email, password) {
    const identity = userStore.sessionIdentity(ws._currentUser?.token);
    if (!identity || identity.name !== ws._currentUser.username) return '请重新登录后绑定邮箱';
    return userStore.emailBindingError(identity.name, email, password);
  }

  ws._on('user:requestEmailBindingCode', async (data) => {
    const email = normalizeEmail(data?.email);
    const error = emailAccessError() || bindingError(email, data?.password);
    const result = error ? { error } : await emailRegistration.request(email, registrationSource, {
      purpose: 'bind', owner: ws._currentUser.username,
    });
    if (result.deliveryFailed) logger.warn('AUTH', 'binding_email_failed', { msg: '绑定验证码发送失败' });
    emailReply('user:emailBindingCodeResult', { sent: !result.error, message: result.error, retryAfterMs: result.retryAfterMs });
  });

  ws._on('user:bindEmail', (data) => {
    const email = normalizeEmail(data?.email);
    const owner = ws._currentUser?.username;
    const error = emailAccessError() || bindingError(email, data?.password);
    if (error || !emailRegistration.verify(email, data?.code, 'bind', owner)) {
      return emailReply('user:emailBindingResult', { message: error || '验证码不正确或已失效' });
    }
    const result = userStore.bindEmail(owner, email, data.password);
    if (result.error) return emailReply('user:emailBindingResult', { message: result.error });
    emailRegistration.consume(email, 'bind', owner);
    emailReply('user:emailBindingResult', { profile: result.profile });
  });

  ws._on('user:requestRecoveryCode', async (data) => {
    const email = normalizeEmail(data?.email);
    const error = emailAccessError();
    const owner = userStore.recoveryUsername(email);
    const result = error ? { error } : await emailRegistration.request(email, registrationSource, {
      purpose: 'recover', owner, deliver: Boolean(owner),
    });
    if (result.deliveryFailed) logger.warn('AUTH', 'recovery_email_failed', { msg: '找回密码验证码发送失败' });
    emailReply('user:recoveryCodeResult', {
      sent: !result.error || result.deliveryFailed === true,
      message: result.deliveryFailed ? undefined : result.error,
      retryAfterMs: result.retryAfterMs,
    });
  });

  ws._on('user:resetPassword', (data) => {
    const error = emailAccessError();
    const email = normalizeEmail(data?.email);
    const owner = userStore.recoveryUsername(email);
    if (error || !owner || !emailRegistration.verify(email, data?.code, 'recover', owner)) {
      return emailReply('user:passwordResetResult', { message: error || '验证码不正确或已失效' });
    }
    const result = userStore.resetPassword(email, owner, data?.password);
    if (result.error) return emailReply('user:passwordResetResult', { message: result.error });
    emailRegistration.consume(email, 'recover', owner);
    emailReply('user:passwordResetResult', { username: result.username });
    for (const connection of wsManager.wss.clients) {
      if (connection._currentUser?.username === owner) connection.close(1008, 'Password reset');
    }
  });

  ws._on('user:register', (data) => {
    const email = emailRegistration && normalizeEmail(data?.email);
    if (emailRegistration && (!registrationOriginMatches || !emailRegistration.verify(email, data?.code))) {
      const message = registrationOriginMatches ? '验证码不正确或已失效，请检查后重试' : '请从大厅的 HTTPS 地址注册';
      ws.send(JSON.stringify({ type: 'user:error', data: { message } }));
      return;
    }
    const result = userStore.register(data?.username, data?.password, email || undefined);
    if (result.error) {
      logger.warn('AUTH', 'register_fail', { err: result.error });
      ws.send(JSON.stringify({ type: 'user:error', data: { message: result.error } }));
      return;
    }
    if (email) emailRegistration.consume(email);
    logger.info('AUTH', 'user_register', { username: result.username, msg: `新用户注册: ${result.username}` });
    finalizeAuthenticatedSession(result, result.token, 'user:registered');
  });

  ws._on('user:login', (data) => {
    const result = userStore.login(data.username, data.password);
    if (result.error) {
      logger.warn('AUTH', 'login_fail', { username: data.username, err: result.error });
      ws.send(JSON.stringify({ type: 'user:error', data: { message: result.error } }));
      return;
    }
    logger.info('AUTH', 'user_login', { username: result.username, msg: `用户登录: ${result.username}` });
    finalizeAuthenticatedSession(result, result.token, 'user:loggedIn');
  });

  ws._on('user:tokenLogin', (data) => {
    const result = userStore.validateToken(data.token);
    if (!result) {
      logger.warn('AUTH', 'token_login_fail', { msg: 'Token 已过期或无效' });
      ws.send(JSON.stringify({
        type: 'user:error',
        data: { code: 'TOKEN_EXPIRED', message: '登录已过期，请重新登录' },
      }));
      return;
    }
    logger.info('AUTH', 'token_login', { username: result.username, msg: `Token 登录成功: ${result.username}` });
    finalizeAuthenticatedSession(result, data.token, 'user:loggedIn');
  });

  ws._on('user:profile', () => {
    if (!requireLogin()) return;
    const profile = userStore.getProfile(ws._currentUser.username);
    if (profile) {
      ws.send(JSON.stringify({ type: 'user:profile', data: { profile } }));
    }
  });

  ws._on('user:achievements', () => {
    ws.send(JSON.stringify({ type: 'user:achievementsList', data: { achievements: ACHIEVEMENTS } }));
  });

  ws._on('user:setAvatar', (data) => {
    if (!requireLogin()) return;
    const result = userStore.updateAvatar(ws._currentUser.username, data.avatar, data.color);
    if (result) {
      ws._playerAvatar = result.avatar;
      ws._playerColor = result.avatarColor;
      ws.send(JSON.stringify({ type: 'user:avatarUpdated', data: result }));
    }
  });

  ws._on('shop:buyCardBack', (data) => {
    if (!requireLogin()) return;
    if (!userStore.isPlayer(ws._currentUser.username)) {
      ws.send(JSON.stringify({ type: 'user:error', data: { message: '管理员不能使用玩家商店' } }));
      return;
    }
    const result = userStore.buyCardBack(ws._currentUser.username, data && data.id);
    if (result.error) {
      ws.send(JSON.stringify({ type: 'user:error', data: { message: result.error } }));
      return;
    }
    ws.send(JSON.stringify({
      type: 'shop:purchaseResult',
      data: {
        id: result.id,
        price: result.price,
        profile: result.profile,
      },
    }));
  });

  ws._on('user:setCardBack', (data) => {
    if (!requireLogin()) return;
    const room = ws._currentRoom;
    if (room?.tableStyle === 'mechanical' && (room.gameRunning || room.nextReceipt)) {
      ws.send(JSON.stringify({ type: 'user:error', data: { message: '请回到大厅更换牌背' } }));
      return;
    }
    const result = userStore.updateCardBack(ws._currentUser.username, data && data.id);
    if (result.error) {
      ws.send(JSON.stringify({ type: 'user:error', data: { message: result.error } }));
      return;
    }
    ws._playerCardBack = result.equippedCardBack || DEFAULT_CARD_BACK;
    if (ws._playerId) room?.updatePlayerCardBack(ws._playerId, ws._playerCardBack);
    ws.send(JSON.stringify({
      type: 'user:cardBackUpdated',
      data: {
        equippedCardBack: result.equippedCardBack,
        ownedCardBacks: result.ownedCardBacks,
        profile: result.profile,
      },
    }));
  });

  ws._on('user:setPet', (data) => {
    if (!requireLogin()) return;
    const result = userStore.updatePet(ws._currentUser.username, data && data.id);
    if (result.error) {
      ws.send(JSON.stringify({ type: 'user:error', data: { message: result.error } }));
      return;
    }
    ws._playerPet = result.equippedPet || '';
    if (ws._currentRoom && ws._playerId) {
      const publicProfile = userStore.getPublicProfile(ws._currentUser.username);
      ws._currentRoom.updatePlayerPublicProfile(ws._playerId, publicProfile);
    }
    ws.send(JSON.stringify({
      type: 'user:petUpdated',
      data: {
        equippedPet: result.equippedPet,
        ownedPets: result.ownedPets,
        profile: result.profile,
      },
    }));
  });
}

module.exports = { register };
