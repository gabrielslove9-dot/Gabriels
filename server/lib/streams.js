'use strict';

/**
 * VEXO STREAMS — общая серверная логика.
 * Одноразовые разрешения (1 одобрение = 1 эфир), атомарное использование,
 * счёт зрителей, SSE-шина для чата и WebRTC-сигналинга, модераторы чата.
 */

const crypto = require('crypto');
const db = require('../db');
const perms = require('./perms');
const { notify } = require('./gamification');

const now = () => Date.now();
const LIVE_WINDOW = 45000; // зритель активен, если подавал признаки жизни 45 секунд назад

const APP_STATUSES = [
  'draft', 'submitted', 'in_review', 'needs_changes',
  'approved', 'rejected', 'used', 'revoked', 'expired',
];

const APP_STATUS_LABELS = {
  draft: 'Черновик',
  submitted: 'Отправлена',
  in_review: 'На рассмотрении',
  needs_changes: 'Требуются исправления',
  approved: 'Одобрена',
  rejected: 'Отклонена',
  used: 'Использована',
  revoked: 'Отозвана',
  expired: 'Истекла',
};

const PERMISSION_LABELS = {
  pending: 'Ожидает использования',
  used: 'Использована',
  revoked: 'Отозвана',
  expired: 'Истекла',
};

function categories() {
  const list = db.setting('stream_categories', []);
  return Array.isArray(list) && list.length ? list : [{ key: 'other', label: 'Другое' }];
}

function categoryLabel(key) {
  const found = categories().find((c) => c.key === key);
  return found ? found.label : 'Другое';
}

function streamsEnabled() {
  return db.setting('streams_enabled', true) !== false;
}

