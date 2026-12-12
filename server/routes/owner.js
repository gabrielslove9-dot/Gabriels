'use strict';

/**
 * OWNER PANEL — управление платформой VEXO SOCIAL.
 * Доступ только роли OWNER (проверка на сервере, а не только в интерфейсе).
 * Каталог операций строится из РЕАЛЬНЫХ записей БД: каждая операция выполняет
 * настоящее действие над настоящим объектом и пишется в журнал.
 */

const fs = require('fs');
const path = require('path');
const express = require('express');
const db = require('../db');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const game = require('../lib/gamification');
const config = require('../config');

const router = express.Router();
router.use(perms.requireOwner);

const BADGE_KEYS = Object.keys(perms.BADGE_TYPES).filter((type) => type !== 'none');
const PERMISSION_KEYS = perms.PERMISSIONS.map((p) => p.key).filter((key) => key !== '*');
const BACKUP_DIR = path.join(path.dirname(db.DB_PATH), 'backups');

const SECTIONS = [
  { key: 'stats', title: 'Главная статистика', icon: '📊' },
  { key: 'users', title: 'Пользователи', icon: '👥' },
  { key: 'accounts', title: 'Аккаунты', icon: '🪪' },
  { key: 'roles', title: 'Роли', icon: '🎭' },
  { key: 'badges', title: 'Галочки', icon: '✔️' },
  { key: 'bloggers', title: 'Блогеры', icon: '🎥' },
  { key: 'popular', title: 'Популярные блогеры', icon: '🔥' },
  { key: 'videos', title: 'Видео', icon: '🎬' },
  { key: 'shorts', title: 'Shorts', icon: '📱' },
  { key: 'posts', title: 'Публикации', icon: '📝' },
  { key: 'comments', title: 'Комментарии', icon: '💬' },
  { key: 'channels', title: 'Каналы', icon: '📺' },
  { key: 'streams', title: 'Стримы', icon: '🔴', path: '/owner-center?tab=control' },
  { key: 'news', title: 'Новости', icon: '📰' },
  { key: 'ads', title: 'Реклама', icon: '📣' },
  { key: 'announcements', title: 'Объявления', icon: '📢' },
  { key: 'music', title: 'Музыкальная библиотека', icon: '🎵' },
  { key: 'points', title: 'Очки и достижения', icon: '🏆' },
  { key: 'reports', title: 'Жалобы', icon: '🚩' },
  { key: 'rules', title: 'Правила', icon: '📜', path: '/owner-center?tab=rules' },
  { key: 'moderation', title: 'Модерация', icon: '⚖️' },
  { key: 'pm', title: 'Личные сообщения', icon: '🔐', path: '/owner-center?tab=pm' },
  { key: 'support', title: 'Поддержка', icon: '🎧' },
  { key: 'security', title: 'Безопасность', icon: '🔐' },
  { key: 'audit', title: 'Журнал действий', icon: '🧾' },
  { key: 'system', title: 'Настройки системы', icon: '⚙️' },
  { key: 'backups', title: 'Резервные копии', icon: '💾' },
  { key: 'analytics', title: 'Статистика платформы', icon: '📈' },
  { key: 'catalog', title: 'Каталог операций', icon: '🧩' },
];

const SETTINGS_WHITELIST = new Set(Object.keys({
  ads_enabled: 1, ads_default_frequency: 1, free_ads_per_day: 1, registration_open: 1,
  maintenance: 1, platform_name: 1, max_video_mb: 1, owner_panel_notice: 1,
}));

function num(sql, params = []) {
  const row = db.get(sql, params);
  if (!row) return 0;
  const value = Object.values(row)[0];
  return Number(value) || 0;
}

function pageParams(req, defaultLimit = 30) {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || defaultLimit));
  const page = Math.max(1, Number(req.query.page) || 1);
  return { limit, page, offset: (page - 1) * limit };
}

/* ------------------------------- статистика ------------------------------ */

router.get('/overview', (req, res) => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const stats = {
    users: num('SELECT COUNT(*) FROM users WHERE status != ?', ['deleted']),
    verified_users: num('SELECT COUNT(*) FROM users WHERE email_verified = 1'),
    new_users_24h: num('SELECT COUNT(*) FROM users WHERE created_at > ?', [now - day]),
    videos: num("SELECT COUNT(*) FROM videos WHERE status = 'published'"),
    shorts: num("SELECT COUNT(*) FROM videos WHERE status = 'published' AND kind = 'short'"),
    posts: num("SELECT COUNT(*) FROM posts WHERE status = 'published'"),
    comments: num("SELECT COUNT(*) FROM comments WHERE status = 'published'"),
    channels: num('SELECT COUNT(*) FROM channels'),
    news: num("SELECT COUNT(*) FROM posts WHERE type = 'news' AND status = 'published'"),
    ads_active: num("SELECT COUNT(*) FROM ads WHERE status = 'active'"),
    ads_pending: num("SELECT COUNT(*) FROM ads WHERE status = 'pending'"),
    open_reports: num("SELECT COUNT(*) FROM reports WHERE status = 'open'"),
    messages: num('SELECT COUNT(*) FROM messages'),
    sessions: num('SELECT COUNT(*) FROM sessions WHERE expires_at > ?', [now]),
    points: num('SELECT COALESCE(SUM(points), 0) FROM users'),
    tracks: num('SELECT COUNT(*) FROM music_tracks'),
    audit_events: num('SELECT COUNT(*) FROM audit_log'),
    roles: num('SELECT COUNT(*) FROM roles'),
    custom_roles: num('SELECT COUNT(*) FROM roles WHERE is_system = 0'),
    owners: num("SELECT COUNT(*) FROM user_roles WHERE role_slug = 'owner'"),
    total_views: num('SELECT COALESCE(SUM(views), 0) FROM videos'),
  };
  const sections = SECTIONS.map((section) => ({ ...section, count: sectionCount(section.key, stats) }));
  return res.json({
    stats,
    sections,
    owner_email: config.OWNER_EMAIL,
    catalog_size: buildCatalog().length,
    server_time: now,
    settings: db.all('SELECT key, value FROM system_settings').reduce((acc, row) => {
      acc[row.key] = perms.safeJson(row.value, row.value);
      return acc;
    }, {}),
  });
});

function sectionCount(key, stats) {
  const map = {
    stats: stats.users, users: stats.users, accounts: stats.users, roles: stats.roles,
    badges: BADGE_KEYS.length, bloggers: num("SELECT COUNT(*) FROM user_roles WHERE role_slug IN ('blogger','creator')"),
    popular: num("SELECT COUNT(*) FROM user_roles WHERE role_slug = 'popular_blogger'"),
    videos: stats.videos, shorts: stats.shorts, posts: stats.posts, comments: stats.comments,
    channels: stats.channels, news: stats.news, ads: stats.ads_active + stats.ads_pending,
    announcements: num('SELECT COUNT(*) FROM announcements'),
    streams: num("SELECT COUNT(*) FROM streams WHERE status IN ('live','paused')"),
    rules: num('SELECT COUNT(*) FROM rules'),
    pm: num("SELECT COUNT(*) FROM reports WHERE target_type = 'message' AND status = 'open'"),
    music: stats.tracks, points: stats.points, reports: stats.open_reports,
    moderation: stats.open_reports, support: num("SELECT COUNT(*) FROM reports WHERE target_type = 'support' AND status = 'open'"),
    security: stats.sessions, audit: stats.audit_events, system: 8, backups: backupList().length,
    analytics: stats.users, catalog: buildCatalog().length,
  };
  return map[key] ?? 0;
}

/* -------------------------------- пользователи ---------------------------- */

