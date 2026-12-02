'use strict';

/**
 * Чаты VEXO: личные и групповые.
 * Конфиденциальность: доступ к переписке имеют только участники диалога.
 * Модерация — только по обоснованной жалобе участника (без произвольного чтения OWNER).
 */

const express = require('express');
const db = require('../db');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const game = require('../lib/gamification');

const router = express.Router();

function isBlocked(a, b) {
  return !!db.get(
    'SELECT 1 AS x FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)',
    [a, b, b, a],
  );
}

function membership(conversationId, userId) {
  return db.get('SELECT * FROM conversation_members WHERE conversation_id = ? AND user_id = ?',
    [conversationId, userId]);
}

function conversationView(conv, userId) {
  const members = db.all(
    `SELECT cm.user_id, cm.role, u.username, u.avatar_url, u.points
       FROM conversation_members cm JOIN users u ON u.id = cm.user_id WHERE cm.conversation_id = ?`,
    [conv.id],
  );
  const last = db.get(
    'SELECT m.*, u.username AS sender_name FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.conversation_id = ? ORDER BY m.id DESC LIMIT 1',
    [conv.id],
  );
  const myMembership = membership(conv.id, userId);
  const unread = Number(db.get(
    "SELECT COUNT(*) AS c FROM messages WHERE conversation_id = ? AND sender_id != ? AND created_at > ? AND status != 'deleted'",
    [conv.id, userId, (myMembership && myMembership.last_read_at) || 0],
  ).c);
  return {
    id: conv.id,
    type: conv.type,
    title: conv.type === 'direct'
      ? (members.find((member) => member.user_id !== userId) || members[0] || {}).username || 'Диалог'
      : conv.title,
    avatar_url: conv.avatar_url,
    created_at: conv.created_at,
    members: members.map((member) => ({
      id: member.user_id,
      username: member.username,
      avatar_url: member.avatar_url,
      role: member.role,
      level: perms.levelFor(member.points),
      badges: perms.badgesFor(member.user_id),
    })),
    last_message: last ? {
      id: last.id,
      body: last.status === 'deleted' ? 'Сообщение удалено' : last.body,
      sender_id: last.sender_id,
      sender_name: last.sender_name,
      created_at: last.created_at,
      has_files: !!db.get('SELECT 1 AS x FROM message_files WHERE message_id = ?', [last.id]),
    } : null,
    unread,
    my_role: myMembership ? myMembership.role : null,
  };
}

router.get('/chats', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const rows = db.all(
    `SELECT c.* FROM conversations c JOIN conversation_members cm ON cm.conversation_id = c.id
      WHERE cm.user_id = ? ORDER BY COALESCE((SELECT MAX(created_at) FROM messages WHERE conversation_id = c.id), c.created_at) DESC`,
    [req.user.id],
  );
  res.json({ items: rows.map((row) => conversationView(row, req.user.id)) });
});

router.post('/chats/direct', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const target = db.get('SELECT id, username FROM users WHERE username_lower = ?',
    [String(req.body.username || '').toLowerCase()]);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'Нельзя открыть диалог с собой.' });
  if (isBlocked(req.user.id, target.id)) return res.status(403).json({ error: 'Диалог недоступен из-за блокировки.' });
  const existing = db.get(
    `SELECT c.* FROM conversations c
       JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
       JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
      WHERE c.type = 'direct' LIMIT 1`,
    [req.user.id, target.id],
  );
  if (existing) return res.json({ ok: true, conversation: conversationView(existing, req.user.id) });
  const now = Date.now();
  const id = db.insert("INSERT INTO conversations (type, title, created_by, created_at) VALUES ('direct', '', ?, ?)",
    [req.user.id, now]);
  db.run('INSERT INTO conversation_members (conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)',
    [id, req.user.id, 'owner', now]);
  db.run('INSERT INTO conversation_members (conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)',
    [id, target.id, 'member', now]);
  res.status(201).json({ ok: true, conversation: conversationView(db.get('SELECT * FROM conversations WHERE id = ?', [id]), req.user.id) });
});

