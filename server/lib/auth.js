'use strict';

/** Безопасность: пароли, сессии, TOTP-2FA, почта, ограничение попыток, валидация. */

const crypto = require('crypto');
const db = require('../db');
const config = require('../config');

const SCRYPT_KEYLEN = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hash] = parts;
  const candidate = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(hash, 'hex');
  if (expected.length !== candidate.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

/* ------------------------------- cookies -------------------------------- */

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const chunk of header.split(';')) {
    const idx = chunk.indexOf('=');
    if (idx < 0) continue;
    const key = chunk.slice(0, idx).trim();
    const value = chunk.slice(idx + 1).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(value);
  }
  return out;
}

const COOKIE_NAME = 'vexo_session';

function setSessionCookie(res, token, maxAgeMs = config.SESSION_TTL_MS) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  if (process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production') parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.append('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

/* ------------------------------- sessions ------------------------------- */

function createSession(userId, req, { twofa = 0, ttl = config.SESSION_TTL_MS } = {}) {
  const token = randomToken(32);
  const now = Date.now();
  db.run(
    'INSERT INTO sessions (id, user_id, created_at, expires_at, ip, ua, twofa) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [sha256(token), userId, now, now + ttl, req.ip || '', String(req.headers['user-agent'] || '').slice(0, 250), twofa],
  );
  return { token, ttl };
}

function findSession(token) {
  if (!token) return null;
  const row = db.get(
    `SELECT s.id AS session_id, s.expires_at, s.twofa, u.*
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
    [sha256(token)],
  );
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    db.run('DELETE FROM sessions WHERE id = ?', [row.session_id]);
    return null;
  }
  if (row.status === 'deleted' || row.status === 'banned') return null;
  return row;
}

function destroySession(token) {
  if (token) db.run('DELETE FROM sessions WHERE id = ?', [sha256(token)]);
}

function sessionToken(req) {
  return parseCookies(req)[COOKIE_NAME] || '';
}

/* --------------------------------- TOTP --------------------------------- */

const B32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += B32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += B32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input) {
  const clean = String(input).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const idx = B32_ALPHABET.indexOf(char);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function totpCode(secret, counter) {
  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter % 2 ** 32, 4);
  const digest = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

function verifyTotp(secret, code, window = 1) {
  const normalized = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(normalized) || !secret) return false;
  const counter = Math.floor(Date.now() / 30000);
  for (let offset = -window; offset <= window; offset += 1) {
    if (totpCode(secret, counter + offset) === normalized) return true;
  }
  return false;
}

function totpUri(secret, email) {
  const label = encodeURIComponent(`VEXO SOCIAL:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=VEXO%20SOCIAL&digits=6&period=30`;
}

function generateRecoveryCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i += 1) {
    codes.push(crypto.randomBytes(5).toString('hex').toUpperCase().match(/.{1,5}/g).join('-'));
  }
  return codes;
}

/* --------------------------------- почта -------------------------------- */

let transporter = null;
let mailMode = 'outbox';

function initMailer() {
  if (!config.SMTP_HOST || !config.SMTP_USER) {
    mailMode = 'outbox';
    return mailMode;
  }
  try {
    // eslint-disable-next-line global-require
    const nodemailer = require('nodemailer');
    transporter = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465,
      auth: { user: config.SMTP_USER, pass: config.SMTP_PASS },
    });
    mailMode = 'smtp';
  } catch (err) {
    console.error('[mail] SMTP недоступен:', err.message);
    mailMode = 'outbox';
  }
  return mailMode;
}

function mailModeName() {
  return mailMode;
}

async function sendMail(to, subject, html) {
  const now = Date.now();
  db.run('INSERT INTO outbox (to_email, subject, body, sent, created_at) VALUES (?, ?, ?, 0, ?)',
    [to, subject, html, now]);
  if (mailMode === 'smtp' && transporter) {
    try {
      await transporter.sendMail({ from: config.MAIL_FROM, to, subject, html });
      db.run('UPDATE outbox SET sent = 1 WHERE id = (SELECT MAX(id) FROM outbox WHERE to_email = ?)', [to]);
      return { sent: true };
    } catch (err) {
      console.error('[mail] ошибка отправки:', err.message);
      return { sent: false, error: err.message };
    }
  }
  return { sent: false, mode: 'outbox' };
}

/* ---------------------------- ограничение частоты ----------------------- */

const buckets = new Map();

function rateLimit({ windowMs = 60000, max = 10, keyPrefix = 'rl', message = 'Слишком много попыток. Попробуйте позже.' } = {}) {
  return (req, res, next) => {
    const key = `${keyPrefix}:${req.ip}`;
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > max) {
      const retry = Math.ceil((bucket.resetAt - now) / 1000);
      res.set('Retry-After', String(retry));
      return res.status(429).json({ error: message, retryAfter: retry });
    }
    return next();
  };
}

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.resetAt < now) buckets.delete(key);
}, 60000).unref();

/* -------------------------------- валидация ----------------------------- */

const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'owner', 'root', 'vexo', 'support', 'moderator', 'mod', 'system',
  'settings', 'api', 'login', 'register', 'search', 'news', 'shorts', 'channels', 'messages',
]);

function validateUsername(username) {
  const value = String(username || '').trim();
  if (!/^[a-zA-Z0-9_.]{3,24}$/.test(value)) {
    return { ok: false, error: 'Никнейм: 3–24 символа, латиница, цифры, точка или подчёркивание.' };
  }
  if (RESERVED_USERNAMES.has(value.toLowerCase())) {
    return {
      ok: false,
      error: `Никнейм «${value}» зарезервирован платформой (служебное имя). Добавьте цифры или «_» — например, ${value}_1.`,
    };
  }
  return { ok: true, value };
}

function validateEmail(email) {
  const value = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(value) || value.length > 190) {
    return { ok: false, error: 'Введите корректный адрес электронной почты.' };
  }
  return { ok: true, value };
}

function validatePassword(password) {
  const value = String(password || '');
  if (value.length < 8) return { ok: false, error: 'Пароль должен содержать минимум 8 символов.' };
  if (!/[a-zA-Zа-яА-Я]/.test(value) || !/\d/.test(value)) {
    return { ok: false, error: 'Пароль должен содержать буквы и цифры.' };
  }
  return { ok: true, value };
}

function cleanText(value, max = 5000) {
  return String(value == null ? '' : value).replace(/\u0000/g, '').trim().slice(0, max);
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

module.exports = {
  hashPassword, verifyPassword, sha256, randomToken,
  parseCookies, setSessionCookie, clearSessionCookie, sessionToken,
  createSession, findSession, destroySession,
  generateTotpSecret, verifyTotp, totpUri, generateRecoveryCodes,
  initMailer, mailModeName, sendMail,
  rateLimit, validateUsername, validateEmail, validatePassword, cleanText, escapeHtml,
  COOKIE_NAME,
};
