const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createEmailRegistration, emailRegistrationConfig, normalizeEmail } = require('../../server/emailRegistration');
const { requestAddress, requestOrigin } = require('../../server/requestOrigin');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { UserStore } = require('../../server/userStore');
const { register: registerAuth } = require('../../server/handlers/auth');

const friend = 'player@example.com';
const create = options => createEmailRegistration({ mode: 'email', from: 'sender@example.com', allowed: [friend] }, options);
const codeIn = mail => mail.text.match(/\d{6}/)[0];

test('SMTP configuration keeps legacy registration available and validates protected mode', () => {
  assert.deepEqual(emailRegistrationConfig({}), { mode: 'password' });
  const env = { POKER_REGISTRATION_MODE: 'email', POKER_SMTP_HOST: 'smtp.qq.com',
    POKER_SMTP_USER: 'sender@example.com', POKER_SMTP_PASSWORD: 'test-only',
    POKER_REGISTRATION_ORIGIN: 'https://lobby.example.com', POKER_REGISTRATION_EMAILS: ' player@EXAMPLE.COM ' };
  const config = emailRegistrationConfig(env);
  assert.equal(config.port, 465);
  assert.equal(config.from, 'sender@example.com');
  assert.deepEqual(config.allowed, [friend]);
  assert.equal(normalizeEmail('player@example.com\r\nBcc: other@example.com'), null);
  assert.throws(() => emailRegistrationConfig({ ...env, POKER_SMTP_PASSWORD: '' }), /SMTP/);
  assert.throws(() => emailRegistrationConfig({ ...env, POKER_REGISTRATION_ORIGIN: 'http://lobby.example.com' }), /HTTPS/);
});

test('registration code is sent only to eligible addresses, expires, and is consumed after registration', async () => {
  let now = 1000;
  const mail = [];
  const service = create({ clock: () => now, sendMail: message => mail.push(message) });
  assert.ok((await service.request('outside@example.com', 'local')).error);
  assert.deepEqual(await service.request(friend, 'local'), { retryAfterMs: 60_000 });
  assert.equal(mail.length, 1);
  assert.equal(mail[0].to.address, friend);
  const code = codeIn(mail[0]);
  assert.equal(service.verify('outside@example.com', code), false);
  assert.equal(service.verify(friend, code), true);
  assert.ok((await service.request(friend, 'other-source')).error);
  service.consume(friend);
  assert.equal(service.verify(friend, code), false);
  now += 60_000;
  assert.deepEqual(await service.request(friend, 'local'), { retryAfterMs: 60_000 });
  now += 10 * 60_000;
  assert.equal(service.verify(friend, codeIn(mail[1])), false);
});

test('public requests cannot spoof TLS or an address through forwarded headers', () => {
  const env = { POKER_TRUST_LOCAL_PROXY: '1' };
  const headers = { host: 'lobby.example.com', 'x-forwarded-proto': 'https', 'x-real-ip': '192.0.2.9' };
  const direct = { headers, socket: { remoteAddress: '192.0.2.7' } };
  const proxied = { headers, socket: { remoteAddress: '::ffff:127.0.0.1' } };
  assert.equal(requestOrigin(direct, env).origin, 'http://lobby.example.com');
  assert.equal(requestAddress(direct, env), '192.0.2.7');
  assert.equal(requestOrigin(proxied, {}).origin, 'http://lobby.example.com');
  assert.equal(requestOrigin(proxied, env).origin, 'https://lobby.example.com');
  assert.equal(requestAddress(proxied, env), '192.0.2.9');
});

test('invalid attempts invalidate a code and unsuccessful SMTP is reported without leaking its error', async () => {
  let now = 0;
  let code;
  const service = create({ clock: () => now, sendMail: message => { code = codeIn(message); } });
  await service.request(friend, 'local');
  const other = code === '100000' ? '100001' : '100000';
  for (let attempt = 0; attempt < 5; attempt++) assert.equal(service.verify(friend, other), false);
  assert.equal(service.verify(friend, code), false);
  now += 60_000;
  await service.request(friend, 'local');
  assert.equal(service.verify(friend, code), true);
  const failed = create({ clock: () => now, sendMail: () => { throw new Error('internal transport detail'); } });
  assert.deepEqual(await failed.request(friend, 'local'), {
    error: '验证码暂时发送失败，请稍后重试', deliveryFailed: true, retryAfterMs: 60_000,
  });
});

