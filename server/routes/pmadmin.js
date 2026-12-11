'use strict';

/**
 * VEXO — Private Messages Administration.
 * Доступ только OWNER и DEVELOPER, с повторной авторизацией паролем,
 * обязательной причиной просмотра и полным журналом доступа.
 * Контекст переписки выдаётся только по конкретной жалобе, не по произвольному ID.
 */

const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const game = require('../lib/gamification');

const router = express.Router();

const now = () => Date.now();
const text = (value, max = 500) => String(value == null ? '' : value).trim().slice(0, max);
const int = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const TOKEN_TTL = 15 * 60 * 1000;
const tokens = new Map();

function isPmAdmin(userId) {
  if (!userId) return false;
  if (perms.isOwner(userId)) return true;
  return perms.activeRoles(userId).some((role) => role.slug === 'developer');
}

function requirePmRole(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход в аккаунт.' });
  if (!isPmAdmin(req.user.id)) {
    perms.logAudit(req.user.id, 'pm.denied', 'private_messages', null, { path: req.path }, req.ip);
    return res.status(403).json({ error: 'Доступ только для OWNER и DEVELOPER.' });
  }
  return next();
}

function requireReauth(req, res, next) {
  const token = String(req.get('x-pm-token') || '');
  const entry = token ? tokens.get(token) : null;
  if (!entry || entry.userId !== Number(req.user.id) || entry.expires < now()) {
    if (token) tokens.delete(token);
    return res.status(428).json({ error: 'Требуется повторная авторизация паролем.', reauth: true });
  }
  return next();
}

function logAccess(adminId, reportId, conversationId, action, reason, meta = {}) {
  return db.insert(
    'INSERT INTO private_message_access_logs (admin_id, report_id, conversation_id, action, reason, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [adminId, reportId || null, conversationId || null, action, reason || '', JSON.stringify(meta), now()],
  );
}

function reportRow(id) {
  return db.get('SELECT * FROM reports WHERE id = ? AND target_type = ?', [id, 'message']);
}

function conversationForReport(report) {
  const message = db.get('SELECT * FROM messages WHERE id = ?', [report.target_id]);
  if (!message) return { message: null, conversation: null, members: [] };
  const conversation = db.get('SELECT * FROM conversations WHERE id = ?', [message.conversation_id]);
  const members = db.all(
    'SELECT u.id, u.username, u.avatar_url, cm.role FROM conversation_members cm JOIN users u ON u.id = cm.user_id WHERE cm.conversation_id = ?',
    [message.conversation_id],
  );
  return { message, conversation, members };
}

router.use(requirePmRole);

router.get('/', (req, res) => {
  const counts = db.all("SELECT status, COUNT(*) AS c FROM reports WHERE target_type = 'message' GROUP BY status");
  res.json({
    role: perms.isOwner(req.user.id) ? 'owner' : 'developer',
    reauth_required: true,
    counts,
    open: Number((counts.find((row) => row.status === 'open') || {}).c || 0),
  });
});

router.post('/reauth', (req, res) => {
  const user = db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!user || !auth.verifyPassword(req.body.password || '', user.password_hash)) {
    perms.logAudit(req.user.id, 'pm.reauth_failed', 'private_messages', null, {}, req.ip);
    return res.status(401).json({ error: 'Неверный пароль.' });
  }
  const token = crypto.randomBytes(24).toString('hex');
  tokens.set(token, { userId: Number(req.user.id), expires: now() + TOKEN_TTL });
  logAccess(req.user.id, null, null, 'reauth', 'Повторная авторизация перед доступом к разделу', {});
  perms.logAudit(req.user.id, 'pm.reauth', 'private_messages', null, {}, req.ip);
  res.json({ ok: true, token, expires_in: TOKEN_TTL });
});

router.get('/reports', requireReauth, (req, res) => {
  const status = text(req.query.status, 20);
  let rows = db.all(
    `SELECT r.*, u.username AS reporter FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
     WHERE r.target_type = 'message' ORDER BY r.id DESC LIMIT 200`,
  );
  if (status) rows = rows.filter((row) => row.status === status);
  res.json({
    items: rows.map((row) => {
      const { message, conversation, members } = conversationForReport(row);
      return {
        ...row,
        conversation_id: conversation ? conversation.id : null,
        conversation_title: conversation ? conversation.title || 'Личный диалог' : 'Диалог удалён',
        message_at: message ? message.created_at : null,
        participants: members.map((member) => member.username),
      };
    }),
  });
});

