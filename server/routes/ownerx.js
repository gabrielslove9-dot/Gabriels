'use strict';

/**
 * VEXO OWNER CONTROL CENTER — расширенные разделы.
 * Правила с версиями, управление стримами и одноразовыми разрешениями,
 * центр жалоб, модерация пользователей/каналов/видео/комментариев,
 * журнал действий и уведомления администрации. Только OWNER (проверка на сервере).
 */

const express = require('express');
const db = require('../db');
const perms = require('../lib/perms');
const S = require('../lib/streams');
const game = require('../lib/gamification');

const router = express.Router();
router.use(perms.requireOwner);

const now = () => Date.now();
const text = (value, max = 500) => String(value == null ? '' : value).trim().slice(0, max);
const int = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const HOUR = 3600000;

/* -------------------------------- ПРАВИЛА -------------------------------- */

function rulesAdminPayload() {
  const sections = db.all('SELECT * FROM rule_sections ORDER BY position ASC, key ASC');
  const items = db.all('SELECT * FROM rules ORDER BY section ASC, position ASC, id ASC');
  return {
    sections: sections.map((section) => ({
      ...section,
      closed: Boolean(section.closed),
      count: items.filter((item) => item.section === section.key).length,
    })),
    items,
    settings: {
      closed: db.setting('rules_closed', false) === true,
      notice: db.setting('rules_notice', ''),
      updated_at: db.setting('rules_updated_at', 0),
    },
  };
}

router.get('/rules', (req, res) => res.json(rulesAdminPayload()));

router.post('/rules/sections', (req, res) => {
  const key = text(req.body.key, 40).toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const name = text(req.body.name, 120);
  if (!key || !name) return res.status(400).json({ error: 'Укажите ключ и название раздела.' });
  if (db.get('SELECT key FROM rule_sections WHERE key = ?', [key])) {
    return res.status(409).json({ error: 'Раздел с таким ключом уже существует.' });
  }
  db.run('INSERT INTO rule_sections (key, name, position, closed, notice, updated_at) VALUES (?, ?, ?, 0, \'\', ?)',
    [key, name, int(req.body.position, 100), now()]);
  perms.logAudit(req.user.id, 'rules.section_created', 'rule_section', null, { key }, req.ip);
  res.status(201).json(rulesAdminPayload());
});

router.patch('/rules/sections/:key', (req, res) => {
  const section = db.get('SELECT * FROM rule_sections WHERE key = ?', [req.params.key]);
  if (!section) return res.status(404).json({ error: 'Раздел не найден.' });
  const name = req.body.name === undefined ? section.name : text(req.body.name, 120) || section.name;
  const position = req.body.position === undefined ? section.position : int(req.body.position, section.position);
  const closed = req.body.closed === undefined ? section.closed : req.body.closed ? 1 : 0;
  const notice = req.body.notice === undefined ? section.notice : text(req.body.notice, 400);
  db.run('UPDATE rule_sections SET name = ?, position = ?, closed = ?, notice = ?, updated_at = ? WHERE key = ?',
    [name, position, closed, notice, now(), section.key]);
  perms.logAudit(req.user.id, 'rules.section_updated', 'rule_section', null, { key: section.key, closed }, req.ip);
  res.json(rulesAdminPayload());
});

router.delete('/rules/sections/:key', (req, res) => {
  const count = db.get('SELECT COUNT(*) AS c FROM rules WHERE section = ?', [req.params.key]);
  if (count && Number(count.c) > 0) return res.status(409).json({ error: 'Сначала перенесите или удалите пункты раздела.' });
  db.run('DELETE FROM rule_sections WHERE key = ?', [req.params.key]);
  perms.logAudit(req.user.id, 'rules.section_deleted', 'rule_section', null, { key: req.params.key }, req.ip);
  res.json(rulesAdminPayload());
});

router.post('/rules/items', (req, res) => {
  const title = text(req.body.title, 200);
  const body = text(req.body.body, 8000);
  const section = text(req.body.section, 40) || 'general';
  const status = ['draft', 'published', 'hidden'].includes(req.body.status) ? req.body.status : 'draft';
  if (!title) return res.status(400).json({ error: 'Укажите название пункта.' });
  if (!db.get('SELECT key FROM rule_sections WHERE key = ?', [section])) {
    return res.status(400).json({ error: 'Неизвестный раздел правил.' });
  }
  const id = db.insert(
    'INSERT INTO rules (section, title, body, position, status, version, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)',
    [section, title, body, int(req.body.position, 100), status, req.user.id, now(), now()],
  );
  db.run('UPDATE rule_sections SET updated_at = ? WHERE key = ?', [now(), section]);
  perms.logAudit(req.user.id, 'rules.item_created', 'rule', id, { section, status }, req.ip);
  res.status(201).json({ id, ...rulesAdminPayload() });
});

