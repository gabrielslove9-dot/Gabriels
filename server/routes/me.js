'use strict';

/** Пользовательские данные VEXO: история просмотров, мои жалобы, мои ограничения. */

const express = require('express');
const db = require('../db');
const perms = require('../lib/perms');
const S = require('../lib/streams');

const router = express.Router();
const now = () => Date.now();
const text = (value, max = 500) => String(value == null ? '' : value).trim().slice(0, max);
const int = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

router.use((req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход в аккаунт.' });
  return next();
});

function hrefFor(type, id, title) {
  if (type === 'video') return `/watch/${id}`;
  if (type === 'stream') return `/streams/${id}`;
  if (type === 'channel') return `/channels/${id}`;
  if (type === 'user') return `/u/${encodeURIComponent(title || '')}`;
  if (type === 'post') return `/?post=${id}`;
  return '/';
}

router.get('/history', (req, res) => {
  const items = db.all('SELECT * FROM view_history WHERE user_id = ? ORDER BY id DESC LIMIT 200', [req.user.id])
    .map((row) => ({ ...row, href: hrefFor(row.target_type, row.target_id, row.title) }));
  res.json({ items });
});

router.post('/history', (req, res) => {
  const type = text(req.body.target_type, 20);
  const id = int(req.body.target_id, 0);
  if (!['video', 'stream', 'channel', 'post', 'user'].includes(type) || !id) {
    return res.status(400).json({ error: 'Некорректная запись истории.' });
  }
  db.run('DELETE FROM view_history WHERE user_id = ? AND target_type = ? AND target_id = ?', [req.user.id, type, id]);
  db.insert('INSERT INTO view_history (user_id, target_type, target_id, title, created_at) VALUES (?, ?, ?, ?, ?)',
    [req.user.id, type, id, text(req.body.title, 200), now()]);
  db.run('DELETE FROM view_history WHERE user_id = ? AND id NOT IN (SELECT id FROM view_history WHERE user_id = ? ORDER BY id DESC LIMIT 300)',
    [req.user.id, req.user.id]);
  res.status(201).json({ ok: true });
});

router.delete('/history', (req, res) => {
  if (req.body && req.body.id) db.run('DELETE FROM view_history WHERE id = ? AND user_id = ?', [int(req.body.id), req.user.id]);
  else db.run('DELETE FROM view_history WHERE user_id = ?', [req.user.id]);
  res.json({ ok: true });
});

function reportLabel(row) {
  if (row.target_type === 'stream') {
    const stream = db.get('SELECT title FROM streams WHERE id = ?', [row.target_id]);
    return stream ? `Эфир: ${stream.title}` : `Эфир #${row.target_id}`;
  }
  if (row.target_type === 'video') {
    const video = db.get('SELECT title FROM videos WHERE id = ?', [row.target_id]);
    return video ? `Видео: ${video.title}` : `Видео #${row.target_id}`;
  }
  if (row.target_type === 'user') {
    const user = db.get('SELECT username FROM users WHERE id = ?', [row.target_id]);
    return user ? `@${user.username}` : `Пользователь #${row.target_id}`;
  }
  if (row.target_type === 'channel') {
    const channel = db.get('SELECT name FROM channels WHERE id = ?', [row.target_id]);
    return channel ? `Канал: ${channel.name}` : `Канал #${row.target_id}`;
  }
  if (row.target_type === 'message') return 'Личное сообщение (контекст проверяется по правилам)';
  return `#${row.target_id}`;
}

router.get('/reports', (req, res) => {
  const items = db.all('SELECT * FROM reports WHERE reporter_id = ? ORDER BY id DESC LIMIT 100', [req.user.id])
    .map((row) => ({ ...row, target_label: reportLabel(row) }));
  res.json({ items });
});

router.post('/report', (req, res) => {
  const type = text(req.body.target_type, 20);
  const reason = text(req.body.reason, 300);
  const details = text(req.body.details, 1000);
  if (!['user', 'channel', 'video', 'comment', 'message', 'stream', 'post'].includes(type)) {
    return res.status(400).json({ error: 'Выберите категорию жалобы.' });
  }
  if (reason.length < 5) return res.status(400).json({ error: 'Опишите причину жалобы (не менее 5 символов).' });
  let targetId = int(req.body.target_id, 0);
  if (type === 'user' && !targetId && req.body.username) {
    const user = db.get('SELECT id FROM users WHERE LOWER(username) = ?', [text(req.body.username, 40).replace(/^@/, '').toLowerCase()]);
    if (!user) return res.status(404).json({ error: 'Пользователь с таким никнеймом не найден.' });
    targetId = user.id;
  }
  if (!targetId) return res.status(400).json({ error: 'Укажите объект жалобы.' });
  if (type === 'user' && Number(targetId) === Number(req.user.id)) {
    return res.status(400).json({ error: 'Нельзя пожаловаться на самого себя.' });
  }
  const duplicate = db.get(
    "SELECT id FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status IN ('open','in_review')",
    [req.user.id, type, targetId],
  );
  if (duplicate) return res.status(409).json({ error: 'Жалоба на этот объект уже рассматривается.' });
  const id = db.insert(
    "INSERT INTO reports (reporter_id, target_type, target_id, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)",
    [req.user.id, type, targetId, reason, details, now()],
  );
  S.notifyAdmins({
    type: 'report',
    title: `Новая жалоба #${id} (${type})`,
    body: reason,
    targetType: 'report',
    targetId: id,
  });
  perms.logAudit(req.user.id, 'report.created', 'report', id, { target: type }, req.ip);
  res.status(201).json({ ok: true, id });
});

router.get('/sanctions', (req, res) => {
  const items = db.all(
    "SELECT * FROM moderation_actions WHERE target_type = 'user' AND target_id = ? ORDER BY id DESC LIMIT 50",
    [req.user.id],
  );
  const account = db.get('SELECT status, ban_reason FROM users WHERE id = ?', [req.user.id]);
  res.json({ items, account });
});

router.get('/rules-status', (req, res) => {
  const latest = db.get("SELECT MAX(updated_at) AS at FROM rules WHERE status = 'published'");
  const seen = db.get('SELECT rules_seen_at FROM users WHERE id = ?', [req.user.id]);
  res.json({
    updated_at: latest ? latest.at : 0,
    seen_at: seen ? seen.rules_seen_at : 0,
    unread: Boolean(latest && latest.at && Number(seen ? seen.rules_seen_at || 0 : 0) < Number(latest.at)),
  });
});

module.exports = router;
