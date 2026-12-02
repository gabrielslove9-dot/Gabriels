'use strict';

/** Роли, значки, разрешения. Все проверки прав выполняются только на сервере. */

const db = require('../db');

const BADGE_TYPES = {
  none: { label: 'Без значка', color: null },
  blue: { label: 'Синяя галочка — подтверждённый аккаунт', color: '#3b82f6' },
  purple: { label: 'Фиолетовая галочка — популярный блогер', color: '#a855f7' },
  gold: { label: 'Золотая галочка — особый статус', color: '#fbbf24' },
  owner: { label: 'OWNER', color: '#fbbf24' },
  developer: { label: 'DEVELOPER', color: '#22d3ee' },
  partner: { label: 'PARTNER', color: '#f59e0b' },
  vip: { label: 'VIP', color: '#f472b6' },
  premium: { label: 'PREMIUM', color: '#eab308' },
};

const PERMISSIONS = [
  { key: '*', label: 'Полный доступ (только OWNER)' },
  { key: 'settings.access', label: 'Доступ к экрану «Настройки»' },
  { key: 'panel.access', label: 'Доступ к OWNER PANEL' },
  { key: 'users.view', label: 'Просмотр пользователей' },
  { key: 'users.manage', label: 'Управление пользователями' },
  { key: 'roles.manage', label: 'Управление ролями' },
  { key: 'badges.manage', label: 'Управление галочками и значками' },
  { key: 'content.moderate', label: 'Модерация контента' },
  { key: 'content.delete', label: 'Удаление контента' },
  { key: 'reports.view', label: 'Просмотр жалоб' },
  { key: 'reports.manage', label: 'Решение по жалобам' },
  { key: 'channels.manage', label: 'Управление каналами' },
  { key: 'news.manage', label: 'Управление новостями' },
  { key: 'news.create', label: 'Публикация новостей' },
  { key: 'ads.manage', label: 'Управление рекламой' },
  { key: 'music.manage', label: 'Музыкальная библиотека' },
  { key: 'system.manage', label: 'Настройки системы' },
  { key: 'system.view', label: 'Просмотр системы' },
  { key: 'logs.view', label: 'Журнал действий' },
  { key: 'support.manage', label: 'Поддержка' },
  { key: 'backup.manage', label: 'Резервные копии' },
  { key: 'security.manage', label: 'Безопасность' },
];

function now() {
  return Date.now();
}

function roleRow(slug) {
  return db.get('SELECT * FROM roles WHERE slug = ?', [slug]);
}

function roleList() {
  return db.all('SELECT * FROM roles ORDER BY priority DESC, name ASC').map((role) => ({
    ...role,
    permissions: safeJson(role.permissions, []),
    is_system: !!role.is_system,
  }));
}

function safeJson(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function activeRoles(userId) {
  if (!userId) return [];
  const rows = db.all(
    `SELECT ur.role_slug, ur.expires_at, r.name, r.color, r.badge, r.icon, r.priority, r.permissions
       FROM user_roles ur JOIN roles r ON r.slug = ur.role_slug
      WHERE ur.user_id = ? AND (ur.expires_at IS NULL OR ur.expires_at > ?)`,
    [userId, now()],
  );
  return rows
    .filter((row) => row.role_slug !== 'user')
    .map((row) => ({
      slug: row.role_slug,
      name: row.name,
      color: row.color,
      badge: row.badge,
      icon: row.icon,
      priority: row.priority,
      permissions: safeJson(row.permissions, []),
      expires_at: row.expires_at,
    }))
    .sort((a, b) => b.priority - a.priority);
}

function isOwner(userId) {
  const row = db.get('SELECT role_slug FROM user_roles WHERE user_id = ? AND role_slug = ?', [userId, 'owner']);
  return !!row;
}

function permissionsFor(userId) {
  const set = new Set();
  if (!userId) return set;
  const user = db.get('SELECT is_owner FROM users WHERE id = ?', [userId]);
  if (user && Number(user.is_owner) === 1) set.add('*');
  for (const role of activeRoles(userId)) {
    for (const perm of role.permissions) set.add(perm);
  }
  const extras = db.all('SELECT permission FROM user_permissions WHERE user_id = ?', [userId]);
  for (const row of extras) set.add(row.permission);
  return set;
}

function hasPermission(userId, permission) {
  if (!userId) return false;
  const perms = permissionsFor(userId);
  return perms.has('*') || perms.has(permission);
}

function badgesFor(userId) {
  if (!userId) return [];
  const rows = db.all(
    `SELECT type, label, color, expires_at FROM user_badges
      WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY granted_at DESC`,
    [userId, now()],
  );
  const roleBadges = activeRoles(userId)
    .filter((role) => role.badge && role.badge !== 'none')
    .map((role) => ({ type: role.badge, label: BADGE_TYPES[role.badge]?.label || role.name, color: role.color }));
  const seen = new Set();
  const merged = [];
  for (const badge of [...roleBadges, ...rows]) {
    const key = `${badge.type}:${badge.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(badge);
  }
  return merged;
}

function badgeOfType(userId, type) {
  return badgesFor(userId).find((badge) => badge.type === type) || null;
}

/** Публичное представление пользователя с реальными ролями и значками. */
function publicUser(user, extra = {}) {
  if (!user) return null;
  const roles = activeRoles(user.id);
  return {
    id: user.id,
    username: user.username,
    bio: user.bio || '',
    avatar_url: user.avatar_url || null,
    cover_url: user.cover_url || null,
    created_at: user.created_at,
    points: user.points || 0,
    level: levelFor(user.points || 0),
    is_owner: !!Number(user.is_owner),
    status: user.status,
    roles,
    badges: badgesFor(user.id),
    ...extra,
  };
}

function levelFor(points) {
  const value = Math.max(0, Number(points) || 0);
  return Math.max(1, Math.floor(Math.sqrt(value / 100)) + 1);
}

function logAudit(actorId, action, targetType = null, targetId = null, meta = {}, ip = '') {
  db.run(
    'INSERT INTO audit_log (actor_id, action, target_type, target_id, meta, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [actorId || null, action, targetType, targetId, JSON.stringify(meta || {}), ip, now()],
  );
}

/** Middleware: требует вход. */
function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход в аккаунт.' });
  if (Number(req.sessionTwofa) === 0 && req.user.totp_enabled) {
    return res.status(403).json({ error: 'Требуется подтверждение второго фактора.', twoFactorRequired: true });
  }
  return next();
}

/** Middleware: требует конкретное разрешение (проверка на сервере). */
function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Требуется вход в аккаунт.' });
    if (!hasPermission(req.user.id, permission)) {
      logAudit(req.user.id, 'permission.denied', 'permission', null, { permission, path: req.path }, req.ip);
      return res.status(403).json({ error: 'Недостаточно прав для этого действия.' });
    }
    return next();
  };
}

/** Middleware: только OWNER (роль owner). */
function requireOwner(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход в аккаунт.' });
  if (!isOwner(req.user.id)) {
    logAudit(req.user.id, 'owner.denied', 'owner_panel', null, { path: req.path }, req.ip);
    return res.status(403).json({ error: 'Доступ только для владельца VEXO SOCIAL.' });
  }
  return next();
}

module.exports = {
  BADGE_TYPES, PERMISSIONS, roleRow, roleList, activeRoles, isOwner,
  permissionsFor, hasPermission, badgesFor, badgeOfType, publicUser, levelFor,
  logAudit, requireAuth, requirePermission, requireOwner, safeJson,
};