router.post('/chats/groups', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const title = auth.cleanText(req.body.title, 80);
  if (title.length < 2) return res.status(400).json({ error: 'Название группы: минимум 2 символа.' });
  const usernames = Array.isArray(req.body.usernames) ? req.body.usernames.slice(0, 50) : [];
  const now = Date.now();
  const id = db.insert("INSERT INTO conversations (type, title, avatar_url, created_by, created_at) VALUES ('group', ?, ?, ?, ?)",
    [title, String(req.body.avatar_url || '') || null, req.user.id, now]);
  db.run('INSERT INTO conversation_members (conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)',
    [id, req.user.id, 'owner', now]);
  let added = 0;
  for (const username of usernames) {
    const user = db.get('SELECT id FROM users WHERE username_lower = ?', [String(username).toLowerCase()]);
    if (!user || user.id === req.user.id || isBlocked(req.user.id, user.id)) continue;
    db.run('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)',
      [id, user.id, 'member', now]);
    game.notify(user.id, { type: 'chat_invite', actorId: req.user.id, targetType: 'chat', targetId: id, text: 'пригласил вас в группу' });
    added += 1;
  }
  perms.logAudit(req.user.id, 'chat.group.create', 'conversation', id, { title, added }, req.ip);
  res.status(201).json({ ok: true, conversation: conversationView(db.get('SELECT * FROM conversations WHERE id = ?', [id]), req.user.id) });
});

router.get('/chats/:id/messages', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const conv = db.get('SELECT * FROM conversations WHERE id = ?', [Number(req.params.id)]);
  if (!conv) return res.status(404).json({ error: 'Диалог не найден.' });
  if (!membership(conv.id, req.user.id)) {
    perms.logAudit(req.user.id, 'chat.access.denied', 'conversation', conv.id, {}, req.ip);
    return res.status(403).json({ error: 'Переписка доступна только участникам диалога.' });
  }
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
  const rows = db.all(
    `SELECT m.*, u.username, u.avatar_url, u.is_owner FROM messages m JOIN users u ON u.id = m.sender_id
      WHERE m.conversation_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT 60`,
    [conv.id, before],
  ).reverse();
  res.json({
    conversation: conversationView(conv, req.user.id),
    items: rows.map((row) => ({
      id: row.id,
      body: row.status === 'deleted' ? '' : row.body,
      status: row.status,
      created_at: row.created_at,
      reply_to: row.reply_to,
      sender: {
        id: row.sender_id,
        username: row.username,
        avatar_url: row.avatar_url,
        badges: perms.badgesFor(row.sender_id),
      },
      files: db.all('SELECT id, url, name, mime, size FROM message_files WHERE message_id = ?', [row.id]),
      reactions: db.all('SELECT emoji, COUNT(*) AS c FROM message_reactions WHERE message_id = ? GROUP BY emoji', [row.id])
        .map((reaction) => ({ emoji: reaction.emoji, count: Number(reaction.c) })),
      my_reaction: (db.get('SELECT emoji FROM message_reactions WHERE message_id = ? AND user_id = ?', [row.id, req.user.id]) || {}).emoji || null,
      can_delete: row.sender_id === req.user.id || membership(conv.id, req.user.id).role === 'owner',
    })),
  });
});

router.post('/chats/:id/messages', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const conv = db.get('SELECT * FROM conversations WHERE id = ?', [Number(req.params.id)]);
  if (!conv) return res.status(404).json({ error: 'Диалог не найден.' });
  const myMembership = membership(conv.id, req.user.id);
  if (!myMembership) return res.status(403).json({ error: 'Переписка доступна только участникам диалога.' });
  const body = auth.cleanText(req.body.body, 4000);
  const files = Array.isArray(req.body.files) ? req.body.files.slice(0, 5) : [];
  const safeFiles = files
    .filter((file) => typeof file.url === 'string' && file.url.startsWith('/uploads/'))
    .map((file) => ({
      url: file.url,
      name: auth.cleanText(file.name, 120) || 'файл',
      mime: auth.cleanText(file.mime, 100) || 'application/octet-stream',
      size: Math.max(0, Number(file.size) || 0),
    }));
  if (!body && !safeFiles.length) return res.status(400).json({ error: 'Сообщение пустое.' });
  if (!game.spamAllows(`chat:${req.user.id}`, 40, 60 * 1000)) {
    return res.status(429).json({ error: 'Слишком много сообщений. Подождите немного.' });
  }
  const others = db.all('SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id != ?',
    [conv.id, req.user.id]);
  for (const other of others) {
    if (isBlocked(req.user.id, other.user_id)) {
      return res.status(403).json({ error: 'Отправка невозможна: пользователь заблокирован.' });
    }
  }
  const replyTo = req.body.reply_to ? Number(req.body.reply_to) : null;
  if (replyTo && !db.get('SELECT id FROM messages WHERE id = ? AND conversation_id = ?', [replyTo, conv.id])) {
    return res.status(400).json({ error: 'Ответ на несуществующее сообщение.' });
  }
  const now = Date.now();
  const messageId = db.insert(
    "INSERT INTO messages (conversation_id, sender_id, body, reply_to, status, created_at) VALUES (?, ?, ?, ?, 'sent', ?)",
    [conv.id, req.user.id, body, replyTo, now],
  );
  for (const file of safeFiles) {
    db.run('INSERT INTO message_files (message_id, url, name, mime, size) VALUES (?, ?, ?, ?, ?)',
      [messageId, file.url, file.name, file.mime, file.size]);
  }
  db.run('UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?',
    [now, conv.id, req.user.id]);
  for (const other of others) {
    game.notify(other.user_id, {
      type: 'message', actorId: req.user.id, targetType: 'chat', targetId: conv.id,
      text: conv.type === 'group' ? 'новое сообщение в группе' : 'новое сообщение',
    });
  }
  game.award(req.user.id, 1, 'message');
  res.status(201).json({ ok: true, id: messageId });
});