router.post('/reports/:id/access', requireReauth, (req, res) => {
  const report = reportRow(req.params.id);
  if (!report) return res.status(404).json({ error: 'Жалоба на переписку не найдена.' });
  const reason = text(req.body.reason, 500);
  if (reason.length < 10) {
    return res.status(400).json({ error: 'Опишите причину просмотра (не менее 10 символов) — она попадёт в журнал.' });
  }
  const { message, conversation, members } = conversationForReport(report);
  if (!message || !conversation) return res.status(404).json({ error: 'Сообщение или диалог удалены.' });
  const context = db.all(
    `SELECT m.id, m.sender_id, m.body, m.created_at, m.status, u.username
     FROM messages m LEFT JOIN users u ON u.id = m.sender_id
     WHERE m.conversation_id = ? ORDER BY m.id DESC LIMIT 60`,
    [conversation.id],
  ).reverse();
  const logId = logAccess(req.user.id, report.id, conversation.id, 'context_viewed', reason, {
    message_id: report.target_id,
    returned: context.length,
  });
  db.run("UPDATE reports SET status = 'in_review' WHERE id = ? AND status = 'open'", [report.id]);
  perms.logAudit(req.user.id, 'pm.context_viewed', 'conversation', conversation.id, { report: report.id, reason }, req.ip);
  res.json({
    report,
    conversation: { id: conversation.id, type: conversation.type, title: conversation.title },
    members,
    messages: context,
    log_id: logId,
    reason,
    notice: 'Доступ записан в журнал. Просмотр возможен только в рамках этой жалобы.',
  });
});

router.post('/reports/:id/action', requireReauth, (req, res) => {
  const report = reportRow(req.params.id);
  if (!report) return res.status(404).json({ error: 'Жалоба на переписку не найдена.' });
  const action = text(req.body.action, 20);
  const resolution = text(req.body.resolution, 1000) || 'Решение по жалобе';
  const statusMap = { accept: 'resolved', reject: 'rejected', request_info: 'in_review', forward: 'in_review', close: 'closed' };
  if (!statusMap[action]) return res.status(400).json({ error: 'Неизвестное решение.' });
  const measureType = text(req.body.measure_type, 20);
  const days = Math.min(Math.max(int(req.body.days, 0), 0), 3650);
  let measured = null;
  const { message } = conversationForReport(report);
  const targetUser = message ? Number(message.sender_id) : null;
  if (measureType && targetUser) {
    const expiresAt = days ? now() + days * 86400000 : null;
    if (measureType === 'block') {
      db.run("UPDATE users SET status = 'banned', ban_reason = ? WHERE id = ?", [resolution, targetUser]);
    }
    db.insert('INSERT INTO moderation_actions (actor_id, target_type, target_id, action, reason, expires_at, created_at) VALUES (?, \'user\', ?, ?, ?, ?, ?)',
      [req.user.id, targetUser, measureType, resolution, expiresAt, now()]);
    game.notify(targetUser, {
      type: 'moderation', actorId: req.user.id, targetType: 'user', targetId: targetUser,
      text: `Решение по жалобе на переписку: ${resolution}`,
    });
    measured = { user_id: targetUser, action: measureType, days };
  }
  db.run('UPDATE reports SET status = ?, resolution = ?, resolved_by = ? WHERE id = ?', [statusMap[action], resolution, req.user.id, report.id]);
  logAccess(req.user.id, report.id, message ? message.conversation_id : null, `report_${action}`, resolution, { measure: measured });
  game.notify(report.reporter_id, {
    type: 'report_update', actorId: req.user.id, targetType: 'report', targetId: report.id,
    text: `Жалоба на переписку #${report.id} рассмотрена: ${statusMap[action] === 'resolved' ? 'нарушение подтверждено' : 'решение принято'}.`,
  });
  perms.logAudit(req.user.id, `pm.report_${action}`, 'report', report.id, { resolution, measure: measured }, req.ip);
  res.json({ ok: true, measured });
});

router.get('/logs', requireReauth, (req, res) => {
  const onlyMine = !perms.isOwner(req.user.id);
  const rows = db.all(
    `SELECT p.*, u.username AS admin, r.reporter_id
     FROM private_message_access_logs p LEFT JOIN users u ON u.id = p.admin_id
     LEFT JOIN reports r ON r.id = p.report_id
     ORDER BY p.id DESC LIMIT 300`,
  ).filter((row) => (onlyMine ? Number(row.admin_id) === Number(req.user.id) : true));
  res.json({ items: rows, immutable: true });
});

router.post('/logout', (req, res) => {
  const token = String(req.get('x-pm-token') || '');
  if (token) tokens.delete(token);
  res.json({ ok: true });
});

module.exports = { router, isPmAdmin };
