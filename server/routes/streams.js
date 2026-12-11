'use strict';

/**
 * VEXO STREAMS — заявки, одноразовые разрешения, эфиры, зрители, чат, WebRTC-сигналинг.
 * Запуск эфира возможен только с одобренным разрешением и атомарно занимает его.
 */

const express = require('express');
const db = require('../db');
const perms = require('../lib/perms');
const S = require('../lib/streams');
const { notify } = require('../lib/gamification');

const router = express.Router();
const now = () => Date.now();

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход в аккаунт.' });
  return next();
}

const text = (value, max = 500) => String(value == null ? '' : value).trim().slice(0, max);
const int = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

function parseTags(value) {
  if (Array.isArray(value)) return value.map((t) => text(t, 30)).filter(Boolean).slice(0, 10);
  return text(value, 300).split(/[,\s#]+/).map((t) => t.trim()).filter(Boolean).slice(0, 10);
}

function parseSettings(value) {
  const raw = value && typeof value === 'object' ? value : {};
  return {
    camera: raw.camera !== false,
    microphone: raw.microphone !== false,
    screen_share: raw.screen_share !== false,
    chat_enabled: raw.chat_enabled !== false,
    moderation: text(raw.moderation, 200),
    access: raw.access === 'limited' ? 'limited' : 'public',
    save_recording: Boolean(raw.save_recording),
    toggles_allowed: raw.toggles_allowed !== false,
  };
}

function readApplication(body) {
  const scheduledAt = body.scheduled_at ? Number(body.scheduled_at) : null;
  return {
    title: text(body.title, 120),
    description: text(body.description, 4000),
    category: text(body.category, 40) || 'other',
    subcategory: text(body.subcategory, 60),
    cover_url: text(body.cover_url, 400) || null,
    extra_photo_url: text(body.extra_photo_url, 400) || null,
    language: text(body.language, 12) || 'ru',
    age_rating: text(body.age_rating, 12) || '12+',
    tags: parseTags(body.tags),
    scheduled_at: Number.isFinite(scheduledAt) ? scheduledAt : null,
    timezone: text(body.timezone, 60) || 'UTC',
    planned_duration: Math.min(Math.max(int(body.planned_duration, 60), 5), 720),
    is_scheduled: body.is_scheduled === false ? 0 : 1,
    settings: parseSettings(body.settings),
    goal: text(body.goal, 500),
    script: text(body.script, 4000),
    channel_id: body.channel_id ? int(body.channel_id) : null,
  };
}

function validate(data, { forSubmit = false } = {}) {
  if (data.title.length < 3) return 'Укажите название трансляции (минимум 3 символа).';
  if (data.description.length < 10) return 'Добавьте описание трансляции (минимум 10 символов).';
  if (!S.categories().some((c) => c.key === data.category)) return 'Выберите категорию из списка.';
  if (forSubmit && data.is_scheduled && !data.scheduled_at) return 'Укажите дату и время планируемого эфира.';
  return null;
}

function saveApplication(appId, data, userId) {
  if (!appId) {
    return db.insert(
      `INSERT INTO stream_applications (user_id, channel_id, title, description, category, subcategory, cover_url,
        extra_photo_url, language, age_rating, tags, scheduled_at, timezone, planned_duration, is_scheduled,
        settings, goal, script, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
      [userId, data.channel_id, data.title, data.description, data.category, data.subcategory, data.cover_url,
        data.extra_photo_url, data.language, data.age_rating, JSON.stringify(data.tags), data.scheduled_at,
        data.timezone, data.planned_duration, data.is_scheduled, JSON.stringify(data.settings), data.goal,
        data.script, now(), now()],
    );
  }
  db.run(
    `UPDATE stream_applications SET channel_id = ?, title = ?, description = ?, category = ?, subcategory = ?,
      cover_url = ?, extra_photo_url = ?, language = ?, age_rating = ?, tags = ?, scheduled_at = ?, timezone = ?,
      planned_duration = ?, is_scheduled = ?, settings = ?, goal = ?, script = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [data.channel_id, data.title, data.description, data.category, data.subcategory, data.cover_url,
      data.extra_photo_url, data.language, data.age_rating, JSON.stringify(data.tags), data.scheduled_at,
      data.timezone, data.planned_duration, data.is_scheduled, JSON.stringify(data.settings), data.goal,
      data.script, now(), appId, userId],
  );
  return appId;
}

function mineApplication(appId, userId) {
  return db.get('SELECT * FROM stream_applications WHERE id = ? AND user_id = ?', [appId, userId]);
}

/* --------------------------- публичный каталог --------------------------- */

router.get('/', (req, res) => {
  const q = text(req.query.q, 80).toLowerCase();
  const category = text(req.query.category, 40);
  const matches = (item) => {
    if (category && item.category !== category) return false;
    if (!q) return true;
    const haystack = `${item.title} ${item.description} ${(item.author && item.author.username) || ''}`.toLowerCase();
    return haystack.includes(q);
  };
  const live = S.liveStreams().map(S.streamPayload).filter(matches);
  const upcoming = db.all(
    `SELECT * FROM stream_applications
     WHERE status = 'approved' AND is_scheduled = 1 AND scheduled_at > ?
     ORDER BY scheduled_at ASC LIMIT 60`,
    [now() - 3600000],
  )
    .map((app) => S.applicationPayload(app))
    .filter(matches);
  res.json({
    enabled: S.streamsEnabled(),
    categories: S.categories(),
    streams: live,
    upcoming,
    total_viewers: live.reduce((sum, s) => sum + Number(s.viewers || 0), 0),
  });
});

router.get('/schedule', (req, res) => {
  const from = int(req.query.from, now());
  const rows = db.all(
    `SELECT * FROM stream_applications
     WHERE status IN ('approved','submitted','in_review') AND is_scheduled = 1 AND scheduled_at >= ?
     ORDER BY scheduled_at ASC LIMIT 100`,
    [from - 3600000],
  ).map((app) => S.applicationPayload(app));
  const reminders = req.user
    ? db.all('SELECT application_id FROM stream_reminders WHERE user_id = ?', [req.user.id]).map((r) => r.application_id)
    : [];
  res.json({ items: rows, reminders });
});

router.get('/categories', (req, res) => {
  res.json({ items: S.categories(), enabled: S.streamsEnabled() });
});

/* ------------------------------ мои данные ------------------------------- */

router.get('/mine', requireUser, (req, res) => {
  const applications = db.all(
    'SELECT * FROM stream_applications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100',
    [req.user.id],
  ).map((app) => S.applicationPayload(app, { withUser: false }));
  const permissions = db.all(
    'SELECT * FROM stream_permissions WHERE user_id = ? ORDER BY approved_at DESC LIMIT 100',
    [req.user.id],
  ).map((perm) => {
    const p = S.normalizePermission(perm);
    const app = db.get('SELECT title, scheduled_at FROM stream_applications WHERE id = ?', [p.application_id]);
    return { ...p, label: S.PERMISSION_LABELS[p.status] || p.status, title: app ? app.title : '' };
  });
  const streams = db.all('SELECT * FROM streams WHERE user_id = ? ORDER BY id DESC LIMIT 50', [req.user.id])
    .map((stream) => {
      const payload = S.streamPayload(stream);
      const duration = (stream.ended_at || now()) - stream.started_at;
      return {
        ...payload,
        duration_ms: duration,
        analytics: {
          peak_viewers: Number(stream.peak_viewers || 0),
          total_views: Number(stream.total_views || 0),
          chat_messages: Number(stream.chat_messages || 0),
          duration_ms: duration,
          date: stream.started_at,
          viewers_now: stream.status === 'ended' ? 0 : S.viewerCount(stream.id),
          curve: db.all(
            "SELECT COUNT(*) AS c, (last_seen - ?) / 60000 AS minute FROM stream_viewers WHERE stream_id = ? GROUP BY minute ORDER BY minute ASC",
            [stream.started_at, stream.id],
          ),
        },
      };
    });
  const active = S.activeStreamOf(req.user.id);
  res.json({
    applications,
    permissions,
    streams,
    active_stream: active ? S.streamPayload(active) : null,
    statuses: S.APP_STATUS_LABELS,
    permission_labels: S.PERMISSION_LABELS,
    categories: S.categories(),
    enabled: S.streamsEnabled(),
  });
});

/* -------------------------------- заявки --------------------------------- */

router.post('/applications', requireUser, (req, res) => {
  if (!S.streamsEnabled()) return res.status(403).json({ error: 'Трансляции временно отключены администрацией.' });
  const data = readApplication(req.body);
  const submit = req.body.submit === true;
  const error = validate(data, { forSubmit: submit });
  if (error) return res.status(400).json({ error });
  if (submit && db.setting('streams_require_agreement', true) && req.body.agreement !== true) {
    return res.status(400).json({ error: 'Нужно согласие с правилами VEXO STREAMS.' });
  }
  const id = saveApplication(null, data, req.user.id);
  if (submit) {
    db.run("UPDATE stream_applications SET status = 'submitted' WHERE id = ?", [id]);
    S.notifyAdmins({
      type: 'stream_application',
      title: `Новая заявка на стрим: ${data.title}`,
      body: `@${req.user.username} отправил заявку #${id}`,
      targetType: 'stream_application',
      targetId: id,
    });
    perms.logAudit(req.user.id, 'stream.application_submitted', 'stream_application', id, { title: data.title }, req.ip);
  }
  const app = db.get('SELECT * FROM stream_applications WHERE id = ?', [id]);
  res.status(201).json({ application: S.applicationPayload(app), id });
});

router.patch('/applications/:id', requireUser, (req, res) => {
  const app = mineApplication(req.params.id, req.user.id);
  if (!app) return res.status(404).json({ error: 'Заявка не найдена.' });
  if (!['draft', 'needs_changes', 'submitted'].includes(app.status)) {
    return res.status(409).json({ error: 'Эту заявку уже нельзя редактировать.' });
  }
  const data = readApplication({ ...S.applicationPayload(app), ...req.body });
  const error = validate(data);
  if (error) return res.status(400).json({ error });
  saveApplication(app.id, data, req.user.id);
  const updated = db.get('SELECT * FROM stream_applications WHERE id = ?', [app.id]);
  res.json({ application: S.applicationPayload(updated) });
});

router.post('/applications/:id/submit', requireUser, (req, res) => {
  const app = mineApplication(req.params.id, req.user.id);
  if (!app) return res.status(404).json({ error: 'Заявка не найдена.' });
  if (!['draft', 'needs_changes'].includes(app.status)) {
    return res.status(409).json({ error: 'Заявка уже отправлена или рассмотрена.' });
  }
  const error = validate({ ...S.applicationPayload(app), ...req.body }, { forSubmit: true });
  if (error) return res.status(400).json({ error });
  if (db.setting('streams_require_agreement', true) && req.body.agreement !== true) {
    return res.status(400).json({ error: 'Нужно согласие с правилами VEXO STREAMS.' });
  }
  db.run("UPDATE stream_applications SET status = 'submitted', updated_at = ? WHERE id = ?", [now(), app.id]);
  S.notifyAdmins({
    type: 'stream_application',
    title: `Новая заявка на стрим: ${app.title}`,
    body: `@${req.user.username} отправил заявку #${app.id}`,
    targetType: 'stream_application',
    targetId: app.id,
  });
  perms.logAudit(req.user.id, 'stream.application_submitted', 'stream_application', app.id, {}, req.ip);
  res.json({ ok: true, status: 'submitted' });
});

router.post('/applications/:id/withdraw', requireUser, (req, res) => {
  const app = mineApplication(req.params.id, req.user.id);
  if (!app) return res.status(404).json({ error: 'Заявка не найдена.' });
  db.run("UPDATE stream_applications SET status = 'revoked', updated_at = ? WHERE id = ?", [now(), app.id]);
  db.run("UPDATE stream_permissions SET status = 'revoked', revoked_by = ?, revoked_at = ? WHERE application_id = ? AND status = 'pending'",
    [req.user.id, now(), app.id]);
  res.json({ ok: true });
});

router.get('/applications/:id', requireUser, (req, res) => {
  const app = db.get('SELECT * FROM stream_applications WHERE id = ?', [req.params.id]);
  if (!app) return res.status(404).json({ error: 'Заявка не найдена.' });
  if (Number(app.user_id) !== Number(req.user.id) && !perms.hasPermission(req.user.id, 'panel.access')) {
    return res.status(403).json({ error: 'Нет доступа к заявке.' });
  }
  res.json({ application: S.applicationPayload(app) });
});

router.post('/applications/:id/remind', requireUser, (req, res) => {
  const app = db.get('SELECT * FROM stream_applications WHERE id = ?', [req.params.id]);
  if (!app) return res.status(404).json({ error: 'Заявка не найдена.' });
  const exists = db.get('SELECT id FROM stream_reminders WHERE user_id = ? AND application_id = ?', [req.user.id, app.id]);
  if (exists) {
    db.run('DELETE FROM stream_reminders WHERE id = ?', [exists.id]);
    return res.json({ ok: true, reminder: false });
  }
  db.insert('INSERT INTO stream_reminders (user_id, application_id, created_at) VALUES (?, ?, ?)', [req.user.id, app.id, now()]);
  res.json({ ok: true, reminder: true });
});

/* ------------------------------ запуск эфира ----------------------------- */

router.post('/start', requireUser, (req, res) => {
  const permissionId = text(req.body.permission_id, 40);
  const check = S.checkStart(req.user.id, permissionId);
  if (!check.ok) return res.status(409).json({ error: check.error });
  const app = check.application;
  let streamId = null;
  try {
    streamId = db.transaction(() => {
      const changed = db.run(
        "UPDATE stream_permissions SET status = 'used', used_at = ? WHERE id = ? AND status = 'pending'",
        [now(), permissionId],
      );
      if (Number(changed) !== 1) throw new Error('PERMISSION_TAKEN');
      const id = db.insert(
        `INSERT INTO streams (user_id, application_id, permission_id, title, description, category, cover_url,
          status, started_at, peak_viewers, total_views, chat_messages, record_requested)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'live', ?, 0, 0, 0, ?)`,
        [req.user.id, app.id, permissionId, app.title, app.description, app.category, app.cover_url,
          now(), app.settings && JSON.parse(app.settings).save_recording ? 1 : 0],
      );
      db.run('UPDATE stream_permissions SET stream_id = ? WHERE id = ?', [id, permissionId]);
      db.run("UPDATE stream_applications SET status = 'used', updated_at = ? WHERE id = ?", [now(), app.id]);
      return id;
    });
  } catch (err) {
    if (err.message === 'PERMISSION_TAKEN') {
      return res.status(409).json({ error: 'Разрешение уже использовано. Подайте новую заявку.' });
    }
    throw err;
  }
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [streamId]);
  S.notifyFollowersOfLive(req.user.id, stream);
  S.notifyAdmins({
    type: 'stream_live',
    title: `Эфир начался: ${stream.title}`,
    body: `@${req.user.username} · разрешение ${permissionId}`,
    targetType: 'stream',
    targetId: stream.id,
  });
  perms.logAudit(req.user.id, 'stream.started', 'stream', stream.id, { permission: permissionId }, req.ip);
  res.status(201).json({ stream: S.streamPayload(stream), permission_id: permissionId });
});

router.post('/:id/end', requireUser, (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  const isAuthor = Number(stream.user_id) === Number(req.user.id);
  if (!isAuthor && !perms.hasPermission(req.user.id, 'panel.access')) {
    return res.status(403).json({ error: 'Нет доступа.' });
  }
  if (stream.status === 'ended') return res.json({ ok: true, already: true });
  const peak = Math.max(Number(stream.peak_viewers || 0), S.viewerCount(stream.id));
  db.run("UPDATE streams SET status = 'ended', ended_at = ?, peak_viewers = ?, end_reason = ?, ended_by = ? WHERE id = ?",
    [now(), peak, text(req.body.reason, 200) || (isAuthor ? 'Автор завершил эфир' : 'Завершено администрацией'), req.user.id, stream.id]);
  db.run('UPDATE stream_viewers SET left_at = ? WHERE stream_id = ? AND left_at IS NULL', [now(), stream.id]);
  const updated = db.get('SELECT * FROM streams WHERE id = ?', [stream.id]);
  S.broadcast(stream.id, 'ended', { stream_id: stream.id, reason: updated.end_reason, ended_at: updated.ended_at });
  notify(stream.user_id, {
    type: 'stream_ended',
    actorId: req.user.id,
    targetType: 'stream',
    targetId: stream.id,
    text: `Трансляция «${stream.title}» завершена. Просмотров: ${peak}`,
  });
  perms.logAudit(req.user.id, 'stream.ended', 'stream', stream.id, { reason: updated.end_reason }, req.ip);
  res.json({ ok: true, stream: S.streamPayload(updated) });
});

router.post('/:id/heartbeat', requireUser, (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  const sessionKey = text(req.body.session_key, 80) || `user-${req.user.id}`;
  const viewer = db.get(
    'SELECT * FROM stream_viewers WHERE stream_id = ? AND session_key = ? AND left_at IS NULL ORDER BY id DESC LIMIT 1',
    [stream.id, sessionKey],
  );
  if (viewer) db.run('UPDATE stream_viewers SET last_seen = ? WHERE id = ?', [now(), viewer.id]);
  const count = S.trackPeak(stream);
  S.broadcast(stream.id, 'viewers', { stream_id: stream.id, count, users: S.viewerList(stream.id) });
  res.json({ ok: true, viewers: count });
});

/* -------------------------------- эфир ----------------------------------- */

router.get('/:id', (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  const app = stream.application_id
    ? db.get('SELECT * FROM stream_applications WHERE id = ?', [stream.application_id])
    : null;
  res.json({
    stream: S.streamPayload(stream),
    chat: db.all(
      `SELECT c.id, c.body, c.status, c.created_at, c.user_id, u.username, u.avatar_url
       FROM stream_chat c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.stream_id = ? AND c.status = 'published' ORDER BY c.id ASC LIMIT 300`,
      [stream.id],
    ),
    viewers: S.viewerList(stream.id),
    moderators: db.all(
      `SELECT m.user_id, u.username FROM stream_moderators m LEFT JOIN users u ON u.id = m.user_id WHERE m.stream_id = ?`,
      [stream.id],
    ),
    settings: app ? { chat_enabled: S.applicationPayload(app).settings.chat_enabled !== false, access: S.applicationPayload(app).settings.access } : { chat_enabled: true, access: 'public' },
    can_moderate: S.canModerateChat(req.user, stream),
    is_author: req.user ? Number(stream.user_id) === Number(req.user.id) : false,
  });
});

router.post('/:id/join', requireUser, (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  if (stream.status === 'ended') return res.status(409).json({ error: 'Трансляция завершена.' });
  const sessionKey = text(req.body.session_key, 80) || `user-${req.user.id}`;
  const existing = db.get(
    'SELECT * FROM stream_viewers WHERE stream_id = ? AND session_key = ? AND left_at IS NULL ORDER BY id DESC LIMIT 1',
    [stream.id, sessionKey],
  );
  if (existing) {
    db.run('UPDATE stream_viewers SET last_seen = ? WHERE id = ?', [now(), existing.id]);
  } else {
    db.insert(
      'INSERT INTO stream_viewers (stream_id, user_id, session_key, joined_at, last_seen, left_at) VALUES (?, ?, ?, ?, ?, NULL)',
      [stream.id, req.user.id, sessionKey, now(), now()],
    );
    db.run('UPDATE streams SET total_views = total_views + 1 WHERE id = ?', [stream.id]);
  }
  const count = S.trackPeak(stream);
  S.broadcast(stream.id, 'viewers', { stream_id: stream.id, count, users: S.viewerList(stream.id) });
  S.sendTo(stream.id, stream.user_id, 'viewer_joined', { user_id: req.user.id, username: req.user.username });
  res.json({ ok: true, session_key: sessionKey, viewers: count, is_author: Number(stream.user_id) === Number(req.user.id) });
});

router.post('/:id/leave', requireUser, (req, res) => {
  const sessionKey = text(req.body.session_key, 80) || `user-${req.user.id}`;
  db.run('UPDATE stream_viewers SET left_at = ? WHERE stream_id = ? AND session_key = ? AND left_at IS NULL',
    [now(), req.params.id, sessionKey]);
  const count = S.viewerCount(req.params.id);
  S.broadcast(req.params.id, 'viewers', { stream_id: Number(req.params.id), count, users: S.viewerList(req.params.id) });
  res.json({ ok: true, viewers: count });
});

/* --------------------------- чат и модерация ----------------------------- */

router.get('/:id/chat', (req, res) => {
  const after = int(req.query.after, 0);
  const rows = db.all(
    `SELECT c.id, c.body, c.status, c.created_at, c.user_id, u.username, u.avatar_url
     FROM stream_chat c LEFT JOIN users u ON u.id = c.user_id
     WHERE c.stream_id = ? AND c.status = 'published' AND c.id > ? ORDER BY c.id ASC LIMIT 300`,
    [req.params.id, after],
  );
  res.json({ items: rows });
});

router.post('/:id/chat', requireUser, (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  if (stream.status === 'ended') return res.status(409).json({ error: 'Трансляция завершена.' });
  if (stream.chat_restricted && !S.canModerateChat(req.user, stream)) {
    return res.status(403).json({ error: 'Чат ограничен модерацией.' });
  }
  const muted = db.get(
    "SELECT id FROM moderation_actions WHERE target_type = 'stream_user' AND target_id = ? AND action = 'mute' AND (expires_at IS NULL OR expires_at > ?) ORDER BY id DESC LIMIT 1",
    [req.user.id, now()],
  );
  if (muted) return res.status(403).json({ error: 'Отправка сообщений временно ограничена модератором.' });
  const body = text(req.body.body, 500);
  if (!body) return res.status(400).json({ error: 'Пустое сообщение.' });
  const id = db.insert(
    'INSERT INTO stream_chat (stream_id, user_id, body, status, created_at) VALUES (?, ?, ?, \'published\', ?)',
    [stream.id, req.user.id, body, now()],
  );
  db.run('UPDATE streams SET chat_messages = chat_messages + 1 WHERE id = ?', [stream.id]);
  const item = { id, body, user_id: req.user.id, username: req.user.username, avatar_url: req.user.avatar_url, created_at: now(), status: 'published' };
  S.broadcast(stream.id, 'chat', item);
  res.status(201).json({ item });
});

router.delete('/:id/chat/:messageId', requireUser, (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  const message = db.get('SELECT * FROM stream_chat WHERE id = ? AND stream_id = ?', [req.params.messageId, stream.id]);
  if (!message) return res.status(404).json({ error: 'Сообщение не найдено.' });
  const mine = Number(message.user_id) === Number(req.user.id);
  if (!mine && !S.canModerateChat(req.user, stream)) return res.status(403).json({ error: 'Нет прав на удаление.' });
  db.run("UPDATE stream_chat SET status = 'deleted', deleted_by = ? WHERE id = ?", [req.user.id, message.id]);
  S.broadcast(stream.id, 'chat_deleted', { id: message.id });
  if (!mine) {
    S.logModeration(req.user.id, 'stream_chat', message.id, 'delete_message', text(req.body.reason, 200) || 'нарушение правил чата');
  }
  res.json({ ok: true });
});

router.post('/:id/moderators', requireUser, (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  if (Number(stream.user_id) !== Number(req.user.id) && !perms.isOwner(req.user.id)) {
    return res.status(403).json({ error: 'Назначать модераторов может автор эфира.' });
  }
  const username = text(req.body.username, 40).replace(/^@/, '').toLowerCase();
  const target = db.get('SELECT * FROM users WHERE LOWER(username) = ?', [username]);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден.' });
  if (Number(target.id) === Number(stream.user_id)) return res.status(400).json({ error: 'Автор уже управляет чатом.' });
  const exists = db.get('SELECT id FROM stream_moderators WHERE stream_id = ? AND user_id = ?', [stream.id, target.id]);
  if (!exists) {
    db.insert('INSERT INTO stream_moderators (stream_id, user_id, assigned_by, created_at) VALUES (?, ?, ?, ?)',
      [stream.id, target.id, req.user.id, now()]);
    notify(target.id, { type: 'stream_moderator', actorId: req.user.id, targetType: 'stream', targetId: stream.id, text: `Вы модератор чата эфира «${stream.title}»` });
  }
  res.json({ ok: true, moderator: { user_id: target.id, username: target.username } });
});

router.delete('/:id/moderators/:userId', requireUser, (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  if (Number(stream.user_id) !== Number(req.user.id) && !perms.isOwner(req.user.id)) {
    return res.status(403).json({ error: 'Нет прав.' });
  }
  db.run('DELETE FROM stream_moderators WHERE stream_id = ? AND user_id = ?', [stream.id, req.params.userId]);
  res.json({ ok: true });
});

/* --------------------------- SSE: чат и сигналы --------------------------- */

router.get('/:id/events', (req, res) => {
  const streamId = Number(req.params.id);
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [streamId]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  S.send(res, 'hello', { stream_id: streamId, viewers: S.viewerCount(streamId), status: stream.status });
  const unsubscribe = S.subscribe(streamId, req.user ? req.user.id : null, res);
  const timer = setInterval(() => {
    try { res.write(': ping\n\n'); } catch { /* закрыто */ }
  }, 20000);
  if (timer.unref) timer.unref();
  req.on('close', () => {
    clearInterval(timer);
    unsubscribe();
  });
});

router.post('/:id/signal', requireUser, (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  const type = text(req.body.type, 30);
  if (!['join', 'offer', 'answer', 'ice', 'leave', 'request-offer'].includes(type)) {
    return res.status(400).json({ error: 'Неизвестный тип сигнала.' });
  }
  const to = req.body.to ? int(req.body.to) : Number(stream.user_id);
  const payload = typeof req.body.payload === 'object' && req.body.payload ? req.body.payload : {};
  const id = db.insert(
    'INSERT INTO stream_signals (stream_id, from_user, to_user, type, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [stream.id, req.user.id, to, type, JSON.stringify(payload), now()],
  );
  S.sendTo(stream.id, to, 'signal', { id, from: req.user.id, type, payload });
  if (Math.random() < 0.05) db.run('DELETE FROM stream_signals WHERE created_at < ?', [now() - 300000]);
  res.status(201).json({ ok: true, id });
});

router.get('/:id/signal', requireUser, (req, res) => {
  const after = int(req.query.after, 0);
  const rows = db.all(
    'SELECT * FROM stream_signals WHERE stream_id = ? AND to_user = ? AND id > ? ORDER BY id ASC LIMIT 100',
    [req.params.id, req.user.id, after],
  ).map((row) => ({ ...row, payload: perms.safeJson(row.payload, {}) }));
  res.json({ items: rows });
});

/* -------------------------------- жалобы --------------------------------- */

router.post('/:id/report', requireUser, (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  const reason = text(req.body.reason, 300);
  if (reason.length < 5) return res.status(400).json({ error: 'Опишите причину жалобы.' });
  const id = db.insert(
    "INSERT INTO reports (reporter_id, target_type, target_id, reason, details, status, created_at) VALUES (?, 'stream', ?, ?, ?, 'open', ?)",
    [req.user.id, stream.id, reason, text(req.body.details, 1000), now()],
  );
  S.notifyAdmins({
    type: 'report',
    title: `Жалоба на трансляцию «${stream.title}»`,
    body: reason,
    targetType: 'report',
    targetId: id,
  });
  perms.logAudit(req.user.id, 'report.created', 'report', id, { target: 'stream' }, req.ip);
  res.status(201).json({ ok: true, id });
});

module.exports = { router };
