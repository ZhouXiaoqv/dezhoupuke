const { createHmac, randomBytes, randomInt, timingSafeEqual } = require('node:crypto');
const { readFileSync } = require('node:fs');

const LIFETIME = 10 * 60_000;
const RESEND_DELAY = 60_000;
const MAX_ATTEMPTS = 5;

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
  const allowed = env.POKER_REGISTRATION_EMAILS?.split(',').map(normalizeEmail) ?? [];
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
  const digest = (email, code) => createHmac('sha256', secret).update(`${email}:${code}`).digest();
  const eligible = email => email && (!config.allowed.length || config.allowed.includes(email));

  return {
    async request(email, source) {
      if (!eligible(email)) return { error: '这个邮箱无法注册，请检查地址或联系房主' };
      const now = clock();
      for (const [address, challenge] of codes) {
        if (challenge.expires <= now) codes.delete(address);
      }
      while (sends[0]?.time <= now - LIFETIME) sends.shift();
      if (sends.some(send => send.email === email && send.time > now - RESEND_DELAY)) {
        return { error: '请等 60 秒后再发送验证码' };
      }
      if (sends.length >= 60 || sends.filter(send => send.source === source).length >= 10) {
        return { error: '请求过于频繁，请稍后再试' };
      }
      sends.push({ email, source, time: now });
      const code = String(randomInt(100000, 1000000));
      const entry = { digest: digest(email, code), expires: now + LIFETIME, attempts: MAX_ATTEMPTS, sent: false };
      codes.set(email, entry);
      try {
        await sendMail({
          from: { name: '游戏大厅', address: config.from },
          to: { address: email },
          subject: '游戏大厅邮箱验证码',
          text: `你的游戏大厅注册验证码是 ${code}，10 分钟内有效。如果你没有发起注册，可以忽略此邮件。`,
        });
        entry.sent = true;
        return {};
      } catch (error) {
        if (codes.get(email) === entry) codes.delete(email);
        return { error: '验证码暂时发送失败，请稍后重试', deliveryFailed: true };
      }
    },
    verify(email, code) {
      if (!eligible(email) || typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
      const entry = codes.get(email);
      if (!entry?.sent || entry.expires <= clock() || entry.attempts <= 0) return false;
      if (timingSafeEqual(entry.digest, digest(email, code))) return true;
      entry.attempts--;
      return false;
    },
    consume(email) {
      codes.delete(email);
    },
  };
}

module.exports = { createEmailRegistration, emailRegistrationConfig, normalizeEmail };
