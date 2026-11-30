const { isIP } = require('node:net');

function trustsProxy(request, env) {
  return env.POKER_TRUST_LOCAL_PROXY === '1' &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress);
}

function requestOrigin(request, env = process.env) {
  const secure = request.socket.encrypted ||
    (trustsProxy(request, env) && request.headers['x-forwarded-proto'] === 'https');
  if (!request.headers.host) return null;
  try { return new URL(`${secure ? 'https' : 'http'}://${request.headers.host}`); }
  catch { return null; }
}

function requestAddress(request, env = process.env) {
  const forwarded = request.headers['x-real-ip'];
  return trustsProxy(request, env) && typeof forwarded === 'string' && isIP(forwarded)
    ? forwarded : request.socket.remoteAddress;
}

module.exports = { requestAddress, requestOrigin };
