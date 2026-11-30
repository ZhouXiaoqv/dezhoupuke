const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createEmailRegistration, emailRegistrationConfig, normalizeEmail } = require('../../server/emailRegistration');
const { requestAddress, requestOrigin } = require('../../server/requestOrigin');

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
  assert.deepEqual(await service.request(friend, 'local'), {});
  assert.equal(mail.length, 1);
  assert.equal(mail[0].to.address, friend);
  const code = codeIn(mail[0]);
  assert.equal(service.verify('outside@example.com', code), false);
  assert.equal(service.verify(friend, code), true);
  assert.ok((await service.request(friend, 'other-source')).error);
  service.consume(friend);
  assert.equal(service.verify(friend, code), false);
  now += 60_000;
  assert.deepEqual(await service.request(friend, 'local'), {});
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
  const failed = create({ sendMail: () => { throw new Error('internal transport detail'); } });
  assert.deepEqual(await failed.request(friend, 'local'), {
    error: '验证码暂时发送失败，请稍后重试', deliveryFailed: true,
  });
});