router.patch('/rules/items/:id', (req, res) => {
  const rule = db.get('SELECT * FROM rules WHERE id = ?', [req.params.id]);
  if (!rule) return res.status(404).json({ error: 'Пункт не найден.' });
  const next = {
    section: req.body.section === undefined ? rule.section : text(req.body.section, 40),
    title: req.body.title === undefined ? rule.title : text(req.body.title, 200),
    body: req.body.body === undefined ? rule.body : text(req.body.body, 8000),
    position: req.body.position === undefined ? rule.position : int(req.body.position, rule.position),
    status: req.body.status === undefined ? rule.status : text(req.body.status, 20),
  };
  if (!['draft', 'published', 'hidden'].includes(next.status)) next.status = rule.status;
  const contentChanged = next.title !== rule.title || next.body !== rule.body || next.section !== rule.section;
  const version = contentChanged ? Number(rule.version || 1) + 1 : Number(rule.version || 1);
  db.transaction(() => {
    if (contentChanged) {
      db.insert('INSERT INTO rule_versions (rule_id, version, section, title, body, position, status, saved_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [rule.id, rule.version, rule.section, rule.title, rule.body, rule.position, rule.status, req.user.id, now()]);
    }
    db.run('UPDATE rules SET section = ?, title = ?, body = ?, position = ?, status = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?',
      [next.section, next.title, next.body, next.position, next.status, version, req.user.id, now(), rule.id]);
    db.run('UPDATE rule_sections SET updated_at = ? WHERE key = ?', [now(), next.section]);
  });
  perms.logAudit(req.user.id, 'rules.item_updated', 'rule', rule.id, { version, status: next.status }, req.ip);
  res.json({ ok: true, version, ...rulesAdminPayload() });
});

router.delete('/rules/items/:id', (req, res) => {
  const rule = db.get('SELECT * FROM rules WHERE id = ?', [req.params.id]);
  if (!rule) return res.status(404).json({ error: 'Пункт не найден.' });
  db.insert('INSERT INTO rule_versions (rule_id, version, section, title, body, position, status, saved_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [rule.id, rule.version, rule.section, rule.title, rule.body, rule.position, 'deleted', req.user.id, now()]);
  db.run('DELETE FROM rules WHERE id = ?', [rule.id]);
  perms.logAudit(req.user.id, 'rules.item_deleted', 'rule', rule.id, { title: rule.title }, req.ip);
  res.json(rulesAdminPayload());
});

router.get('/rules/items/:id/versions', (req, res) => {
  res.json({
    versions: db.all('SELECT * FROM rule_versions WHERE rule_id = ? ORDER BY version DESC, id DESC LIMIT 50', [req.params.id]),
  });
});

router.post('/rules/items/:id/restore', (req, res) => {
  const rule = db.get('SELECT * FROM rules WHERE id = ?', [req.params.id]);
  if (!rule) return res.status(404).json({ error: 'Пункт не найден.' });
  const version = db.get('SELECT * FROM rule_versions WHERE rule_id = ? AND version = ? ORDER BY id DESC LIMIT 1',
    [rule.id, int(req.body.version, 1)]);
  if (!version) return res.status(404).json({ error: 'Версия не найдена.' });
  db.transaction(() => {
    db.insert('INSERT INTO rule_versions (rule_id, version, section, title, body, position, status, saved_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [rule.id, rule.version, rule.section, rule.title, rule.body, rule.position, rule.status, req.user.id, now()]);
    db.run('UPDATE rules SET section = ?, title = ?, body = ?, status = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?',
      [version.section || rule.section, version.title || rule.title, version.body || '', 'published',
        Number(rule.version || 1) + 1, req.user.id, now(), rule.id]);
  });
  perms.logAudit(req.user.id, 'rules.restored', 'rule', rule.id, { from: version.version }, req.ip);
  res.json({ ok: true, ...rulesAdminPayload() });
});

router.post('/rules/settings', (req, res) => {
  if (req.body.closed !== undefined) db.setSetting('rules_closed', Boolean(req.body.closed));
  if (req.body.notice !== undefined) db.setSetting('rules_notice', text(req.body.notice, 400));
  db.setSetting('rules_updated_at', now());
  perms.logAudit(req.user.id, 'rules.settings', 'rules', null, { closed: Boolean(req.body.closed) }, req.ip);
  res.json(rulesAdminPayload());
});

router.post('/rules/items/:id/notify', (req, res) => {
  const rule = db.get('SELECT * FROM rules WHERE id = ?', [req.params.id]);
  if (!rule) return res.status(404).json({ error: 'Пункт не найден.' });
  const users = db.all('SELECT id FROM users WHERE deleted_at IS NULL LIMIT 5000');
  const message = text(req.body.text, 300) || `Обновлены правила VEXO: «${rule.title}»`;
  for (const user of users) {
    game.notify(user.id, { type: 'rules', actorId: req.user.id, targetType: 'rule', targetId: rule.id, text: message });
  }
  perms.logAudit(req.user.id, 'rules.notified', 'rule', rule.id, { recipients: users.length }, req.ip);
  res.json({ ok: true, recipients: users.length });
});

/* -------------------------------- СТРИМЫ --------------------------------- */

router.get('/streams/overview', (req, res) => {
  const counts = {
    applications: db.get('SELECT COUNT(*) AS c FROM stream_applications').c,
    pending: db.get("SELECT COUNT(*) AS c FROM stream_applications WHERE status IN ('submitted','in_review')").c,
    approved: db.get("SELECT COUNT(*) AS c FROM stream_applications WHERE status = 'approved'").c,
    live: db.get("SELECT COUNT(*) AS c FROM streams WHERE status = 'live'").c,
    permissions_pending: db.get("SELECT COUNT(*) AS c FROM stream_permissions WHERE status = 'pending'").c,
    permissions_used: db.get("SELECT COUNT(*) AS c FROM stream_permissions WHERE status = 'used'").c,
    completed: db.get("SELECT COUNT(*) AS c FROM streams WHERE status = 'ended'").c,
    viewers: S.liveStreams().reduce((sum, stream) => sum + S.viewerCount(stream.id), 0),
    reports_open: db.get("SELECT COUNT(*) AS c FROM reports WHERE status IN ('open','in_review')").c,
    pm_reports: db.get("SELECT COUNT(*) AS c FROM reports WHERE target_type = 'message' AND status IN ('open','in_review')").c,
  };
  res.json({
    counts,
    active: S.liveStreams().map(S.streamPayload),
    settings: {
      enabled: S.streamsEnabled(),
      require_agreement: db.setting('streams_require_agreement', true) === true,
      chat_default: db.setting('streams_chat_default', true) === true,
      record_default: db.setting('streams_record_default', false) === true,
      categories: S.categories(),
    },
  });
});

router.get('/streams/applications', (req, res) => {
  const status = text(req.query.status, 20);
  const q = text(req.query.q, 60).toLowerCase();
  let rows = db.all(
    `SELECT a.*, u.username FROM stream_applications a LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.created_at DESC LIMIT 300`,
  ).map((app) => S.applicationPayload(app));
  if (status) rows = rows.filter((app) => app.status === status);
  if (q) rows = rows.filter((app) => `${app.title} ${app.author ? app.author.username : ''}`.toLowerCase().includes(q));
  res.json({ items: rows, statuses: S.APP_STATUS_LABELS });
});

router.get('/streams/applications/:id', (req, res) => {
  const app = db.get('SELECT * FROM stream_applications WHERE id = ?', [req.params.id]);
  if (!app) return res.status(404).json({ error: 'Заявка не найдена.' });
  res.json({
    application: S.applicationPayload(app),
    permissions: db.all('SELECT * FROM stream_permissions WHERE application_id = ? ORDER BY approved_at DESC', [app.id])
      .map((perm) => ({ ...S.normalizePermission(perm), label: S.PERMISSION_LABELS[S.normalizePermission(perm).status] })),
    history: db.all(
      `SELECT a.id, a.action, a.created_at, a.actor_id, u.username FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.target_type = 'stream_application' AND a.target_id = ? ORDER BY a.id DESC LIMIT 50`,
      [app.id],
    ),
  });
});

router.post('/streams/applications/:id/decision', (req, res) => {
  const app = db.get('SELECT * FROM stream_applications WHERE id = ?', [req.params.id]);
  if (!app) return res.status(404).json({ error: 'Заявка не найдена.' });
  const action = text(req.body.action, 20);
  const comment = text(req.body.comment, 1000);
  const internal = text(req.body.internal_note, 1000);
  if (!['approve', 'reject', 'needs_changes'].includes(action)) {
    return res.status(400).json({ error: 'Неизвестное решение.' });
  }
  if (action === 'approve' && !['submitted', 'in_review', 'needs_changes', 'approved', 'used'].includes(app.status)) {
    return res.status(409).json({ error: 'Эту заявку нельзя одобрить.' });
  }
  const hours = Math.min(Math.max(int(req.body.expires_in_hours, 48), 1), 720);
  let permissionId = null;
  db.transaction(() => {
    if (action === 'approve') {
      permissionId = S.makePermissionId();
      db.insert(
        `INSERT INTO stream_permissions (id, application_id, user_id, approved_by, approved_at, expires_at, status)
         VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
        [permissionId, app.id, app.user_id, req.user.id, now(), now() + hours * HOUR],
      );
      db.run("UPDATE stream_applications SET status = 'approved', decided_by = ?, decided_at = ?, admin_comment = ?, internal_note = ?, updated_at = ? WHERE id = ?",
        [req.user.id, now(), comment, internal, now(), app.id]);
    } else {
      const status = action === 'reject' ? 'rejected' : 'needs_changes';
      db.run('UPDATE stream_applications SET status = ?, decided_by = ?, decided_at = ?, admin_comment = ?, internal_note = ?, updated_at = ? WHERE id = ?',
        [status, req.user.id, now(), comment, internal, now(), app.id]);
    }
  });
  const messages = {
    approve: `Заявка на трансляцию «${app.title}» одобрена. Разрешение ${permissionId} действительно ${hours} ч и позволяет один эфир.`,
    reject: `Заявка на трансляцию «${app.title}» отклонена.${comment ? ` Комментарий: ${comment}` : ''}`,
    needs_changes: `По заявке «${app.title}» требуются исправления.${comment ? ` ${comment}` : ''}`,
  };
  game.notify(app.user_id, {
    type: action === 'approve' ? 'stream_approved' : action === 'reject' ? 'stream_rejected' : 'stream_needs_changes',
    actorId: req.user.id,
    targetType: 'stream_application',
    targetId: app.id,
    text: messages[action],
  });
  perms.logAudit(req.user.id, `stream.application_${action}`, 'stream_application', app.id,
    { permission: permissionId, hours, comment }, req.ip);
  res.json({ ok: true, permission_id: permissionId, application: S.applicationPayload(db.get('SELECT * FROM stream_applications WHERE id = ?', [app.id])) });
});

router.get('/streams/permissions', (req, res) => {
  const status = text(req.query.status, 20);
  let rows = db.all(
    `SELECT p.*, u.username, a.title FROM stream_permissions p
     LEFT JOIN users u ON u.id = p.user_id
     LEFT JOIN stream_applications a ON a.id = p.application_id
     ORDER BY p.approved_at DESC LIMIT 300`,
  );
  if (status) rows = rows.filter((row) => S.normalizePermission(row).status === status);
  res.json({
    items: rows.map((row) => {
      const perm = S.normalizePermission(row);
      return { ...perm, label: S.PERMISSION_LABELS[perm.status] || perm.status, username: row.username, title: row.title };
    }),
  });
});

router.post('/streams/permissions/:id/revoke', (req, res) => {
  const perm = db.get('SELECT * FROM stream_permissions WHERE id = ?', [req.params.id]);
  if (!perm) return res.status(404).json({ error: 'Разрешение не найдено.' });
  const changed = db.run("UPDATE stream_permissions SET status = 'revoked', revoked_by = ?, revoked_at = ? WHERE id = ? AND status = 'pending'",
    [req.user.id, now(), perm.id]);
  if (Number(changed) !== 1) return res.status(409).json({ error: 'Можно отозвать только неиспользованное разрешение.' });
  game.notify(perm.user_id, {
    type: 'stream_permission_revoked',
    actorId: req.user.id,
    targetType: 'stream_application',
    targetId: perm.application_id,
    text: `Разрешение на трансляцию ${perm.id} отозвано. Для нового эфира нужна новая заявка.`,
  });
  perms.logAudit(req.user.id, 'stream.permission_revoked', 'stream_permission', null, { id: perm.id }, req.ip);
  res.json({ ok: true });
});

router.get('/streams/active', (req, res) => {
  res.json({
    items: S.liveStreams().map((stream) => ({
      ...S.streamPayload(stream),
      viewers_now: S.viewerCount(stream.id),
      connection: 'p2p',
      viewers_list: S.viewerList(stream.id),
    })),
  });
});

router.get('/streams/completed', (req, res) => {
  const items = db.all(
    `SELECT s.*, u.username FROM streams s LEFT JOIN users u ON u.id = s.user_id
     WHERE s.status = 'ended' ORDER BY s.id DESC LIMIT 100`,
  ).map((stream) => ({
    ...S.streamPayload(stream),
    duration_ms: (stream.ended_at || now()) - stream.started_at,
    record: Boolean(stream.record_requested),
  }));
  res.json({ items });
});

router.delete('/streams/:id', (req, res) => {
  const id = Number(req.params.id);
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  const safe = (sql, params) => { try { db.run(sql, params); } catch { /* связанная таблица может отсутствовать */ } };
  safe('DELETE FROM stream_chat WHERE stream_id = ?', [id]);
  safe('DELETE FROM stream_viewers WHERE stream_id = ?', [id]);
  safe('UPDATE stream_permissions SET status = \'revoked\' WHERE stream_id = ?', [id]);
  db.run('DELETE FROM streams WHERE id = ?', [id]);
  S.broadcast(id, 'ended', { reason: 'Трансляция удалена администрацией' });
  S.logModeration(req.user.id, 'stream', id, 'delete', 'Удаление трансляции');
  perms.logAudit(req.user.id, 'stream.delete', 'stream', id, { title: stream.title, author_id: stream.user_id }, req.ip);
  res.json({ ok: true });
});

router.post('/streams/:id/action', (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  const action = text(req.body.action, 30);
  const reason = text(req.body.reason, 300) || 'Решение администрации';
  if (action === 'pause') {
    db.run("UPDATE streams SET status = 'paused' WHERE id = ? AND status = 'live'", [stream.id]);
    S.broadcast(stream.id, 'paused', { reason });
  } else if (action === 'resume') {
    db.run("UPDATE streams SET status = 'live' WHERE id = ? AND status = 'paused'", [stream.id]);
    S.broadcast(stream.id, 'resumed', {});
  } else if (action === 'restrict_chat') {
    db.run('UPDATE streams SET chat_restricted = 1 WHERE id = ?', [stream.id]);
    S.broadcast(stream.id, 'chat_restricted', { restricted: true, reason });
  } else if (action === 'unrestrict_chat') {
    db.run('UPDATE streams SET chat_restricted = 0 WHERE id = ?', [stream.id]);
    S.broadcast(stream.id, 'chat_restricted', { restricted: false });
  } else if (action === 'end') {
    const peak = Math.max(Number(stream.peak_viewers || 0), S.viewerCount(stream.id));
    db.run("UPDATE streams SET status = 'ended', ended_at = ?, peak_viewers = ?, end_reason = ?, ended_by = ? WHERE id = ?",
      [now(), peak, reason, req.user.id, stream.id]);
    db.run('UPDATE stream_viewers SET left_at = ? WHERE stream_id = ? AND left_at IS NULL', [now(), stream.id]);
    S.broadcast(stream.id, 'ended', { reason });
    game.notify(stream.user_id, {
      type: 'stream_ended', actorId: req.user.id, targetType: 'stream', targetId: stream.id,
      text: `Трансляция «${stream.title}» завершена администрацией: ${reason}`,
    });
  } else {
    return res.status(400).json({ error: 'Неизвестное действие.' });
  }
  S.logModeration(req.user.id, 'stream', stream.id, action, reason);
  perms.logAudit(req.user.id, `stream.${action}`, 'stream', stream.id, { reason }, req.ip);
  res.json({ ok: true, stream: S.streamPayload(db.get('SELECT * FROM streams WHERE id = ?', [stream.id])) });
});

router.post('/streams/:id/control', (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  if (stream.status === 'ended') return res.status(409).json({ error: 'Трансляция уже завершена.' });
  const patch = {};
  if (req.body.camera !== undefined) {
    db.run('UPDATE streams SET camera_enabled = ? WHERE id = ?', [req.body.camera ? 1 : 0, stream.id]);
    patch.camera = Boolean(req.body.camera);
  }
  if (req.body.microphone !== undefined) {
    db.run('UPDATE streams SET mic_enabled = ? WHERE id = ?', [req.body.microphone ? 1 : 0, stream.id]);
    patch.microphone = Boolean(req.body.microphone);
  }
  if (patch.camera === undefined && patch.microphone === undefined) {
    return res.status(400).json({ error: 'Нечего изменять: укажите camera или microphone.' });
  }
  S.broadcast(stream.id, 'stream_control', patch);
  const notice = patch.camera === false ? 'Администрация отключила вашу камеру в эфире.'
    : patch.camera === true ? 'Администрация включила камеру.'
      : patch.microphone === false ? 'Администрация отключила ваш микрофон.'
        : 'Администрация включила микрофон.';
  game.notify(stream.user_id, {
    type: 'stream_control', actorId: req.user.id, targetType: 'stream', targetId: stream.id, text: notice,
  });
  perms.logAudit(req.user.id, 'stream.control', 'stream', stream.id, patch, req.ip);
  res.json({
    ok: true,
    control: patch,
    stream: S.streamPayload(db.get('SELECT * FROM streams WHERE id = ?', [stream.id])),
  });
});

router.post('/streams/:id/message', (req, res) => {
  const stream = db.get('SELECT * FROM streams WHERE id = ?', [req.params.id]);
  if (!stream) return res.status(404).json({ error: 'Трансляция не найдена.' });
  if (stream.status === 'ended') return res.status(409).json({ error: 'Трансляция завершена.' });
  const body = text(req.body.body, 500);
  if (!body) return res.status(400).json({ error: 'Пустое сообщение.' });
  const id = db.insert(
    "INSERT INTO stream_chat (stream_id, user_id, body, status, created_at) VALUES (?, ?, ?, 'published', ?)",
    [stream.id, req.user.id, body, now()],
  );
  db.run('UPDATE streams SET chat_messages = chat_messages + 1 WHERE id = ?', [stream.id]);
  const message = db.get(
    `SELECT c.id, c.body, c.created_at, c.user_id, u.username, u.avatar_url
     FROM stream_chat c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
    [id],
  );
  S.broadcast(stream.id, 'chat', { message: { ...message, admin: true } });
  perms.logAudit(req.user.id, 'stream.chat_message', 'stream', stream.id, { body }, req.ip);
  res.json({ ok: true, message });
});

router.post('/streams/settings', (req, res) => {
  if (req.body.enabled !== undefined) db.setSetting('streams_enabled', Boolean(req.body.enabled));
  if (req.body.require_agreement !== undefined) db.setSetting('streams_require_agreement', Boolean(req.body.require_agreement));
  if (req.body.chat_default !== undefined) db.setSetting('streams_chat_default', Boolean(req.body.chat_default));
  if (req.body.record_default !== undefined) db.setSetting('streams_record_default', Boolean(req.body.record_default));
  if (Array.isArray(req.body.categories)) {
    const list = req.body.categories
      .map((c) => ({ key: text(c.key, 30).toLowerCase().replace(/[^a-z0-9_-]/g, ''), label: text(c.label, 60) }))
      .filter((c) => c.key && c.label);
    if (list.length) db.setSetting('stream_categories', list);
  }
  perms.logAudit(req.user.id, 'streams.settings', 'streams', null, req.body, req.ip);
  res.json({
    ok: true,
    settings: {
      enabled: S.streamsEnabled(),
      require_agreement: db.setting('streams_require_agreement', true) === true,
      chat_default: db.setting('streams_chat_default', true) === true,
      record_default: db.setting('streams_record_default', false) === true,
      categories: S.categories(),
    },
  });
});

/* -------------------------------- ЖАЛОБЫ --------------------------------- */

router.get('/reports', (req, res) => {
  const type = text(req.query.type, 20);
  const status = text(req.query.status, 20);
  let rows = db.all(
    `SELECT r.*, u.username AS reporter FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
     ORDER BY r.id DESC LIMIT 300`,
  );
  if (type) rows = rows.filter((row) => row.target_type === type);
  if (status) rows = rows.filter((row) => row.status === status);
  res.json({
    items: rows.map((row) => {
      let targetLabel = `#${row.target_id}`;
      if (row.target_type === 'stream') {
        const stream = db.get('SELECT title FROM streams WHERE id = ?', [row.target_id]);
        targetLabel = stream ? `Эфир: ${stream.title}` : targetLabel;
      } else if (row.target_type === 'message') {
        targetLabel = `Переписка (сообщение #${row.target_id}) — контекст только в Private Messages Administration`;
      } else if (row.target_type === 'user') {
        const user = db.get('SELECT username FROM users WHERE id = ?', [row.target_id]);
        targetLabel = user ? `@${user.username}` : targetLabel;
      } else if (row.target_type === 'video') {
        const video = db.get('SELECT title FROM videos WHERE id = ?', [row.target_id]);
        targetLabel = video ? `Видео: ${video.title}` : targetLabel;
      }
      return { ...row, target_label: targetLabel };
    }),
    counts: db.all('SELECT target_type, status, COUNT(*) AS c FROM reports GROUP BY target_type, status'),
  });
});

router.post('/reports/:id/action', (req, res) => {
  const report = db.get('SELECT * FROM reports WHERE id = ?', [req.params.id]);
  if (!report) return res.status(404).json({ error: 'Жалоба не найдена.' });
  const action = text(req.body.action, 20);
  const resolution = text(req.body.resolution, 1000);
  const statusMap = { accept: 'resolved', reject: 'rejected', request_info: 'in_review', close: 'closed' };
  if (!statusMap[action]) return res.status(400).json({ error: 'Неизвестное действие по жалобе.' });
  db.run('UPDATE reports SET status = ?, resolution = ?, resolved_by = ? WHERE id = ?',
    [statusMap[action], resolution || (action === 'accept' ? 'Нарушение подтверждено' : 'Жалоба рассмотрена'), req.user.id, report.id]);
  if (report.target_type === 'message') {
    db.insert('INSERT INTO private_message_access_logs (admin_id, report_id, action, reason, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [req.user.id, report.id, `report_${action}`, resolution, JSON.stringify({ without_context: true }), now()]);
  }
  game.notify(report.reporter_id, {
    type: 'report_update', actorId: req.user.id, targetType: 'report', targetId: report.id,
    text: `Ваша жалоба #${report.id} рассмотрена: ${statusMap[action] === 'resolved' ? 'нарушение подтверждено' : 'решение принято'}.`,
  });
  perms.logAudit(req.user.id, `report.${action}`, 'report', report.id, { resolution }, req.ip);
  res.json({ ok: true });
});

/* ------------------------------- МОДЕРАЦИЯ ------------------------------- */

router.get('/moderation/:type', (req, res) => {
  const type = req.params.type;
  const q = text(req.query.q, 60).toLowerCase();
  if (type === 'users') {
    let rows = db.all('SELECT id, username, status, ban_reason, is_owner, created_at, last_login_at FROM users WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200');
    if (q) rows = rows.filter((row) => row.username.toLowerCase().includes(q));
    return res.json({
      items: rows.map((row) => ({
        ...row,
        sanctions: db.all("SELECT * FROM moderation_actions WHERE target_type = 'user' AND target_id = ? ORDER BY id DESC LIMIT 5", [row.id]),
      })),
    });
  }
  if (type === 'channels') {
    let rows = db.all('SELECT c.id, c.slug, c.name, c.owner_id, c.type, c.category, c.created_at, u.username AS owner FROM channels c LEFT JOIN users u ON u.id = c.owner_id ORDER BY c.id DESC LIMIT 200');
    if (q) rows = rows.filter((row) => `${row.name} ${row.slug}`.toLowerCase().includes(q));
    return res.json({
      items: rows.map((row) => ({
        ...row,
        sanctions: db.all("SELECT * FROM moderation_actions WHERE target_type = 'channel' AND target_id = ? ORDER BY id DESC LIMIT 5", [row.id]),
      })),
    });
  }
  if (type === 'videos') {
    let rows = db.all('SELECT v.id, v.title, v.kind, v.status, v.views, v.created_at, u.username AS author FROM videos v LEFT JOIN users u ON u.id = v.author_id ORDER BY v.id DESC LIMIT 200');
    if (q) rows = rows.filter((row) => `${row.title} ${row.author || ''}`.toLowerCase().includes(q));
    return res.json({ items: rows });
  }
  if (type === 'comments') {
    let rows = db.all('SELECT c.id, c.body, c.status, c.created_at, c.user_id, u.username FROM comments c LEFT JOIN users u ON u.id = c.user_id ORDER BY c.id DESC LIMIT 200');
    if (q) rows = rows.filter((row) => `${row.body} ${row.username || ''}`.toLowerCase().includes(q));
    return res.json({ items: rows });
  }
  return res.status(404).json({ error: 'Неизвестный раздел модерации.' });
});

router.post('/moderation/:type/:id/action', (req, res) => {
  const { type, id } = req.params;
  const action = text(req.body.action, 30);
  const reason = text(req.body.reason, 300) || 'Решение модерации';
  const days = Math.min(Math.max(int(req.body.days, 0), 0), 3650);
  const expiresAt = days ? now() + days * 24 * HOUR : null;
  if (type === 'users') {
    const user = db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден.' });
    if (action === 'block') {
      db.run("UPDATE users SET status = 'banned', ban_reason = ? WHERE id = ?", [reason, user.id]);
      const liveStreams = db.all("SELECT * FROM streams WHERE user_id = ? AND status IN ('live','paused')", [user.id]);
      liveStreams.forEach((stream) => {
        const peak = Math.max(Number(stream.peak_viewers || 0), S.viewerCount(stream.id));
        db.run("UPDATE streams SET status = 'ended', ended_at = ?, peak_viewers = ?, end_reason = ?, ended_by = ? WHERE id = ?",
          [now(), peak, 'Аккаунт заблокирован', req.user.id, stream.id]);
        db.run('UPDATE stream_viewers SET left_at = ? WHERE stream_id = ? AND left_at IS NULL', [now(), stream.id]);
        S.broadcast(stream.id, 'ended', { stream_id: stream.id, reason: 'Аккаунт заблокирован' });
      });
      db.run("UPDATE stream_permissions SET status = 'revoked', revoked_by = ?, revoked_at = ? WHERE user_id = ? AND status = 'pending'",
        [req.user.id, now(), user.id]);
      if (liveStreams.length) {
        game.notify(user.id, {
          type: 'stream_ended', actorId: req.user.id, targetType: 'user', targetId: user.id,
          text: 'Эфир завершён из-за блокировки аккаунта.',
        });
      }
    } else if (action === 'unblock') {
      db.run("UPDATE users SET status = 'active', ban_reason = NULL WHERE id = ?", [user.id]);
    } else if (!['warn', 'limit'].includes(action)) {
      return res.status(400).json({ error: 'Неизвестное действие.' });
    }
    S.logModeration(req.user.id, 'user', user.id, action, reason, expiresAt);
    game.notify(user.id, { type: 'moderation', actorId: req.user.id, targetType: 'user', targetId: user.id, text: `Решение модерации: ${reason}` });
  } else if (type === 'channels') {
    if (!['limit', 'restore', 'warn'].includes(action)) return res.status(400).json({ error: 'Неизвестное действие.' });
    S.logModeration(req.user.id, 'channel', int(id), action, reason, expiresAt);
  } else if (type === 'videos') {
    if (!['hide', 'restore'].includes(action)) return res.status(400).json({ error: 'Неизвестное действие.' });
    db.run('UPDATE videos SET status = ? WHERE id = ?', [action === 'hide' ? 'hidden' : 'published', int(id)]);
    S.logModeration(req.user.id, 'video', int(id), action, reason, expiresAt);
  } else if (type === 'comments') {
    if (!['hide', 'restore', 'delete'].includes(action)) return res.status(400).json({ error: 'Неизвестное действие.' });
    db.run('UPDATE comments SET status = ? WHERE id = ?', [action === 'delete' ? 'deleted' : action === 'hide' ? 'hidden' : 'published', int(id)]);
    S.logModeration(req.user.id, 'comment', int(id), action, reason, expiresAt);
  } else {
    return res.status(404).json({ error: 'Неизвестный раздел модерации.' });
  }
  perms.logAudit(req.user.id, `moderation.${type}.${action}`, type, int(id), { reason, days }, req.ip);
  res.json({ ok: true });
});

/* --------------------------- ЖУРНАЛ И УВЕДОМЛЕНИЯ ------------------------ */

router.get('/journal', (req, res) => {
  const limit = Math.min(Math.max(int(req.query.limit, 100), 1), 300);
  const audit = db.all(
    `SELECT a.id, a.actor_id, a.action, a.target_type, a.target_id, a.meta, a.ip, a.created_at, u.username
     FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT ?`, [limit],
  ).map((row) => ({ ...row, source: 'audit', meta: perms.safeJson(row.meta, {}) }));
  const moderation = db.all(
    `SELECT m.id, m.actor_id, m.action, m.target_type, m.target_id, m.reason, m.expires_at, m.created_at, u.username
     FROM moderation_actions m LEFT JOIN users u ON u.id = m.actor_id ORDER BY m.id DESC LIMIT ?`, [limit],
  ).map((row) => ({ ...row, source: 'moderation' }));
  const pm = db.all(
    `SELECT p.id, p.admin_id AS actor_id, p.action, p.report_id AS target_id, p.reason, p.created_at, u.username
     FROM private_message_access_logs p LEFT JOIN users u ON u.id = p.admin_id ORDER BY p.id DESC LIMIT ?`, [limit],
  ).map((row) => ({ ...row, source: 'private_messages', target_type: 'pm_report' }));
  const items = [...audit, ...moderation, ...pm].sort((a, b) => b.created_at - a.created_at).slice(0, limit);
  res.json({ items });
});

router.get('/admin-notifications', (req, res) => {
  const rows = db.all(
    `SELECT n.*, u.username AS actor FROM admin_notifications n LEFT JOIN users u ON u.id = n.user_id
     ORDER BY n.id DESC LIMIT 100`,
  );
  res.json({ items: rows, unread: rows.filter((row) => !Number(row.is_read)).length });
});

router.post('/admin-notifications/read', (req, res) => {
  if (req.body.all) db.run('UPDATE admin_notifications SET is_read = 1');
  else if (req.body.id) db.run('UPDATE admin_notifications SET is_read = 1 WHERE id = ?', [int(req.body.id)]);
  res.json({ ok: true });
});

module.exports = { router };