function makePermissionId() {
  return `PRM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/** Приводит статус разрешения в соответствие со сроком действия. */
function normalizePermission(perm) {
  if (!perm) return null;
  if (perm.status === 'pending' && perm.expires_at && Number(perm.expires_at) < now()) {
    db.run("UPDATE stream_permissions SET status = 'expired' WHERE id = ? AND status = 'pending'", [perm.id]);
    return { ...perm, status: 'expired' };
  }
  return perm;
}

function permissionFor(id) {
  return normalizePermission(db.get('SELECT * FROM stream_permissions WHERE id = ?', [id]));
}

function activeStreamOf(userId) {
  return db.get("SELECT * FROM streams WHERE user_id = ? AND status IN ('live','paused') ORDER BY id DESC LIMIT 1", [userId]);
}

function liveStreams() {
  return db.all("SELECT * FROM streams WHERE status IN ('live','paused') ORDER BY started_at DESC");
}

function viewerCount(streamId) {
  const row = db.get(
    'SELECT COUNT(DISTINCT session_key) AS c FROM stream_viewers WHERE stream_id = ? AND left_at IS NULL AND last_seen > ?',
    [streamId, now() - LIVE_WINDOW],
  );
  return row ? Number(row.c) : 0;
}

function trackPeak(stream) {
  const count = viewerCount(stream.id);
  if (count > Number(stream.peak_viewers || 0)) {
    db.run('UPDATE streams SET peak_viewers = ? WHERE id = ?', [count, stream.id]);
  }
  return count;
}

function isStreamModerator(userId, streamId) {
  if (!userId) return false;
  const row = db.get('SELECT id FROM stream_moderators WHERE stream_id = ? AND user_id = ?', [streamId, userId]);
  return Boolean(row);
}

function canModerateChat(user, stream) {
  if (!user) return false;
  if (perms.isOwner(user.id)) return true;
  if (Number(stream.user_id) === Number(user.id)) return true;
  if (isStreamModerator(user.id, stream.id)) return true;
  return perms.hasPermission(user.id, 'content.moderate');
}

/* ------------------------------- SSE-шина -------------------------------- */

const clients = new Map(); // streamId -> Set<{ res, userId }>

function subscribe(streamId, userId, res) {
  const key = Number(streamId);
  if (!clients.has(key)) clients.set(key, new Set());
  const entry = { res, userId };
  clients.get(key).add(entry);
  return () => {
    const set = clients.get(key);
    if (!set) return;
    set.delete(entry);
    if (!set.size) clients.delete(key);
  };
}

function send(res, event, data) {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch { /* соединение закрыто */ }
}

function broadcast(streamId, event, data, exceptUserId = null) {
  const set = clients.get(Number(streamId));
  if (!set) return;
  for (const entry of set) {
    if (exceptUserId && Number(entry.userId) === Number(exceptUserId)) continue;
    send(entry.res, event, data);
  }
}

function sendTo(streamId, userId, event, data) {
  const set = clients.get(Number(streamId));
  if (!set) return;
  for (const entry of set) {
    if (Number(entry.userId) === Number(userId)) send(entry.res, event, data);
  }
}

function broadcastAll(event, data) {
  for (const streamId of clients.keys()) broadcast(streamId, event, data);
}

function viewerList(streamId) {
  return db.all(
    `SELECT v.user_id, u.username, u.avatar_url, MAX(v.last_seen) AS last_seen
     FROM stream_viewers v LEFT JOIN users u ON u.id = v.user_id
     WHERE v.stream_id = ? AND v.left_at IS NULL AND v.last_seen > ?
     GROUP BY v.user_id, u.username, u.avatar_url`,
    [streamId, now() - LIVE_WINDOW],
  );
}

/* --------------------------- публичные формы ----------------------------- */

function streamPayload(stream) {
  const author = db.get('SELECT * FROM users WHERE id = ?', [stream.user_id]);
  const app = stream.application_id
    ? db.get('SELECT * FROM stream_applications WHERE id = ?', [stream.application_id])
    : null;
  return {
    id: stream.id,
    title: stream.title,
    description: stream.description,
    category: stream.category,
    category_label: categoryLabel(stream.category),
    cover_url: stream.cover_url,
    status: stream.status,
    started_at: stream.started_at,
    ended_at: stream.ended_at,
    peak_viewers: stream.peak_viewers,
    total_views: stream.total_views,
    chat_messages: stream.chat_messages,
    chat_restricted: Boolean(stream.chat_restricted),
    camera_enabled: stream.camera_enabled === 0 || stream.camera_enabled === false ? false : true,
    microphone_enabled: stream.mic_enabled === 0 || stream.mic_enabled === false ? false : true,
    end_reason: stream.end_reason,
    viewers: stream.status === 'ended' ? Number(stream.peak_viewers || 0) : viewerCount(stream.id),
    author: author ? perms.publicUser(author) : null,
    age_rating: app ? app.age_rating : '12+',
    language: app ? app.language : 'ru',
    tags: app ? perms.safeJson(app.tags, []) : [],
    permission_id: stream.permission_id,
  };
}

function applicationPayload(app, { withUser = true } = {}) {
  const user = withUser ? db.get('SELECT * FROM users WHERE id = ?', [app.user_id]) : null;
  const permission = db.get(
    'SELECT * FROM stream_permissions WHERE application_id = ? ORDER BY approved_at DESC LIMIT 1',
    [app.id],
  );
  const stream = db.get('SELECT * FROM streams WHERE application_id = ? ORDER BY id DESC LIMIT 1', [app.id]);
  return {
    ...app,
    tags: perms.safeJson(app.tags, []),
    settings: perms.safeJson(app.settings, {}),
    status_label: APP_STATUS_LABELS[app.status] || app.status,
    category_label: categoryLabel(app.category),
    user: user ? perms.publicUser(user) : null,
    permission: permission ? normalizePermission(permission) : null,
    stream: stream ? { id: stream.id, status: stream.status, started_at: stream.started_at } : null,
  };
}

function notifyAdmins({ type, title, body = '', targetType = null, targetId = null }) {
  const id = db.insert(
    'INSERT INTO admin_notifications (type, title, body, target_type, target_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
    [type, title, body, targetType, targetId, now()],
  );
  broadcastAll('admin', { id, type, title, body, target_type: targetType, target_id: targetId, created_at: now() });
  return id;
}

function logModeration(actorId, targetType, targetId, action, reason = '', expiresAt = null) {
  return db.insert(
    'INSERT INTO moderation_actions (actor_id, target_type, target_id, action, reason, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [actorId, targetType, targetId, action, reason, expiresAt, now()],
  );
}

/** Проверка возможности запуска: пользователь, разрешение, срок, активный эфир. */
function checkStart(userId, permissionId) {
  if (!streamsEnabled()) return { ok: false, error: 'Трансляции временно отключены администрацией.' };
  const permission = permissionFor(permissionId);
  if (!permission) return { ok: false, error: 'Разрешение не найдено.' };
  if (Number(permission.user_id) !== Number(userId)) return { ok: false, error: 'Это разрешение выдано другому аккаунту.' };
  if (permission.status === 'used') return { ok: false, error: 'Разрешение уже использовано. Подайте новую заявку.' };
  if (permission.status === 'revoked') return { ok: false, error: 'Разрешение отозвано владельцем.' };
  if (permission.status === 'expired') return { ok: false, error: 'Срок действия разрешения истёк.' };
  const app = db.get('SELECT * FROM stream_applications WHERE id = ?', [permission.application_id]);
  if (!app) return { ok: false, error: 'Заявка не найдена.' };
  if (app.status !== 'approved') return { ok: false, error: 'Заявка не в статусе «Одобрена».' };
  const active = activeStreamOf(userId);
  if (active) return { ok: false, error: 'У вас уже идёт трансляция. Завершите текущий эфир.' };
  return { ok: true, permission, application: app };
}

/**
 * Атомарно занимает разрешение. Возвращает true только тому запросу,
 * который действительно перевёл статус из pending в used.
 */
function consumePermission(permissionId, streamId) {
  return db.transaction(() => {
    const changed = db.run(
      "UPDATE stream_permissions SET status = 'used', used_at = ?, stream_id = ? WHERE id = ? AND status = 'pending'",
      [now(), streamId, permissionId],
    );
    return Number(changed) === 1;
  });
}

function notifyFollowersOfLive(userId, stream) {
  const followers = db.all('SELECT follower_id FROM follows WHERE following_id = ?', [userId]);
  for (const row of followers) {
    notify(row.follower_id, {
      type: 'stream_live',
      actorId: userId,
      targetType: 'stream',
      targetId: stream.id,
      text: `Началась трансляция «${stream.title}»`,
    });
  }
  return followers.length;
}

module.exports = {
  now,
  LIVE_WINDOW,
  APP_STATUSES,
  APP_STATUS_LABELS,
  PERMISSION_LABELS,
  categories,
  categoryLabel,
  streamsEnabled,
  makePermissionId,
  normalizePermission,
  permissionFor,
  activeStreamOf,
  liveStreams,
  viewerCount,
  trackPeak,
  isStreamModerator,
  canModerateChat,
  subscribe,
  send,
  broadcast,
  sendTo,
  broadcastAll,
  viewerList,
  streamPayload,
  applicationPayload,
  notifyAdmins,
  logModeration,
  checkStart,
  consumePermission,
  notifyFollowersOfLive,
};
