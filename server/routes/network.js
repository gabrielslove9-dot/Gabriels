'use strict';

/** Управление соцсетью: код доступа, режимы платформы, держатели доступа. */

const express = require('express');
const db = require('../db');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const network = require('../lib/network');

const router = express.Router();

const attempts = new Map();

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход в аккаунт.' });
  return next();
}

function tooMany(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((ts) => now - ts < 10 * 60 * 1000);
  attempts.set(ip, list);
  return list.length >= 8;
}

function noteFailure(ip) {
  const list = attempts.get(ip) || [];
  list.push(Date.now());
  attempts.set(ip, list);
}

/** Открытое состояние платформы: нужно странице входа и карточке кода. */
router.get('/network/state', (req, res) => {
  const current = network.flags();
  res.json({
    flags: {
      maintenance: current.maintenance,
      registration_closed: current.registration_closed,
      login_blocked: current.login_blocked,
      read_only: current.read_only,
      message: current.message,
    },
    access: Boolean(req.user && network.isAdmin(req.user.id)),
    can_manage: Boolean(req.user && network.isAdmin(req.user.id)),
    owner: Boolean(req.user && network.isOwner(req.user.id)),
    updated_at: current.updated_at,
  });
});

/** Проверка кода доступа: открывает панель управления соцсетью этому аккаунту. */
router.post('/network/unlock', requireUser, (req, res) => {
  const ip = req.ip || 'unknown';
  if (tooMany(ip)) {
    return res.status(429).json({ error: 'Слишком много попыток. Попробуйте снова через 10 минут.' });
  }
  if (!network.verifyCode(req.body && req.body.code)) {
    noteFailure(ip);
    perms.logAudit(req.user.id, 'network.code_failed', 'user', req.user.id, {}, req.ip);
    return res.status(403).json({ error: 'Неверный код доступа.' });
  }
  attempts.delete(ip);
  network.unlock(req.user.id);
  perms.logAudit(req.user.id, 'network.code_accepted', 'user', req.user.id, {}, req.ip);
  const user = req.user;
  res.json({
    ok: true,
    user: {
      ...user,
      network_admin: true,
      can_network: true,
    },
    flags: network.flags(),
  });
});

/** Управление режимами платформы — только владелец и держатели кода. */
router.post('/network/flags', requireUser, (req, res) => {
  if (!network.isAdmin(req.user.id)) {
    return res.status(403).json({ error: 'Нужен код доступа к управлению соцсетью.' });
  }
  const before = network.flags();
  const body = req.body || {};
  const patch = {};
  for (const key of ['maintenance', 'registration_closed', 'login_blocked', 'read_only']) {
    if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = Boolean(body[key]);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'message')) patch.message = String(body.message || '');
  const after = network.setFlags(patch);
  perms.logAudit(req.user.id, 'network.flags', 'platform', null, { before, after }, req.ip);
  db.run(
    'INSERT INTO admin_notifications (type, title, body, target_type, target_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
    ['network', 'Изменены режимы платформы', JSON.stringify(after).slice(0, 500), 'platform', null, Date.now()],
  );
  res.json({ ok: true, flags: after });
});

/** Список аккаунтов с доступом к управлению соцсетью. */
router.get('/network/admins', auth.requireUser, (req, res) => {
  if (!network.isAdmin(req.user.id)) return res.status(403).json({ error: 'Нет доступа.' });
  res.json({ items: network.admins() });
});

/** Владелец или держатель кода может закрыть доступ другому аккаунту. */
router.post('/network/admins/:id/revoke', auth.requireUser, (req, res) => {
  if (!network.isAdmin(req.user.id)) return res.status(403).json({ error: 'Нет доступа.' });
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: 'Некорректный аккаунт.' });
  if (network.isOwner(id)) return res.status(400).json({ error: 'Доступ владельца не отзывается.' });
  network.revoke(id);
  perms.logAudit(req.user.id, 'network.access_revoked', 'user', id, {}, req.ip);
  res.json({ ok: true });
});

/** Сводка для экрана управления: счётчики и текущее состояние. */
router.get('/network/overview', auth.requireUser, (req, res) => {
  if (!network.isAdmin(req.user.id)) return res.status(403).json({ error: 'Нет доступа.' });
  const count = (sql, params) => Number(db.get(sql, params || []).c);
  res.json({
    flags: network.flags(),
    stats: {
      users: count("SELECT COUNT(*) AS c FROM users WHERE status = 'active'"),
      deleted: count("SELECT COUNT(*) AS c FROM users WHERE status = 'deleted'"),
      blocked: count("SELECT COUNT(*) AS c FROM users WHERE status = 'blocked'"),
      posts: count("SELECT COUNT(*) AS c FROM posts WHERE status = 'published'"),
      videos: count("SELECT COUNT(*) AS c FROM videos WHERE status = 'published'"),
      live: count("SELECT COUNT(*) AS c FROM streams WHERE status = 'live'"),
      admins: count('SELECT COUNT(*) AS c FROM users WHERE network_admin = 1'),
    },
    admins: network.admins(),
  });
});

module.exports = router;
