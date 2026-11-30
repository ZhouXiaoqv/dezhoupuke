const { createHmac, randomBytes, randomInt, timingSafeEqual } = require('node:crypto');
const { readFileSync } = require('node:fs');

const LIFETIME = 10 * 60_000;
const RESEND_DELAY = 60_000;
const MAX_ATTEMPTS = 5;
const EMAIL_ACTIONS = { register: '注册账号', bind: '绑定邮箱', recover: '重设密码' };

function normalizeEmail(value) {
  if (typeof value !== 'string' || value.length > 254 || /[\r\n]/.test(value)) return null;
  const email = value.trim().toLowerCase();
  const [local] = email.split('@');
  return local.length <= 64 && /^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)
    ? email : null;
}

function emailRegistrationConfig(environment) {
  let env = environment;
  if (env.POKER_REGISTRATION_CONFIG_FILE) {
    try {
      const values = JSON.parse(readFileSync(env.POKER_REGISTRATION_CONFIG_FILE, 'utf8'));
      if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Invalid configuration object');
      env = { ...env, ...values };
    } catch {
      throw new Error('无法读取邮箱注册私有配置');
    }
  }
  const mode = env.POKER_REGISTRATION_MODE || 'password';
  if (mode === 'password') return { mode };
  if (mode !== 'email') throw new Error('POKER_REGISTRATION_MODE 必须是 password 或 email');
  const host = env.POKER_SMTP_HOST?.trim();
  const port = Number(env.POKER_SMTP_PORT || 465);
  const user = env.POKER_SMTP_USER?.trim();
  const pass = env.POKER_SMTP_PASSWORD;
  const from = normalizeEmail(env.POKER_SMTP_FROM || user);
  const allowed = env.POKER_REGISTRATION_EMAILS?.trim() ? env.POKER_REGISTRATION_EMAILS.split(',').map(normalizeEmail) : [];
  let origin;
  try { origin = new URL(env.POKER_REGISTRATION_ORIGIN); } catch {}
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 ||
      !user || !pass || !from || allowed.some(email => !email)) {
    throw new Error('邮箱注册缺少有效的 SMTP 配置或邮箱名单');
  }
  if (!origin || origin.origin !== env.POKER_REGISTRATION_ORIGIN ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname)))) {
    throw new Error('POKER_REGISTRATION_ORIGIN 必须是大厅 HTTPS 地址，或本机测试地址');
  }
  return { mode, host, port, user, pass, from, allowed, origin: origin.origin };
}

function createEmailRegistration(config, { clock = Date.now, sendMail } = {}) {
  if (config.mode !== 'email') return null;
  if (!sendMail) {
    const transporter = require('nodemailer').createTransport({
      host: config.host, port: config.port,
      secure: config.port === 465, requireTLS: config.port !== 465,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
      disableFileAccess: true, disableUrlAccess: true,
    });
    sendMail = message => transporter.sendMail(message);
  }
  const codes = new Map();
  const sends = [];
  const secret = randomBytes(32);
  const challengeKey = (email, purpose, owner) => JSON.stringify([email, purpose, owner]);
  const digest = (key, code) => createHmac('sha256', secret).update(`${key}:${code}`).digest();

  function resendIn(source, email, now = clock()) {
    for (let index = sends.length - 1; index >= 0; index--) {
      const send = sends[index];
      const remaining = send.time + RESEND_DELAY - now;
      if (remaining <= 0) break;
      if (send.source === source || (email && send.email === email)) return remaining;
    }
    return 0;
  }

  return {
    remainingCooldown: source => resendIn(source),
    async request(email, source, { purpose = 'register', owner = '', deliver = true } = {}) {
      if (!email || (purpose === 'register' && config.allowed.length && !config.allowed.includes(email))) {
        return { error: '这个邮箱无法使用，请检查地址' };
      }
      const now = clock();
      for (const [key, challenge] of codes) {
        if (challenge.expires <= now) codes.delete(key);
      }
      while (sends[0]?.time <= now - LIFETIME) sends.shift();
      const retryAfterMs = resendIn(source, email, now);
      if (retryAfterMs > 0) {
        return { error: '验证码发送过于频繁，请稍后重试。', retryAfterMs };
      }
      if (sends.length >= 60 || sends.filter(send => send.source === source).length >= 10) {
        return { error: '请求过于频繁，请稍后再试' };
      }
      sends.push({ email, source, time: now });
      if (!deliver) return { retryAfterMs: resendIn(source) };
      const code = String(randomInt(100000, 1000000));
      const key = challengeKey(email, purpose, owner);
      const entry = { digest: digest(key, code), expires: now + LIFETIME, attempts: MAX_ATTEMPTS, sent: false };
      codes.set(key, entry);
      const action = EMAIL_ACTIONS[purpose];
      try {
        await sendMail({
          from: { name: '游戏大厅', address: config.from },
          to: { address: email },
          subject: '游戏大厅邮箱验证码',
          text: `你的游戏大厅${action}验证码是 ${code}，10 分钟内有效。如果你没有发起此操作，可以忽略此邮件。`,
        });
        entry.sent = true;
        return { retryAfterMs: resendIn(source) };
      } catch (error) {
        if (codes.get(key) === entry) codes.delete(key);
        return { error: '验证码暂时发送失败，请稍后重试', deliveryFailed: true, retryAfterMs: resendIn(source) };
      }
    },
    verify(email, code, purpose = 'register', owner = '') {
      if (!email || typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
      const key = challengeKey(email, purpose, owner);
      const entry = codes.get(key);
      if (!entry?.sent || entry.expires <= clock() || entry.attempts <= 0) return false;
      if (timingSafeEqual(entry.digest, digest(key, code))) return true;
      entry.attempts--;
      return false;
    },
    consume(email, purpose = 'register', owner = '') {
      codes.delete(challengeKey(email, purpose, owner));
    },
  };
}

module.exports = { createEmailRegistration, emailRegistrationConfig, normalizeEmail };