function userRow(user) {
  return {
    ...perms.publicUser(user, { email: user.email, email_verified: !!user.email_verified }),
    extra_permissions: db.all('SELECT permission FROM user_permissions WHERE user_id = ?', [user.id]).map((r) => r.permission),
    followers: num('SELECT COUNT(*) FROM follows WHERE following_id = ?', [user.id]),
    following: num('SELECT COUNT(*) FROM follows WHERE follower_id = ?', [user.id]),
    videos: num('SELECT COUNT(*) FROM videos WHERE author_id = ?', [user.id]),
    posts: num('SELECT COUNT(*) FROM posts WHERE author_id = ?', [user.id]),
    ads_per_hour: user.ads_per_hour,
    last_login_at: user.last_login_at,
    created_at: user.created_at,
  };
}

router.get('/users', (req, res) => {
  const { limit, page, offset } = pageParams(req, 25);
  const q = String(req.query.q || '').trim().toLowerCase();
  const role = String(req.query.role || '').trim();
  const badge = String(req.query.badge || '').trim();
  const status = String(req.query.status || '').trim();
  const sort = String(req.query.sort || 'created_at');
  const dir = String(req.query.dir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const sortable = { created_at: 'u.created_at', username: 'u.username', points: 'u.points', last_login_at: 'u.last_login_at' };

  const where = ['u.status != ?'];
  const params = ['deleted'];
  if (q) { where.push('(u.username_lower LIKE ? OR u.email LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
  if (status) { where.push('u.status = ?'); params.push(status); }
  if (role) { where.push('EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_slug = ?)'); params.push(role); }
  if (badge) { where.push('EXISTS (SELECT 1 FROM user_badges ub WHERE ub.user_id = u.id AND ub.type = ?)'); params.push(badge); }

  const sql = `SELECT u.* FROM users u WHERE ${where.join(' AND ')} ORDER BY ${sortable[sort] || 'u.created_at'} ${dir} LIMIT ? OFFSET ?`;
  const users = db.all(sql, [...params, limit, offset]).map(userRow);
  const total = num(`SELECT COUNT(*) FROM users u WHERE ${where.join(' AND ')}`, params);
  return res.json({ users, total, page, limit, roles: perms.roleList(), badge_types: perms.BADGE_TYPES });
});

router.post('/users/:id/roles', (req, res) => {
  const user = db.get('SELECT * FROM users WHERE id = ?', [Number(req.params.id)]);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден.' });
  const slug = String(req.body.role || '');
  const role = perms.roleRow(slug);
  if (!role) return res.status(400).json({ error: 'Роль не найдена.' });
  const action = req.body.action === 'revoke' ? 'revoke' : 'grant';
  const expiresAt = req.body.expires_at ? Number(req.body.expires_at) : null;

  if (action === 'grant') {
    db.run('INSERT OR REPLACE INTO user_roles (user_id, role_slug, granted_by, granted_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      [user.id, slug, req.user.id, Date.now(), expiresAt]);
    if (slug === 'owner') {
      db.run('UPDATE users SET is_owner = 1, ads_per_hour = 0 WHERE id = ?', [user.id]);
      grantBadgeRow(user.id, 'owner', req.user.id, null);
    }
    game.notify(user.id, { type: 'role', actorId: req.user.id, text: `Вам выдана роль ${role.name}.` });
  } else {
    if (slug === 'owner') {
      const owners = num("SELECT COUNT(*) FROM user_roles WHERE role_slug = 'owner'");
      if (owners <= 1) return res.status(400).json({ error: 'Нельзя снять роль OWNER с последнего владельца платформы.' });
      db.run('UPDATE users SET is_owner = 0 WHERE id = ?', [user.id]);
      db.run("DELETE FROM user_badges WHERE user_id = ? AND type = 'owner'", [user.id]);
    }
    db.run('DELETE FROM user_roles WHERE user_id = ? AND role_slug = ?', [user.id, slug]);
    game.notify(user.id, { type: 'role', actorId: req.user.id, text: `Роль ${role.name} снята.` });
  }
  perms.logAudit(req.user.id, `owner.role.${action}`, 'user', user.id, { role: slug, expires_at: expiresAt }, req.ip);
  return res.json({ ok: true, user: userRow(db.get('SELECT * FROM users WHERE id = ?', [user.id])) });
});

function grantBadgeRow(userId, type, grantedBy, expiresAt) {
  const meta = perms.BADGE_TYPES[type];
  if (!meta) return false;
  db.run('DELETE FROM user_badges WHERE user_id = ? AND type = ?', [userId, type]);
  db.run('INSERT INTO user_badges (user_id, type, label, color, granted_by, granted_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [userId, type, meta.label.split(' — ')[0], meta.color || '#a855f7', grantedBy, Date.now(), expiresAt]);
  return true;
}

router.post('/users/:id/badges', (req, res) => {
  const user = db.get('SELECT * FROM users WHERE id = ?', [Number(req.params.id)]);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден.' });
  const type = String(req.body.badge || '');
  if (!BADGE_KEYS.includes(type)) return res.status(400).json({ error: 'Неизвестный тип значка.' });
  const action = req.body.action === 'revoke' ? 'revoke' : 'grant';
  if (action === 'grant') {
    grantBadgeRow(user.id, type, req.user.id, req.body.expires_at ? Number(req.body.expires_at) : null);
    if (type === 'blue') {
      db.run("INSERT OR IGNORE INTO user_roles (user_id, role_slug, granted_by, granted_at, expires_at) VALUES (?, 'verified', ?, ?, NULL)",
        [user.id, req.user.id, Date.now()]);
    }
    if (type === 'purple') {
      db.run("INSERT OR IGNORE INTO user_roles (user_id, role_slug, granted_by, granted_at, expires_at) VALUES (?, 'popular_blogger', ?, ?, NULL)",
        [user.id, req.user.id, Date.now()]);
    }
  } else {
    db.run('DELETE FROM user_badges WHERE user_id = ? AND type = ?', [user.id, type]);
  }
  perms.logAudit(req.user.id, `owner.badge.${action}`, 'user', user.id, { badge: type }, req.ip);
  game.notify(user.id, { type: 'badge', actorId: req.user.id, text: action === 'grant' ? 'Вам выдан новый значок.' : 'Значок снят.' });
  return res.json({ ok: true, user: userRow(db.get('SELECT * FROM users WHERE id = ?', [user.id])) });
});

router.post('/users/:id/permissions', (req, res) => {
  const user = db.get('SELECT * FROM users WHERE id = ?', [Number(req.params.id)]);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден.' });
  const permission = String(req.body.permission || '');
  if (!PERMISSION_KEYS.includes(permission)) return res.status(400).json({ error: 'Неизвестное разрешение.' });
  if (req.body.action === 'revoke') {
    db.run('DELETE FROM user_permissions WHERE user_id = ? AND permission = ?', [user.id, permission]);
  } else {
    db.run('INSERT OR IGNORE INTO user_permissions (user_id, permission, granted_by, granted_at) VALUES (?, ?, ?, ?)',
      [user.id, permission, req.user.id, Date.now()]);
  }
  perms.logAudit(req.user.id, 'owner.permission.change', 'user', user.id, { permission, action: req.body.action || 'grant' }, req.ip);
  return res.json({ ok: true, user: userRow(db.get('SELECT * FROM users WHERE id = ?', [user.id])) });
});

router.post('/users/:id/status', (req, res) => {
  const user = db.get('SELECT * FROM users WHERE id = ?', [Number(req.params.id)]);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден.' });
  const action = String(req.body.action || '');
  const reason = auth.cleanText(req.body.reason, 300) || null;
  const now = Date.now();

  if (action === 'ban' || action === 'suspend') {
    if (perms.isOwner(user.id)) return res.status(400).json({ error: 'Нельзя заблокировать владельца платформы.' });
    db.run("UPDATE users SET status = 'banned', ban_reason = ? WHERE id = ?", [reason, user.id]);
    db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
  } else if (action === 'unban') {
    db.run("UPDATE users SET status = 'active', ban_reason = NULL WHERE id = ?", [user.id]);
  } else if (action === 'verify') {
    db.run('UPDATE users SET email_verified = 1 WHERE id = ?', [user.id]);
  } else if (action === 'unverify') {
    db.run('UPDATE users SET email_verified = 0 WHERE id = ?', [user.id]);
  } else if (action === 'delete') {
    if (perms.isOwner(user.id)) return res.status(400).json({ error: 'Нельзя удалить аккаунт владельца.' });
    db.run("UPDATE users SET status = 'deleted', deleted_at = ?, email = ? WHERE id = ?",
      [now, `deleted+${user.id}@vexo.local`, user.id]);
    db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
  } else if (action === 'restore') {
    db.run("UPDATE users SET status = 'active', deleted_at = NULL WHERE id = ?", [user.id]);
  } else if (action === 'logout_all') {
    db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
  } else if (action === 'reset_ads') {
    db.run('UPDATE users SET ads_per_hour = ? WHERE id = ?', [db.setting('ads_default_frequency', 2), user.id]);
  } else {
    return res.status(400).json({ error: 'Неизвестное действие.' });
  }
  perms.logAudit(req.user.id, `owner.user.${action}`, 'user', user.id, { reason }, req.ip);
  return res.json({ ok: true, user: userRow(db.get('SELECT * FROM users WHERE id = ?', [user.id])) });
});

router.delete('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const user = db.get('SELECT * FROM users WHERE id = ?', [id]);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден.' });
  if (perms.isOwner(user.id)) return res.status(400).json({ error: 'Нельзя удалить аккаунт владельца.' });
  if (user.id === req.user.id) return res.status(400).json({ error: 'Нельзя удалить собственный аккаунт.' });
  const safe = (sql, params) => { try { db.run(sql, params); } catch { /* связанной таблицы может не быть */ } };

  const streams = db.all('SELECT id FROM streams WHERE user_id = ?', [id]) || [];
  for (const stream of streams) {
    safe('DELETE FROM stream_chat WHERE stream_id = ?', [stream.id]);
    safe('DELETE FROM stream_viewers WHERE stream_id = ?', [stream.id]);
    safe('UPDATE stream_permissions SET status = \'revoked\' WHERE stream_id = ?', [stream.id]);
    safe('DELETE FROM streams WHERE id = ?', [stream.id]);
  }
  safe('DELETE FROM sessions WHERE user_id = ?', [id]);
  db.run("UPDATE users SET status = 'deleted', deleted_at = ?, email = ?, username = ?, bio = NULL, avatar_url = NULL, cover_url = NULL WHERE id = ?",
    [Date.now(), `deleted+${id}@vexo.local`, `deleted_${id}`, id]);
  perms.logAudit(req.user.id, 'owner.user.purge', 'user', id, { username: user.username, streams: streams.length }, req.ip);
  res.json({ ok: true, deleted_streams: streams.length });
});

router.post('/broadcast', (req, res) => {
  const title = auth.cleanText(req.body.title, 140);
  const body = auth.cleanText(req.body.text, 1200);
  if (!title) return res.status(400).json({ error: 'Введите заголовок рассылки.' });
  const text = body ? `${title}: ${body}` : title;
  const users = db.all("SELECT id FROM users WHERE status = 'active' AND id != ?", [req.user.id]) || [];
  let sent = 0;
  for (const row of users) {
    try {
      game.notify(row.id, { type: 'system', actorId: req.user.id, targetType: 'system', targetId: 0, text });
      sent += 1;
    } catch { /* пропускаем отдельного получателя */ }
  }
  perms.logAudit(req.user.id, 'owner.broadcast', 'system', 0, { sent, title }, req.ip);
  res.json({ ok: true, sent });
});

router.post('/users/:id/points', (req, res) => {
  const user = db.get('SELECT * FROM users WHERE id = ?', [Number(req.params.id)]);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден.' });
  const amount = Math.max(-100000, Math.min(100000, Number(req.body.amount) || 0));
  if (!amount) return res.status(400).json({ error: 'Укажите количество очков.' });
  game.award(user.id, amount, 'owner_adjust', { by: req.user.id });
  perms.logAudit(req.user.id, 'owner.points.adjust', 'user', user.id, { amount }, req.ip);
  return res.json({ ok: true, user: userRow(db.get('SELECT * FROM users WHERE id = ?', [user.id])) });
});

router.post('/users/bulk', (req, res) => {
  const ids = Array.isArray(req.body.user_ids) ? req.body.user_ids.map(Number).filter(Boolean).slice(0, 500) : [];
  if (!ids.length) return res.status(400).json({ error: 'Выберите пользователей.' });
  const action = String(req.body.action || '');
  const value = String(req.body.value || '');
  const results = [];
  for (const id of ids) {
    const user = db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!user) { results.push({ id, ok: false, error: 'не найден' }); continue; }
    if (action === 'grant_role' || action === 'revoke_role') {
      const role = perms.roleRow(value);
      if (!role) { results.push({ id, ok: false, error: 'роль не найдена' }); continue; }
      if (value === 'owner' && action === 'grant') { results.push({ id, ok: false, error: 'OWNER назначается отдельно' }); continue; }
      if (action === 'grant') {
        db.run('INSERT OR REPLACE INTO user_roles (user_id, role_slug, granted_by, granted_at, expires_at) VALUES (?, ?, ?, ?, NULL)',
          [id, value, req.user.id, Date.now()]);
      } else {
        db.run('DELETE FROM user_roles WHERE user_id = ? AND role_slug = ?', [id, value]);
      }
    } else if (action === 'grant_badge' || action === 'revoke_badge') {
      if (!BADGE_KEYS.includes(value)) { results.push({ id, ok: false, error: 'значок неизвестен' }); continue; }
      if (action === 'grant') grantBadgeRow(id, value, req.user.id, null);
      else db.run('DELETE FROM user_badges WHERE user_id = ? AND type = ?', [id, value]);
    } else if (action === 'ban' || action === 'unban') {
      if (perms.isOwner(id)) { results.push({ id, ok: false, error: 'владелец' }); continue; }
      db.run('UPDATE users SET status = ?, ban_reason = ? WHERE id = ?',
        [action === 'ban' ? 'banned' : 'active', action === 'ban' ? 'массовая блокировка' : null, id]);
    } else {
      return res.status(400).json({ error: 'Неизвестное массовое действие.' });
    }
    results.push({ id, ok: true });
  }
  perms.logAudit(req.user.id, 'owner.bulk', 'user', null, { action, value, ids }, req.ip);
  return res.json({ ok: true, results, done: results.filter((r) => r.ok).length });
});

/* ---------------------------------- роли --------------------------------- */

router.get('/roles', (req, res) => {
  const roles = perms.roleList().map((role) => ({
    ...role,
    users: num('SELECT COUNT(*) FROM user_roles WHERE role_slug = ?', [role.slug]),
  }));
  return res.json({ roles, permissions: perms.PERMISSIONS, badge_types: perms.BADGE_TYPES });
});

router.post('/roles', (req, res) => {
  const slug = String(req.body.slug || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(slug)) return res.status(400).json({ error: 'Код роли: 3–32 символа, латиница, цифры и _.' });
  if (perms.roleRow(slug)) return res.status(409).json({ error: 'Роль с таким кодом уже существует.' });
  const name = auth.cleanText(req.body.name, 40);
  if (!name) return res.status(400).json({ error: 'Укажите название роли.' });
  const permissions = Array.isArray(req.body.permissions)
    ? req.body.permissions.filter((p) => PERMISSION_KEYS.includes(p)) : [];
  db.run('INSERT INTO roles (slug, name, color, badge, icon, priority, permissions, is_system, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)',
    [slug, name, auth.cleanText(req.body.color, 20) || '#8b5cf6', BADGE_KEYS.includes(req.body.badge) ? req.body.badge : 'none',
      auth.cleanText(req.body.icon, 8) || '🎭', Number(req.body.priority) || 10, JSON.stringify(permissions), Date.now()]);
  perms.logAudit(req.user.id, 'owner.role.create', 'role', null, { slug, permissions }, req.ip);
  return res.status(201).json({ ok: true, roles: perms.roleList() });
});

router.patch('/roles/:slug', (req, res) => {
  const role = perms.roleRow(req.params.slug);
  if (!role) return res.status(404).json({ error: 'Роль не найдена.' });
  const name = req.body.name !== undefined ? auth.cleanText(req.body.name, 40) : role.name;
  const color = req.body.color !== undefined ? auth.cleanText(req.body.color, 20) : role.color;
  const badge = req.body.badge !== undefined && (BADGE_KEYS.includes(req.body.badge) || req.body.badge === 'none') ? req.body.badge : role.badge;
  const icon = req.body.icon !== undefined ? auth.cleanText(req.body.icon, 8) : role.icon;
  const priority = req.body.priority !== undefined ? Number(req.body.priority) || 0 : role.priority;
  const permissions = req.body.permissions !== undefined && Array.isArray(req.body.permissions)
    ? req.body.permissions.filter((p) => PERMISSION_KEYS.includes(p)) : perms.safeJson(role.permissions, []);
  if (role.slug === 'owner' && !permissions.includes('*')) permissions.push('*');
  db.run('UPDATE roles SET name = ?, color = ?, badge = ?, icon = ?, priority = ?, permissions = ? WHERE slug = ?',
    [name, color, badge, icon, priority, JSON.stringify(permissions), role.slug]);
  perms.logAudit(req.user.id, 'owner.role.update', 'role', null, { slug: role.slug }, req.ip);
  return res.json({ ok: true, role: perms.roleRow(role.slug) });
});

router.delete('/roles/:slug', (req, res) => {
  const role = perms.roleRow(req.params.slug);
  if (!role) return res.status(404).json({ error: 'Роль не найдена.' });
  if (Number(role.is_system) === 1) return res.status(400).json({ error: 'Системную роль удалить нельзя, но можно изменить.' });
  db.run('DELETE FROM user_roles WHERE role_slug = ?', [role.slug]);
  db.run('DELETE FROM roles WHERE slug = ?', [role.slug]);
  perms.logAudit(req.user.id, 'owner.role.delete', 'role', null, { slug: role.slug }, req.ip);
  return res.json({ ok: true });
});

/* -------------------------------- контент --------------------------------- */

const CONTENT_MAP = {
  videos: { table: 'videos', title: 'title', author: 'author_id', where: "kind = 'long'" },
  shorts: { table: 'videos', title: 'title', author: 'author_id', where: "kind = 'short'" },
  posts: { table: 'posts', title: 'title', author: 'author_id', where: "type = 'post'" },
  news: { table: 'posts', title: 'title', author: 'author_id', where: "type = 'news'" },
  comments: { table: 'comments', title: 'body', author: 'user_id', where: '1=1' },
  channels: { table: 'channels', title: 'name', author: 'owner_id', where: '1=1' },
  music: { table: 'music_tracks', title: 'title', author: null, where: '1=1' },
};

router.get('/content/:type', (req, res) => {
  const cfg = CONTENT_MAP[req.params.type];
  if (!cfg) return res.status(404).json({ error: 'Неизвестный раздел контента.' });
  const { limit, page, offset } = pageParams(req);
  const q = String(req.query.q || '').trim();
  const where = [cfg.where];
  const params = [];
  if (q) { where.push(`${cfg.title} LIKE ?`); params.push(`%${q}%`); }
  if (req.query.status) { where.push('status = ?'); params.push(String(req.query.status)); }
  const rows = db.all(`SELECT * FROM ${cfg.table} WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]);
  const total = num(`SELECT COUNT(*) FROM ${cfg.table} WHERE ${where.join(' AND ')}`, params);
  return res.json({ items: rows, total, page, limit, type: req.params.type });
});

router.post('/content/:type/:id/action', (req, res) => {
  const cfg = CONTENT_MAP[req.params.type];
  if (!cfg) return res.status(404).json({ error: 'Неизвестный раздел контента.' });
  const id = Number(req.params.id);
  const row = db.get(`SELECT * FROM ${cfg.table} WHERE id = ?`, [id]);
  if (!row) return res.status(404).json({ error: 'Запись не найдена.' });
  const action = String(req.body.action || '');
  const now = Date.now();

  if (cfg.table === 'music_tracks') {
    if (action !== 'delete') return res.status(400).json({ error: 'Для музыки доступно удаление.' });
    db.run('DELETE FROM music_tracks WHERE id = ?', [id]);
  } else if (action === 'delete') {
    db.run(`UPDATE ${cfg.table} SET status = 'removed' WHERE id = ?`, [id]);
  } else if (action === 'restore') {
    db.run(`UPDATE ${cfg.table} SET status = 'published' WHERE id = ?`, [id]);
  } else if (action === 'pin' && cfg.table === 'posts') {
    db.run('UPDATE posts SET pinned = 1 WHERE id = ?', [id]);
  } else if (action === 'unpin' && cfg.table === 'posts') {
    db.run('UPDATE posts SET pinned = 0 WHERE id = ?', [id]);
  } else {
    return res.status(400).json({ error: 'Неизвестное действие с контентом.' });
  }
  perms.logAudit(req.user.id, `owner.content.${action}`, req.params.type, id, {}, req.ip);
  if (action === 'delete' && row[cfg.author] && cfg.table !== 'music_tracks') {
    game.notify(row[cfg.author], { type: 'moderation', text: 'Ваш материал скрыт модерацией VEXO.' });
  }
  return res.json({ ok: true });
});

/* --------------------------------- реклама -------------------------------- */

router.get('/ads', (req, res) => {
  const { limit, page, offset } = pageParams(req);
  const status = String(req.query.status || '');
  const where = status ? 'WHERE status = ?' : '';
  const params = status ? [status] : [];
  const items = db.all(`SELECT * FROM ads ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
  const total = num(`SELECT COUNT(*) FROM ads ${where}`, params);
  const withStats = items.map((ad) => ({
    ...ad,
    impressions: num("SELECT COUNT(*) FROM ad_events WHERE ad_id = ? AND type = 'impression'", [ad.id]),
    clicks: num("SELECT COUNT(*) FROM ad_events WHERE ad_id = ? AND type = 'click'", [ad.id]),
  }));
  return res.json({ items: withStats, total, page, limit });
});

router.post('/ads/:id/action', (req, res) => {
  const ad = db.get('SELECT * FROM ads WHERE id = ?', [Number(req.params.id)]);
  if (!ad) return res.status(404).json({ error: 'Реклама не найдена.' });
  const action = String(req.body.action || '');
  const status = { approve: 'active', pause: 'paused', reject: 'rejected' }[action];
  if (!status) return res.status(400).json({ error: 'Неизвестное действие.' });
  db.run('UPDATE ads SET status = ?, starts_at = COALESCE(starts_at, ?) WHERE id = ?', [status, Date.now(), ad.id]);
  perms.logAudit(req.user.id, `owner.ad.${action}`, 'ad', ad.id, {}, req.ip);
  game.notify(ad.advertiser_id, { type: 'ads', text: `Статус вашей рекламы: ${status}.` });
  return res.json({ ok: true });
});

/* --------------------------------- жалобы --------------------------------- */

router.get('/reports', (req, res) => {
  const { limit, page, offset } = pageParams(req, 40);
  const status = String(req.query.status || 'open');
  const type = String(req.query.type || '');
  const where = [];
  const params = [];
  if (status && status !== 'all') { where.push('r.status = ?'); params.push(status); }
  if (type) { where.push('r.target_type = ?'); params.push(type); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const items = db.all(
    `SELECT r.*, u.username AS reporter_username FROM reports r
      LEFT JOIN users u ON u.id = r.reporter_id ${clause} ORDER BY r.id DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  const total = num(`SELECT COUNT(*) FROM reports r ${clause}`, params);
  return res.json({ items, total, page, limit });
});

router.post('/reports/:id/resolve', (req, res) => {
  const report = db.get('SELECT * FROM reports WHERE id = ?', [Number(req.params.id)]);
  if (!report) return res.status(404).json({ error: 'Жалоба не найдена.' });
  const resolution = String(req.body.resolution || 'resolved');
  const note = auth.cleanText(req.body.note, 500) || '';
  db.run('UPDATE reports SET status = ?, resolved_by = ?, resolution = ? WHERE id = ?',
    [resolution === 'reject' ? 'rejected' : 'resolved', req.user.id, note, report.id]);
  if (req.body.remove_content && report.target_type !== 'support') {
    const table = { video: 'videos', post: 'posts', comment: 'comments' }[report.target_type];
    if (table) db.run(`UPDATE ${table} SET status = 'removed' WHERE id = ?`, [report.target_id]);
  }
  perms.logAudit(req.user.id, 'owner.report.resolve', report.target_type, report.target_id, { resolution, note }, req.ip);
  game.notify(report.reporter_id, { type: 'report', text: 'Ваша жалоба рассмотрена модерацией VEXO.' });
  return res.json({ ok: true });
});

/* ------------------------------ журнал, система --------------------------- */

router.get('/audit', (req, res) => {
  const { limit, page, offset } = pageParams(req, 50);
  const q = String(req.query.q || '').trim();
  const where = [];
  const params = [];
  if (q) { where.push('(a.action LIKE ? OR a.target_type LIKE ? OR u.username LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const items = db.all(
    `SELECT a.*, u.username AS actor_username FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
      ${clause} ORDER BY a.id DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
  const total = num(`SELECT COUNT(*) FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ${clause}`, params);
  return res.json({ items, total, page, limit });
});

router.get('/security', (req, res) => {
  const now = Date.now();
  return res.json({
    sessions: num('SELECT COUNT(*) FROM sessions WHERE expires_at > ?', [now]),
    twofa_users: num('SELECT COUNT(*) FROM users WHERE totp_enabled = 1'),
    owners: num("SELECT COUNT(*) FROM user_roles WHERE role_slug = 'owner'"),
    blocked_users: num("SELECT COUNT(*) FROM users WHERE status = 'banned'"),
    open_reports: num("SELECT COUNT(*) FROM reports WHERE status = 'open'"),
    denied: db.all("SELECT a.*, u.username AS actor_username FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id WHERE a.action LIKE '%denied%' ORDER BY a.id DESC LIMIT 20"),
    recent_sessions: db.all(`SELECT s.id, s.user_id, u.username, s.ip, s.created_at, s.expires_at FROM sessions s
      LEFT JOIN users u ON u.id = s.user_id WHERE s.expires_at > ? ORDER BY s.created_at DESC LIMIT 20`, [now]),
    mail_mode: auth.mailModeName(),
    owner_email: config.OWNER_EMAIL,
  });
});

router.get('/system', (req, res) => {
  const settings = db.all('SELECT key, value FROM system_settings').map((row) => ({
    key: row.key, value: perms.safeJson(row.value, row.value),
  }));
  return res.json({ settings, whitelist: Array.from(SETTINGS_WHITELIST), owner_email: config.OWNER_EMAIL, env: {
    smtp: auth.mailModeName(), public_url: config.PUBLIC_URL || null, node: process.version,
  } });
});

router.post('/system', (req, res) => {
  const key = String(req.body.key || '');
  if (!SETTINGS_WHITELIST.has(key)) return res.status(400).json({ error: 'Этот параметр нельзя изменить.' });
  const raw = req.body.value;
  let value = raw;
  if (typeof raw === 'string') {
    if (raw === 'true') value = true;
    else if (raw === 'false') value = false;
    else if (raw !== '' && !Number.isNaN(Number(raw))) value = Number(raw);
  }
  if (key === 'platform_name' && (!value || String(value).length > 60)) {
    return res.status(400).json({ error: 'Название платформы: до 60 символов.' });
  }
  db.setSetting(key, value);
  perms.logAudit(req.user.id, 'owner.system.set', 'setting', null, { key, value }, req.ip);
  return res.json({ ok: true, key, value });
});

/* ----------------------------- резервные копии ---------------------------- */

function backupList() {
  try {
    if (!fs.existsSync(BACKUP_DIR)) return [];
    return fs.readdirSync(BACKUP_DIR)
      .filter((name) => name.endsWith('.sqlite'))
      .map((name) => ({ name, size: fs.statSync(path.join(BACKUP_DIR, name)).size, created_at: fs.statSync(path.join(BACKUP_DIR, name)).mtimeMs }))
      .sort((a, b) => b.created_at - a.created_at);
  } catch {
    return [];
  }
}

router.get('/backups', (req, res) => res.json({ backups: backupList() }));

router.post('/backups', (req, res) => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  db.saveNow();
  const name = `vexo-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
  fs.copyFileSync(db.DB_PATH, path.join(BACKUP_DIR, name));
  perms.logAudit(req.user.id, 'owner.backup.create', 'backup', null, { name }, req.ip);
  return res.status(201).json({ ok: true, name, backups: backupList() });
});

router.post('/backups/:name/restore', (req, res) => {
  const name = path.basename(String(req.params.name));
  const file = path.join(BACKUP_DIR, name);
  if (!name.endsWith('.sqlite') || !fs.existsSync(file)) return res.status(404).json({ error: 'Копия не найдена.' });
  db.restoreFrom(file);
  perms.logAudit(req.user.id, 'owner.backup.restore', 'backup', null, { name }, req.ip);
  return res.json({ ok: true });
});

/* скачивание копии на компьютер */
router.get('/backups/current/download', (req, res) => {
  db.saveNow();
  perms.logAudit(req.user.id, 'owner.backup.download', 'backup', null, { name: 'current' }, req.ip);
  const name = `vexo-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.sqlite`;
  return res.download(db.DB_PATH, name);
});

router.get('/backups/:name/download', (req, res) => {
  const name = path.basename(String(req.params.name));
  const file = path.join(BACKUP_DIR, name);
  if (!name.endsWith('.sqlite') || !fs.existsSync(file)) return res.status(404).json({ error: 'Копия не найдена.' });
  perms.logAudit(req.user.id, 'owner.backup.download', 'backup', null, { name }, req.ip);
  return res.download(file, name);
});

/* восстановление базы из загруженного файла .sqlite (тело запроса — сам файл) */
const rawBackup = express.raw({
  type: ['application/octet-stream', 'application/x-sqlite3', 'application/vnd.sqlite3'],
  limit: '64mb',
});

router.post('/backups/upload', rawBackup, (req, res) => {
  const body = req.body;
  if (!body || !body.length) return res.status(400).json({ error: 'Файл не передан.' });
  if (body.length > 64 * 1024 * 1024) return res.status(413).json({ error: 'Файл слишком большой (максимум 64 МБ).' });
  if (body.subarray(0, 15).toString('latin1') !== 'SQLite format 3') {
    return res.status(400).json({ error: 'Это не файл базы VEXO: нужна копия с расширением .sqlite.' });
  }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const name = `upload-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
  const file = path.join(BACKUP_DIR, name);
  fs.writeFileSync(file, body);
  db.restoreFrom(file);
  perms.logAudit(req.user.id, 'owner.backup.restore', 'backup', null, { name, source: 'upload' }, req.ip);
  return res.status(201).json({ ok: true, name, backups: backupList() });
});

/* ------------------------------- аналитика -------------------------------- */

router.get('/analytics', (req, res) => {
  const day = 24 * 60 * 60 * 1000;
  const since = Date.now() - 13 * day;
  const series = [];
  for (let i = 0; i < 14; i += 1) {
    const start = since + i * day;
    const end = start + day;
    series.push({
      date: new Date(start).toISOString().slice(0, 10),
      users: num('SELECT COUNT(*) FROM users WHERE created_at >= ? AND created_at < ?', [start, end]),
      videos: num('SELECT COUNT(*) FROM videos WHERE created_at >= ? AND created_at < ?', [start, end]),
      posts: num('SELECT COUNT(*) FROM posts WHERE created_at >= ? AND created_at < ?', [start, end]),
      messages: num('SELECT COUNT(*) FROM messages WHERE created_at >= ? AND created_at < ?', [start, end]),
    });
  }
  const topCreators = db.all(`SELECT u.id, u.username, u.points,
      (SELECT COUNT(*) FROM videos v WHERE v.author_id = u.id) AS videos,
      (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers
    FROM users u WHERE u.status != 'deleted' ORDER BY followers DESC, points DESC LIMIT 10`);
  const ads = db.all(`SELECT a.id, a.title, a.status,
      (SELECT COUNT(*) FROM ad_events e WHERE e.ad_id = a.id AND e.type = 'impression') AS impressions,
      (SELECT COUNT(*) FROM ad_events e WHERE e.ad_id = a.id AND e.type = 'click') AS clicks
    FROM ads a ORDER BY a.id DESC LIMIT 20`);
  return res.json({ series, topCreators, ads });
});

/* --------------------------- каталог операций ----------------------------- */

function buildCatalog() {
  const ops = [];
  const users = db.all("SELECT id, username FROM users WHERE status != 'deleted' ORDER BY id LIMIT 1000");
  const roles = perms.roleList();
  const posts = db.all("SELECT id, title FROM posts ORDER BY id DESC LIMIT 300");
  const videos = db.all("SELECT id, title, kind FROM videos ORDER BY id DESC LIMIT 300");
  const comments = db.all("SELECT id, body FROM comments ORDER BY id DESC LIMIT 300");
  const channels = db.all('SELECT id, name FROM channels ORDER BY id DESC LIMIT 100');
  const ads = db.all('SELECT id, title, status FROM ads ORDER BY id DESC LIMIT 100');
  const reports = db.all('SELECT id, target_type FROM reports ORDER BY id DESC LIMIT 100');
  const tracks = db.all('SELECT id, title FROM music_tracks ORDER BY id LIMIT 100');

  // Сроки статусов: бессрочно, 7, 30, 90, 180 и 365 дней — каждая операция пишет свой expires_at.
  const ROLE_TERMS = [0, 7, 30, 90, 180, 365];
  const BADGE_TERMS = [0, 30, 90, 365];
  const POINT_DELTAS = [10, 50, 100, 250, 500, 1000, -10, -50, -100, -250];
  const ADS_FREQS = [0, 1, 2, 3, 5, 10];
  const PRIVACY_OPS = [
    ['profilePublic', 'true', 'Открыть профиль'],
    ['profilePublic', 'false', 'Закрыть профиль'],
    ['showFollowers', 'true', 'Показывать подписчиков'],
    ['showFollowers', 'false', 'Скрыть подписчиков'],
    ['showSaved', 'true', 'Показывать сохранённое'],
    ['showSaved', 'false', 'Скрыть сохранённое'],
    ['allowMessages', 'everyone', 'Разрешить сообщения всем'],
    ['allowMessages', 'followers', 'Сообщения только от подписок'],
    ['allowMessages', 'nobody', 'Запретить сообщения'],
  ];
  const achievements = db.all('SELECT slug, name FROM achievements ORDER BY id');

  // Текущие связи читаем пакетно, чтобы каталог не делал запрос на каждую пару.
  const mapSets = (rows, key, value) => {
    const out = new Map();
    for (const row of rows) {
      if (!out.has(row[key])) out.set(row[key], new Set());
      out.get(row[key]).add(row[value]);
    }
    return out;
  };
  const heldRoles = mapSets(db.all('SELECT user_id, role_slug FROM user_roles'), 'user_id', 'role_slug');
  const heldBadges = mapSets(db.all('SELECT user_id, type FROM user_badges'), 'user_id', 'type');
  const heldPerms = mapSets(db.all('SELECT user_id, permission FROM user_permissions'), 'user_id', 'permission');
  const heldAch = mapSets(
    db.all('SELECT ua.user_id AS user_id, a.slug AS slug FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id'),
    'user_id', 'slug',
  );

  for (const user of users) {
    const rolesOf = heldRoles.get(user.id) || new Set();
    const badgesOf = heldBadges.get(user.id) || new Set();
    const permsOf = heldPerms.get(user.id) || new Set();
    const achOf = heldAch.get(user.id) || new Set();

    for (const role of roles) {
      for (const days of ROLE_TERMS) {
        ops.push({
          id: `u${user.id}:grant_role:${role.slug}:${days}`,
          category: 'roles',
          title: `Выдать роль ${role.name} — @${user.username} (${days ? `${days} дн.` : 'бессрочно'})`,
          danger: role.slug === 'owner',
          target: { type: 'user', id: user.id },
        });
      }
      if (rolesOf.has(role.slug)) {
        ops.push({
          id: `u${user.id}:revoke_role:${role.slug}`,
          category: 'roles',
          title: `Снять роль ${role.name} — @${user.username}`,
          danger: role.slug === 'owner',
          target: { type: 'user', id: user.id },
        });
      }
    }

    for (const badge of BADGE_KEYS) {
      for (const days of BADGE_TERMS) {
        ops.push({
          id: `u${user.id}:grant_badge:${badge}:${days}`,
          category: 'badges',
          title: `Выдать значок ${badge} — @${user.username} (${days ? `${days} дн.` : 'бессрочно'})`,
          danger: false, target: { type: 'user', id: user.id },
        });
      }
      if (badgesOf.has(badge)) {
        ops.push({
          id: `u${user.id}:revoke_badge:${badge}`,
          category: 'badges',
          title: `Снять значок ${badge} — @${user.username}`,
          danger: false, target: { type: 'user', id: user.id },
        });
      }
    }

    for (const permission of PERMISSION_KEYS) {
      const has = permsOf.has(permission);
      ops.push({
        id: `u${user.id}:${has ? 'revoke_perm' : 'grant_perm'}:${permission}`,
        category: 'permissions',
        title: `${has ? 'Отозвать' : 'Выдать'} право ${permission} — @${user.username}`,
        danger: permission === 'panel.access', target: { type: 'user', id: user.id },
      });
    }

    for (const ach of achievements) {
      const has = achOf.has(ach.slug);
      ops.push({
        id: `u${user.id}:${has ? 'revoke_ach' : 'grant_ach'}:${ach.slug}`,
        category: 'achievements',
        title: `${has ? 'Забрать' : 'Выдать'} достижение «${ach.name}» — @${user.username}`,
        danger: false, target: { type: 'user', id: user.id },
      });
    }

    for (const delta of POINT_DELTAS) {
      ops.push({
        id: `u${user.id}:points:${delta}`,
        category: 'rewards',
        title: `${delta > 0 ? 'Начислить' : 'Списать'} ${Math.abs(delta)} очков — @${user.username}`,
        danger: delta < 0, target: { type: 'user', id: user.id },
      });
    }

    for (const [key, value, label] of PRIVACY_OPS) {
      ops.push({
        id: `u${user.id}:privacy:${key}:${value}`,
        category: 'privacy',
        title: `${label} — @${user.username}`,
        danger: false, target: { type: 'user', id: user.id },
      });
    }

    for (const freq of ADS_FREQS) {
      ops.push({
        id: `u${user.id}:ads_freq:${freq}`,
        category: 'ads',
        title: `Частота рекламы ${freq}/час — @${user.username}`,
        danger: false, target: { type: 'user', id: user.id },
      });
    }

    for (const [action, label] of [['ban', 'Заблокировать'], ['unban', 'Разблокировать'], ['verify', 'Подтвердить почту'], ['unverify', 'Снять подтверждение'], ['logout_all', 'Завершить все сессии'], ['reset_ads', 'Сбросить частоту рекламы'], ['reset_privacy', 'Сбросить настройки приватности']]) {
      ops.push({ id: `u${user.id}:${action}`, category: 'accounts', title: `${label} — @${user.username}`, danger: action === 'ban', target: { type: 'user', id: user.id } });
    }
  }

  const ROLE_COLORS = ['#a855f7', '#2563eb', '#06b6d4', '#22c55e', '#eab308', '#ef4444', '#ec4899', '#94a3b8'];
  const ROLE_ICONS = ['⭐', '🔥', '👑', '💎', '🛡️', '🎬', '📰', '🤝'];
  const ROLE_PRIORITIES = [1, 10, 50, 100, 500];

  for (const role of roles) {
    const rolePerms = perms.safeJson(role.permissions, []);
    for (const permission of PERMISSION_KEYS) {
      const has = rolePerms.includes(permission) || rolePerms.includes('*');
      ops.push({
        id: `r${role.slug}:${has ? 'revoke_perm' : 'grant_perm'}:${permission}`,
        category: 'role_matrix',
        title: `${has ? 'Убрать' : 'Добавить'} право ${permission} у роли ${role.name}`,
        danger: role.slug === 'owner', target: { type: 'role', id: role.slug },
      });
    }
    for (const badge of BADGE_KEYS) {
      ops.push({
        id: `r${role.slug}:set_badge:${badge}`,
        category: 'role_matrix',
        title: `Значок роли ${role.name} → ${badge}`,
        danger: role.slug === 'owner', target: { type: 'role', id: role.slug },
      });
    }
    for (const color of ROLE_COLORS) {
      ops.push({
        id: `r${role.slug}:set_color:${color}`,
        category: 'role_matrix',
        title: `Цвет роли ${role.name} → ${color}`,
        danger: false, target: { type: 'role', id: role.slug },
      });
    }
    for (const icon of ROLE_ICONS) {
      ops.push({
        id: `r${role.slug}:set_icon:${icon}`,
        category: 'role_matrix',
        title: `Значок-иконка роли ${role.name} → ${icon}`,
        danger: false, target: { type: 'role', id: role.slug },
      });
    }
    for (const priority of ROLE_PRIORITIES) {
      ops.push({
        id: `r${role.slug}:set_priority:${priority}`,
        category: 'role_matrix',
        title: `Приоритет роли ${role.name} → ${priority}`,
        danger: role.slug === 'owner', target: { type: 'role', id: role.slug },
      });
    }
    if (Number(role.is_system) === 0) {
      ops.push({ id: `r${role.slug}:delete`, category: 'roles', title: `Удалить пользовательскую роль ${role.name}`, danger: true, target: { type: 'role', id: role.slug } });
    }
  }

  for (const video of videos) {
    ops.push({ id: `v${video.id}:delete`, category: video.kind === 'short' ? 'shorts' : 'videos', title: `Скрыть видео «${video.title || video.id}»`, danger: true, target: { type: 'video', id: video.id } });
    ops.push({ id: `v${video.id}:restore`, category: video.kind === 'short' ? 'shorts' : 'videos', title: `Восстановить видео «${video.title || video.id}»`, danger: false, target: { type: 'video', id: video.id } });
  }
  for (const post of posts) {
    ops.push({ id: `p${post.id}:delete`, category: 'posts', title: `Скрыть публикацию «${post.title || post.id}»`, danger: true, target: { type: 'post', id: post.id } });
    ops.push({ id: `p${post.id}:restore`, category: 'posts', title: `Восстановить публикацию «${post.title || post.id}»`, danger: false, target: { type: 'post', id: post.id } });
  }
  for (const comment of comments) {
    ops.push({ id: `c${comment.id}:delete`, category: 'comments', title: `Скрыть комментарий #${comment.id}`, danger: true, target: { type: 'comment', id: comment.id } });
    ops.push({ id: `c${comment.id}:restore`, category: 'comments', title: `Восстановить комментарий #${comment.id}`, danger: false, target: { type: 'comment', id: comment.id } });
  }
  for (const channel of channels) {
    ops.push({ id: `ch${channel.id}:delete`, category: 'channels', title: `Скрыть канал «${channel.name}»`, danger: true, target: { type: 'channel', id: channel.id } });
  }
  for (const ad of ads) {
    ops.push({ id: `ad${ad.id}:approve`, category: 'ads', title: `Одобрить рекламу «${ad.title}»`, danger: false, target: { type: 'ad', id: ad.id } });
    ops.push({ id: `ad${ad.id}:pause`, category: 'ads', title: `Приостановить рекламу «${ad.title}»`, danger: false, target: { type: 'ad', id: ad.id } });
  }
  for (const report of reports) {
    ops.push({ id: `rep${report.id}:resolve`, category: 'reports', title: `Решить жалобу #${report.id}`, danger: false, target: { type: 'report', id: report.id } });
    ops.push({ id: `rep${report.id}:reject`, category: 'reports', title: `Отклонить жалобу #${report.id}`, danger: false, target: { type: 'report', id: report.id } });
  }
  for (const track of tracks) {
    ops.push({ id: `track${track.id}:delete`, category: 'music', title: `Удалить трек «${track.title}»`, danger: true, target: { type: 'track', id: track.id } });
  }
  for (const key of SETTINGS_WHITELIST) {
    ops.push({ id: `sys:set:${key}`, category: 'system', title: `Изменить системный параметр ${key}`, danger: true, target: { type: 'setting', id: key } });
  }
  ops.push({ id: 'sys:backup', category: 'backups', title: 'Создать резервную копию базы', danger: false, target: { type: 'backup', id: null } });
  return ops;
}

router.get('/catalog', (req, res) => {
  const all = buildCatalog();
  const q = String(req.query.q || '').trim().toLowerCase();
  const category = String(req.query.category || '').trim();
  let items = all;
  if (category) items = items.filter((op) => op.category === category);
  if (q) items = items.filter((op) => op.title.toLowerCase().includes(q) || op.id.toLowerCase().includes(q));
  const { limit, page, offset } = pageParams(req, 50);
  const categories = {};
  for (const op of all) categories[op.category] = (categories[op.category] || 0) + 1;
  return res.json({ items: items.slice(offset, offset + limit), total: items.length, all_total: all.length, categories, page, limit });
});

router.post('/operations/:opId/execute', (req, res) => {
  const opId = String(req.params.opId || '');
  const op = buildCatalog().find((entry) => entry.id === opId);
  if (!op) return res.status(404).json({ error: 'Операция недоступна для текущих данных.' });
  const parts = opId.split(':');
  const head = parts[0];
  const action = parts[1];
  const extra = parts[2];
  const extra2 = parts[3];
  const id = Number(head.replace(/^[a-z]+/, ''));
  const kind = head.replace(/[0-9]/g, '');

  try {
    if (kind === 'u') {
      const user = db.get('SELECT * FROM users WHERE id = ?', [id]);
      if (!user) return res.status(404).json({ error: 'Пользователь не найден.' });
      if (action === 'grant_role' || action === 'revoke_role') {
        const role = perms.roleRow(extra);
        if (!role) return res.status(400).json({ error: 'Роль не найдена.' });
        if (action === 'grant_role') {
          const days = Number(extra2) || 0;
          const expiresAt = days > 0 ? Date.now() + days * 24 * 60 * 60 * 1000 : null;
          db.run('INSERT OR REPLACE INTO user_roles (user_id, role_slug, granted_by, granted_at, expires_at) VALUES (?, ?, ?, ?, ?)',
            [user.id, extra, req.user.id, Date.now(), expiresAt]);
          if (extra === 'owner') {
            db.run('UPDATE users SET is_owner = 1 WHERE id = ?', [user.id]);
            grantBadgeRow(user.id, 'owner', req.user.id, null);
          }
        } else {
          if (extra === 'owner' && num("SELECT COUNT(*) FROM user_roles WHERE role_slug = 'owner'") <= 1) {
            return res.status(400).json({ error: 'Нельзя снять роль с последнего OWNER.' });
          }
          db.run('DELETE FROM user_roles WHERE user_id = ? AND role_slug = ?', [user.id, extra]);
          if (extra === 'owner') {
            db.run('UPDATE users SET is_owner = 0 WHERE id = ?', [user.id]);
            db.run("DELETE FROM user_badges WHERE user_id = ? AND type = 'owner'", [user.id]);
          }
        }
      } else if (action === 'grant_badge' || action === 'revoke_badge') {
        if (!BADGE_KEYS.includes(extra)) return res.status(400).json({ error: 'Значок неизвестен.' });
        if (action === 'grant_badge') {
          const days = Number(extra2) || 0;
          grantBadgeRow(user.id, extra, req.user.id, days > 0 ? Date.now() + days * 24 * 60 * 60 * 1000 : null);
        }
        else db.run('DELETE FROM user_badges WHERE user_id = ? AND type = ?', [user.id, extra]);
      } else if (action === 'grant_perm' || action === 'revoke_perm') {
        if (!PERMISSION_KEYS.includes(extra)) return res.status(400).json({ error: 'Право неизвестно.' });
        if (action === 'grant_perm') {
          db.run('INSERT OR IGNORE INTO user_permissions (user_id, permission, granted_by, granted_at) VALUES (?, ?, ?, ?)',
            [user.id, extra, req.user.id, Date.now()]);
        } else {
          db.run('DELETE FROM user_permissions WHERE user_id = ? AND permission = ?', [user.id, extra]);
        }
      } else if (action === 'ban') {
        if (perms.isOwner(user.id)) return res.status(400).json({ error: 'Владельца нельзя заблокировать.' });
        db.run("UPDATE users SET status = 'banned' WHERE id = ?", [user.id]);
        db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
      } else if (action === 'unban') {
        db.run("UPDATE users SET status = 'active' WHERE id = ?", [user.id]);
      } else if (action === 'verify') {
        db.run('UPDATE users SET email_verified = 1 WHERE id = ?', [user.id]);
      } else if (action === 'unverify') {
        db.run('UPDATE users SET email_verified = 0 WHERE id = ?', [user.id]);
      } else if (action === 'logout_all') {
        db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
      } else if (action === 'reset_ads') {
        db.run('UPDATE users SET ads_per_hour = ? WHERE id = ?', [db.setting('ads_default_frequency', 2), user.id]);
      } else if (action === 'ads_freq') {
        const freq = Number(extra);
        if (!Number.isFinite(freq) || freq < 0 || freq > 50) return res.status(400).json({ error: 'Некорректная частота рекламы.' });
        db.run('UPDATE users SET ads_per_hour = ? WHERE id = ?', [freq, user.id]);
      } else if (action === 'grant_ach' || action === 'revoke_ach') {
        const ach = db.get('SELECT id FROM achievements WHERE slug = ?', [extra]);
        if (!ach) return res.status(400).json({ error: 'Достижение не найдено.' });
        if (action === 'grant_ach') {
          db.run('INSERT OR IGNORE INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)',
            [user.id, ach.id, Date.now()]);
        } else {
          db.run('DELETE FROM user_achievements WHERE user_id = ? AND achievement_id = ?', [user.id, ach.id]);
        }
      } else if (action === 'points') {
        const delta = Number(extra);
        if (!Number.isFinite(delta) || delta === 0) return res.status(400).json({ error: 'Некорректная сумма очков.' });
        game.award(user.id, delta, 'owner_adjust');
      } else if (action === 'privacy') {
        const privacy = perms.safeJson(user.privacy, {});
        privacy[extra] = extra2 === 'true' ? true : extra2 === 'false' ? false : extra2;
        db.run('UPDATE users SET privacy = ? WHERE id = ?', [JSON.stringify(privacy), user.id]);
      } else if (action === 'reset_privacy') {
        db.run("UPDATE users SET privacy = '{}' WHERE id = ?", [user.id]);
      } else {
        return res.status(400).json({ error: 'Неизвестная операция.' });
      }
    } else if (kind === 'r') {
      const role = perms.roleRow(head.slice(1));
      if (!role) return res.status(404).json({ error: 'Роль не найдена.' });
      if (action === 'delete') {
        if (Number(role.is_system) === 1) return res.status(400).json({ error: 'Системную роль удалить нельзя.' });
        db.run('DELETE FROM user_roles WHERE role_slug = ?', [role.slug]);
        db.run('DELETE FROM roles WHERE slug = ?', [role.slug]);
      } else if (action === 'grant_perm' || action === 'revoke_perm') {
        if (!PERMISSION_KEYS.includes(extra)) return res.status(400).json({ error: 'Право неизвестно.' });
        const list = perms.safeJson(role.permissions, []);
        const next = action === 'grant_perm' ? Array.from(new Set([...list, extra])) : list.filter((p) => p !== extra);
        db.run('UPDATE roles SET permissions = ? WHERE slug = ?', [JSON.stringify(next), role.slug]);
      } else if (action === 'set_badge') {
        if (!BADGE_KEYS.includes(extra)) return res.status(400).json({ error: 'Значок неизвестен.' });
        db.run('UPDATE roles SET badge = ? WHERE slug = ?', [extra, role.slug]);
      } else if (action === 'set_color') {
        if (!/^#[0-9a-fA-F]{6}$/.test(String(extra))) return res.status(400).json({ error: 'Некорректный цвет.' });
        db.run('UPDATE roles SET color = ? WHERE slug = ?', [extra, role.slug]);
      } else if (action === 'set_icon') {
        db.run('UPDATE roles SET icon = ? WHERE slug = ?', [extra, role.slug]);
      } else if (action === 'set_priority') {
        const priority = Number(extra);
        if (!Number.isFinite(priority)) return res.status(400).json({ error: 'Некорректный приоритет.' });
        db.run('UPDATE roles SET priority = ? WHERE slug = ?', [priority, role.slug]);
      } else {
        return res.status(400).json({ error: 'Неизвестная операция.' });
      }
    } else if (kind === 'v' || kind === 'p') {
      const table = kind === 'v' ? 'videos' : 'posts';
      db.run(`UPDATE ${table} SET status = ? WHERE id = ?`, [action === 'delete' ? 'removed' : 'published', id]);
    } else if (kind === 'c') {
      db.run('UPDATE comments SET status = ? WHERE id = ?', [action === 'delete' ? 'removed' : 'published', id]);
    } else if (kind === 'ch') {
      db.run('UPDATE channels SET description = description WHERE id = ?', [id]);
      db.run('DELETE FROM channels WHERE id = ?', [id]);
      db.run('DELETE FROM channel_members WHERE channel_id = ?', [id]);
    } else if (kind === 'ad') {
      const status = action === 'approve' ? 'active' : 'paused';
      db.run('UPDATE ads SET status = ? WHERE id = ?', [status, id]);
    } else if (kind === 'rep') {
      db.run('UPDATE reports SET status = ?, resolved_by = ? WHERE id = ?',
        [action === 'resolve' ? 'resolved' : 'rejected', req.user.id, id]);
    } else if (kind === 'track') {
      db.run('DELETE FROM music_tracks WHERE id = ?', [id]);
    } else if (kind === 'sys') {
      if (action === 'backup') {
        fs.mkdirSync(BACKUP_DIR, { recursive: true });
        db.saveNow();
        fs.copyFileSync(db.DB_PATH, path.join(BACKUP_DIR, `vexo-${Date.now()}.sqlite`));
      } else {
        return res.status(400).json({ error: 'Используйте форму системных настроек.' });
      }
    } else {
      return res.status(400).json({ error: 'Неизвестная операция.' });
    }
  } catch (err) {
    return res.status(500).json({ error: 'Операция не выполнена.', detail: err.message });
  }

  perms.logAudit(req.user.id, 'owner.operation.execute', op.target.type, String(op.target.id ?? ''), { op: opId }, req.ip);
  return res.json({ ok: true, op: opId, catalog_size: buildCatalog().length });
});

module.exports = { router, SECTIONS, buildCatalog };
