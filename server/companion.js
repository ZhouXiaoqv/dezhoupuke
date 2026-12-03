const http = require('node:http');
const { createHmac, randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { requestOrigin } = require('./requestOrigin');

const sessionAge = 12 * 60 * 60;

function json(res, status, data, headers) {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(data));
}

function createCompanion(readIdentity, env = process.env) {
  const odin = createGameProxy(readIdentity, env, '/assets/odin-cover.jpg');
  function bridgeKey(prefix) {
    const file = env[`${prefix}_BRIDGE_KEY_FILE`];
    return env[`${prefix}_UPSTREAM`] && file ? readFileSync(file, 'utf8').trim() : env[`${prefix}_BRIDGE_KEY`];
  }
  const porcelain = createGameProxy(readIdentity, {
    ...env,
    COMPANION_UPSTREAM: env.PORCELAIN_UPSTREAM,
    COMPANION_PATH: '/porcelain',
    COMPANION_NAME: '御瓷工坊',
    COMPANION_KEY: bridgeKey('PORCELAIN'),
  }, '/assets/porcelain-cover.webp', 'porcelain_session');
  const feya = createGameProxy(readIdentity, {
    ...env,
    COMPANION_UPSTREAM: env.FEYA_UPSTREAM,
    COMPANION_PATH: '/feya',
    COMPANION_NAME: '菲雅的沼泽',
    COMPANION_KEY: bridgeKey('FEYA'),
  }, '/feya/static/hero-4da9a20c95af.webp', 'feya_session', { nativeSeats: true });
  const games = [odin, porcelain, feya].filter(Boolean);
  if (!games.length) return null;
  if (new Set(games.map(game => game.entry.path)).size !== games.length) throw new Error('Duplicate companion game path');

  return (req, res) => {
    if (req.method === 'GET' && req.url?.split('?')[0] === '/api/companions') {
      json(res, 200, { games: games.map(game => game.entry) });
      return true;
    }
    if (odin && req.method === 'GET' && req.url?.split('?')[0] === '/api/companion') {
      const { name, path } = odin.entry;
      json(res, 200, { name, path });
      return true;
    }
    return games.some(game => game.handle(req, res));
  };
}

function createGameProxy(readIdentity, env, cover, cookieName = 'companion_session', { nativeSeats = false } = {}) {
  if (!env.COMPANION_UPSTREAM) return null;
  const upstream = new URL(env.COMPANION_UPSTREAM);
  const mount = env.COMPANION_PATH;
  const name = env.COMPANION_NAME;
  const key = env.COMPANION_KEY;
  const publicOrigin = env.COMPANION_ORIGIN && new URL(env.COMPANION_ORIGIN);
  if (upstream.protocol !== 'http:' || upstream.href !== `${upstream.origin}/` || !['127.0.0.1', 'localhost', '[::1]'].includes(upstream.hostname) ||
      !/^\/[a-z][a-z0-9-]*$/.test(mount ?? '') || !name || name.length > 60 || !/^[a-f0-9]{64}$/i.test(key ?? '') ||
      (publicOrigin && (!['http:', 'https:'].includes(publicOrigin.protocol) || publicOrigin.origin !== env.COMPANION_ORIGIN))) {
    throw new Error('Invalid companion game configuration');
  }
  const secret = Buffer.from(key, 'hex');
  const sessions = new Map();
  const sessionPath = `${mount}/_session`;

  function currentSession(req) {
    const id = req.headers.cookie?.split(';').map(entry => entry.trim()).find(entry => entry.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    const session = sessions.get(id);
    if (!session) return {};
    const identity = session.expires > Date.now() && readIdentity(session.token);
    if (!identity) {
      sessions.delete(id);
      return {};
    }
    return { id, identity };
  }

  function handle(req, res) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); }
    catch { json(res, 400, { error: '请求地址无效' }); return true; }
    const path = url.pathname;
    if (path !== mount && !path.startsWith(`${mount}/`)) return false;
    if (path === mount) {
      res.writeHead(308, { Location: `${mount}/${url.search}`, 'Cache-Control': 'no-store' });
      res.end();
      return true;
    }
    const origin = publicOrigin || requestOrigin(req, env);
    if (!origin) { json(res, 400, { error: '请求来源无效' }); return true; }
    const cookie = (id, maxAge) => `${cookieName}=${id}; Path=${mount}/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${origin.protocol === 'https:' ? '; Secure' : ''}`;
    if (path === sessionPath) {
      if (req.headers.origin !== origin.origin) {
        json(res, 403, { error: '请从本站大厅打开游戏' });
      } else if (req.method === 'DELETE') {
        sessions.delete(currentSession(req).id);
        json(res, 200, {}, { 'Set-Cookie': cookie('', 0) });
      } else if (req.method === 'POST') {
        const token = /^Bearer ([a-f0-9]{48})$/.exec(req.headers.authorization ?? '')?.[1];
        if (!token || !readIdentity(token)) {
          json(res, 401, { error: '登录已失效，请重新登录' });
        } else {
          for (const [id, session] of sessions) {
            if (session.expires <= Date.now() || session.token === token) sessions.delete(id);
          }
          sessions.delete(currentSession(req).id);
          const id = randomBytes(32).toString('base64url');
          sessions.set(id, { token, expires: Date.now() + sessionAge * 1000 });
          json(res, 200, {}, { 'Set-Cookie': cookie(id, sessionAge) });
        }
      } else {
        json(res, 405, { error: '请求方法不可用' });
      }
      return true;
    }

    const session = currentSession(req);
    const headers = { host: origin.host, 'x-forwarded-proto': origin.protocol.slice(0, -1) };
    for (const field of ['origin', 'content-type', 'content-length', 'accept', 'last-event-id']) {
      if (req.headers[field]) headers[field] = req.headers[field];
    }
    const gamePath = path.slice(mount.length);
    if (nativeSeats && /^\/api\/[0-9a-f]{6}\/(room|events|start|action)$/i.test(gamePath) &&
        /^Bearer [a-f0-9]{48}$/.test(req.headers.authorization ?? '')) {
      headers.authorization = req.headers.authorization;
    }
    if (session.identity) {
      const payload = Buffer.from(JSON.stringify(session.identity)).toString('base64url');
      headers['x-game-identity'] = `${payload}.${createHmac('sha256', secret).update(payload).digest('hex')}`;
    }
    let checkSession;
    const proxy = http.request(upstream, { method: req.method, path: (nativeSeats ? path : gamePath) + url.search, headers }, incoming => {
      const responseHeaders = { ...incoming.headers };
      delete responseHeaders['set-cookie'];
      delete responseHeaders.connection;
      res.writeHead(incoming.statusCode, responseHeaders);
      if (!nativeSeats && incoming.headers['content-type']?.startsWith('text/event-stream')) {
        checkSession = setInterval(() => {
          if (!currentSession(req).identity) res.end();
        }, 10_000);
      }
      incoming.on('error', () => res.destroy());
      incoming.pipe(res);
    });
    proxy.on('error', () => {
      if (res.destroyed) return;
      if (res.headersSent) res.end();
      else json(res, 502, { error: '游戏服务暂时不可用' });
    });
    res.once('close', () => {
      clearInterval(checkSession);
      proxy.destroy();
    });
    req.pipe(proxy);
    return true;
  }

  return { handle, entry: { name, path: `${mount}/`, cover } };
}

module.exports = { createCompanion };