test('one IP has a shared 60-second cooldown across addresses and simultaneous sends', async () => {
  let now = 1000;
  let accepted;
  const pending = new Promise(resolve => { accepted = resolve; });
  const service = createEmailRegistration({ mode: 'email', from: 'sender@example.com', allowed: [] }, {
    clock: () => now,
    sendMail: () => pending,
  });
  const other = 'another@example.com';
  const first = service.request(friend, '192.0.2.1');
  assert.equal(service.remainingCooldown('192.0.2.1'), 60_000);
  assert.equal(service.remainingCooldown('192.0.2.2'), 0);
  const blocked = await service.request(other, '192.0.2.1');
  assert.ok(blocked.error);
  assert.equal(blocked.retryAfterMs, 60_000);
  now += 15_000;
  accepted();
  assert.deepEqual(await first, { retryAfterMs: 45_000 });
  assert.deepEqual(await service.request(other, '192.0.2.2'), { retryAfterMs: 60_000 });
  now += 45_000;
  assert.equal(service.remainingCooldown('192.0.2.1'), 0);
  assert.deepEqual(await service.request('next@example.com', '192.0.2.1'), { retryAfterMs: 60_000 });
});

test('a legacy player can bind an unused email and recover their existing account', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'poker-email-account-'));
  const userStore = new UserStore({ dataFile: join(dir, 'users.json') });
  t.after(() => { userStore.flush(); rmSync(dir, { recursive: true, force: true }); });
  const account = userStore.register('legacy', 'old-pass');
  assert.equal(account.profile.hasEmail, false);
  const mail = [];
  let now = 1000;
  const emailRegistration = create({ clock: () => now, sendMail: message => mail.push(message) });
  const clients = new Set();

  function connect(source, session) {
    const handlers = new Map();
    let response;
    const ws = {
      readyState: 1, _currentUser: session,
      _on: (type, fn) => handlers.set(type, fn),
      send: raw => { response = JSON.parse(raw).data; },
      close: () => { ws.readyState = 3; },
    };
    clients.add(ws);
    registerAuth(ws, { userStore, emailRegistration, registrationSource: source,
      registrationOriginMatches: true, wsManager: { wss: { clients } } });
    return { ws, call: async (type, data) => { await handlers.get(`user:${type}`)(data); return response; } };
  }

  const player = connect('player', { username: account.username, token: account.token });
  const visitor = connect('visitor');
  const credentials = { email: 'Existing@Example.com', password: 'old-pass' };
  assert.match((await visitor.call('requestEmailBindingCode', credentials)).message, /重新登录/);
  assert.match((await player.call('requestEmailBindingCode', { ...credentials, password: 'wrong' })).message, /当前密码/);
  assert.equal((await player.call('requestEmailBindingCode', credentials)).sent, true);
  const bindingCode = codeIn(mail[0]);
  const normalized = credentials.email.toLowerCase();
  assert.equal(emailRegistration.verify(normalized, bindingCode), false);
  assert.equal(emailRegistration.verify(normalized, bindingCode, 'bind', 'another'), false);
  assert.equal(emailRegistration.verify(normalized, bindingCode, 'recover', 'legacy'), false);
  const binding = await player.call('bindEmail', { ...credentials, code: bindingCode });
  assert.equal(binding.profile.hasEmail, true);
  assert.equal(binding.profile.email, undefined);
  assert.match(userStore.register('duplicate', 'some-password', ' EXISTING@example.com ').error, /其他账号/);
  userStore.register('second', 'test-pass');
  assert.match(userStore.bindEmail('second', normalized, 'test-pass').error, /其他账号/);

  const coolingDown = await player.call('requestRecoveryCode', { email: normalized });
  assert.equal(coolingDown.retryAfterMs, 60_000);
  now += 60_000;
  const unknown = await connect('another').call('requestRecoveryCode', { email: 'unknown@example.com' });
  const known = await visitor.call('requestRecoveryCode', { email: normalized });
  assert.deepEqual(known, unknown);
  assert.equal(mail.length, 2);
  assert.match(mail[1].text, /重设密码/);
  const reset = { email: normalized, code: codeIn(mail[1]), password: 'new-pass' };
  assert.deepEqual(await visitor.call('resetPassword', reset), { username: 'legacy' });
  assert.match((await visitor.call('resetPassword', reset)).message, /验证码/);
  assert.equal(player.ws.readyState, 3);
  assert.equal(userStore.validateToken(account.token), null);
  assert.ok(userStore.login('legacy', 'old-pass').error);
  assert.equal(userStore.login('legacy', 'new-pass').profile.hasEmail, true);
  userStore.flush();
  const reloaded = new UserStore({ dataFile: join(dir, 'users.json') });
  assert.equal(reloaded.recoveryUsername(credentials.email), 'legacy');
});