router.post('/chats/:id/read', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const conv = db.get('SELECT id FROM conversations WHERE id = ?', [Number(req.params.id)]);
  if (!conv || !membership(conv.id, req.user.id)) return res.status(403).json({ error: 'Нет доступа.' });
  db.run('UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?',
    [Date.now(), conv.id, req.user.id]);
  res.json({ ok: true });
});

router.post('/chats/messages/:id/react', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const message = db.get('SELECT * FROM messages WHERE id = ?', [Number(req.params.id)]);
  if (!message) return res.status(404).json({ error: 'Сообщение не найдено.' });
  if (!membership(message.conversation_id, req.user.id)) return res.status(403).json({ error: 'Нет доступа к переписке.' });
  const emoji = String(req.body.emoji || '❤️').slice(0, 8);
  const existing = db.get('SELECT emoji FROM message_reactions WHERE message_id = ? AND user_id = ?',
    [message.id, req.user.id]);
  if (existing && existing.emoji === emoji) {
    db.run('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?', [message.id, req.user.id]);
    return res.json({ ok: true, my_reaction: null });
  }
  db.run('INSERT OR REPLACE INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)',
    [message.id, req.user.id, emoji]);
  res.json({ ok: true, my_reaction: emoji });
});

router.delete('/chats/messages/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const message = db.get('SELECT * FROM messages WHERE id = ?', [Number(req.params.id)]);
  if (!message) return res.status(404).json({ error: 'Сообщение не найдено.' });
  const myMembership = membership(message.conversation_id, req.user.id);
  if (!myMembership) return res.status(403).json({ error: 'Нет доступа.' });
  if (message.sender_id !== req.user.id && myMembership.role !== 'owner') {
    return res.status(403).json({ error: 'Удалить можно только своё сообщение.' });
  }
  db.run("UPDATE messages SET status = 'deleted', body = '' WHERE id = ?", [message.id]);
  res.json({ ok: true });
});

router.delete('/chats/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const conv = db.get('SELECT * FROM conversations WHERE id = ?', [Number(req.params.id)]);
  if (!conv) return res.status(404).json({ error: 'Диалог не найден.' });
  const myMembership = membership(conv.id, req.user.id);
  if (!myMembership) return res.status(403).json({ error: 'Нет доступа.' });
  if (conv.type === 'group' && myMembership.role === 'owner') {
    db.run('DELETE FROM conversation_members WHERE conversation_id = ?', [conv.id]);
    db.run('DELETE FROM messages WHERE conversation_id = ?', [conv.id]);
    db.run('DELETE FROM conversations WHERE id = ?', [conv.id]);
  } else {
    db.run('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?', [conv.id, req.user.id]);
  }
  res.json({ ok: true });
});

/** Жалоба на переписку: только участник может приложить конкретное сообщение к жалобе. */
router.post('/chats/:id/report', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const conv = db.get('SELECT * FROM conversations WHERE id = ?', [Number(req.params.id)]);
  if (!conv) return res.status(404).json({ error: 'Диалог не найден.' });
  if (!membership(conv.id, req.user.id)) return res.status(403).json({ error: 'Жалоба доступна только участнику диалога.' });
  const message = req.body.message_id
    ? db.get('SELECT * FROM messages WHERE id = ? AND conversation_id = ?', [Number(req.body.message_id), conv.id])
    : null;
  const details = [
    auth.cleanText(req.body.details, 900),
    message ? `Сообщение от ${message.created_at}: ${auth.cleanText(message.body, 500)}` : '',
  ].filter(Boolean).join('\n');
  const id = db.insert(
    "INSERT INTO reports (reporter_id, target_type, target_id, reason, details, status, created_at) VALUES (?, 'message', ?, ?, ?, 'open', ?)",
    [req.user.id, message ? message.id : conv.id, auth.cleanText(req.body.reason, 40) || 'abuse', details, Date.now()],
  );
  perms.logAudit(req.user.id, 'report.message', 'conversation', conv.id, { reportId: id }, req.ip);
  res.status(201).json({ ok: true, id, message: 'Жалоба принята. Переписка не раскрывается автоматически — решение принимается по правилам платформы.' });
});

module.exports = router;
