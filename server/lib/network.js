'use strict';

/**
 * Управление соцсетью: код доступа и режимы платформы.
 *
 * Код доступа хранится на сервере в виде SHA-256-хеша и никогда не попадает
 * в браузерный бандл. Переменная окружения NETWORK_CONTROL_CODE позволяет
 * задать свой код без изменения исходников.
 */

const crypto = require('crypto');
const db = require('../db');

const DEFAULT_CODE_HASH = '431639e775e031d68fcd9fdea4cd21c36e1d9c911f63ff38da3d3814f602de8c';

const KEYS = {
  maintenance: 'net.maintenance',
  registration_closed: 'net.registration_closed',
  login_blocked: 'net.login_blocked',
  read_only: 'net.read_only',
  message: 'net.message',
  updated_at: 'net.updated_at',
};

function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function verifyCode(code) {
  const raw = String(code == null ? '' : code).trim();
  if (!raw) return false;
  const envCode = process.env.NETWORK_CONTROL_CODE;
  if (envCode) return safeEqual(sha256(raw), sha256(envCode));
  return safeEqual(sha256(raw), DEFAULT_CODE_HASH);
}

function flags() {
  return {
    maintenance: Boolean(db.setting(KEYS.maintenance, false)),
    registration_closed: Boolean(db.setting(KEYS.registration_closed, false)),
    login_blocked: Boolean(db.setting(KEYS.login_blocked, false)),
    read_only: Boolean(db.setting(KEYS.read_only, false)),
    message: String(db.setting(KEYS.message, '') || ''),
    updated_at: Number(db.setting(KEYS.updated_at, 0)) || null,
  };
}

function setFlags(patch = {}) {
  const next = flags();
  for (const key of ['maintenance', 'registration_closed', 'login_blocked', 'read_only']) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) next[key] = Boolean(patch[key]);
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'message')) {
    next.message = String(patch.message || '').slice(0, 400);
  }
  for (const key of ['maintenance', 'registration_closed', 'login_blocked', 'read_only']) {
    db.setSetting(KEYS[key], next[key]);
  }
  db.setSetting(KEYS.message, next.message);
  db.setSetting(KEYS.updated_at, Date.now());
  next.updated_at = Date.now();
  return next;
}

function isOwner(userId) {
  if (!userId) return false;
  return Boolean(db.get("SELECT 1 AS x FROM user_roles WHERE user_id = ? AND role_slug = 'owner'", [userId]));
}

function isAdmin(userId) {
  if (!userId) return false;
  if (isOwner(userId)) return true;
  const row = db.get('SELECT network_admin FROM users WHERE id = ?', [userId]);
  return Boolean(row && Number(row.network_admin));
}

function unlock(userId) {
  db.run('UPDATE users SET network_admin = 1 WHERE id = ?', [userId]);
}

function revoke(userId) {
  db.run('UPDATE users SET network_admin = 0 WHERE id = ?', [userId]);
}

function admins() {
  return db.all(
    `SELECT u.id, u.username, u.email, u.created_at, u.network_admin
     FROM users u WHERE u.network_admin = 1 AND u.status != 'deleted' ORDER BY u.username ASC`,
  );
}

/**
 * Проверка режимов платформы для всех запросов API.
 * Владелец и держатели кода доступа работают всегда — ограничения их не касаются.
 */
function guard(req, res, next) {
  const path = req.path || '';
  if (path.startsWith('/network') || path.startsWith('/owner') || path.startsWith('/auth')) return next();
  if (req.user && isAdmin(req.user.id)) return next();

  const current = flags();
  if (current.maintenance) {
    return res.status(503).json({
      error: current.message || 'VEXO SOCIAL временно закрыта: на платформе технические работы.',
      maintenance: true,
      message: current.message || '',
    });
  }
  if (current.read_only && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    return res.status(403).json({
      error: 'Платформа временно работает в режиме чтения: публикация и изменения недоступны.',
    });
  }
  return next();
}

module.exports = {
  verifyCode,
  flags,
  setFlags,
  isOwner,
  isAdmin,
  unlock,
  revoke,
  admins,
  guard,
};
