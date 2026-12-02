'use strict';

/** Каналы: создание, подписчики, администраторы, публикации и видео канала. */

const express = require('express');
const db = require('../db');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const game = require('../lib/gamification');

const router = express.Router();

const CHANNEL_ROLES = ['owner', 'admin', 'editor', 'moderator', 'subscriber'];

function slugify(name) {
  const base = String(name).toLowerCase()
    .replace(/[^a-zа-я0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || `channel-${Date.now().toString(36)}`;
}

function uniqueSlug(name) {
  let slug = slugify(name);
  let attempt = 0;
  while (db.get('SELECT id FROM channels WHERE slug = ?', [slug])) {
    attempt += 1;
    slug = `${slugify(name)}-${attempt}`;
  }
  return slug;
}

function channelRole(channelId, userId) {
  if (!userId) return null;
  const row = db.get('SELECT role FROM channel_members WHERE channel_id = ? AND user_id = ?', [channelId, userId]);
  return row ? row.role : null;
}

function canManage(channelId, userId) {
  if (!userId) return false;
  const role = channelRole(channelId, userId);
  if (role && ['owner', 'admin'].includes(role)) return true;
  return perms.hasPermission(userId, 'channels.manage');
}

function channelView(channel, viewerId) {
  const owner = db.get('SELECT id, username, avatar_url, points FROM users WHERE id = ?', [channel.owner_id]);
  return {
    ...channel,
    owner: owner ? {
      id: owner.id,
      username: owner.username,
      avatar_url: owner.avatar_url,
      badges: perms.badgesFor(owner.id),
      level: perms.levelFor(owner.points),
    } : null,
    subscribers: Number(db.get(
      "SELECT COUNT(*) AS c FROM channel_members WHERE channel_id = ? AND role = 'subscriber'",
      [channel.id],
    ).c),
    members_total: Number(db.get('SELECT COUNT(*) AS c FROM channel_members WHERE channel_id = ?', [channel.id]).c),
    my_role: channelRole(channel.id, viewerId),
    can_manage: canManage(channel.id, viewerId),
  };
}

router.get('/channels', (req, res) => {
  const viewerId = req.user ? req.user.id : null;
  const filters = [];
  const params = [];
  if (req.query.type) {
    filters.push('type = ?');
    params.push(String(req.query.type));
  }
  if (req.query.q) {
    filters.push('(lower(name) LIKE ? OR lower(description) LIKE ?)');
    params.push(`%${String(req.query.q).toLowerCase()}%`, `%${String(req.query.q).toLowerCase()}%`);
  }
  if (req.query.mine && viewerId) {
    filters.push('id IN (SELECT channel_id FROM channel_members WHERE user_id = ? AND role != \'subscriber\')');
    params.push(viewerId);
  }
  const rows = db.all(
    `SELECT * FROM channels ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 60`,
    params,
  );
  res.json({ items: rows.map((row) => channelView(row, viewerId)) });
});

router.get('/channels/:id', (req, res) => {
  const viewerId = req.user ? req.user.id : null;
  const key = req.params.id;
  const channel = /^\d+$/.test(key)
    ? db.get('SELECT * FROM channels WHERE id = ?', [Number(key)])
    : db.get('SELECT * FROM channels WHERE slug = ?', [String(key)]);
  if (!channel) return res.status(404).json({ error: 'Канал не найден.' });
  const posts = db.all(
    "SELECT * FROM posts WHERE channel_id = ? AND status = 'published' ORDER BY created_at DESC LIMIT 30",
    [channel.id],
  );
  const videos = db.all(
    "SELECT * FROM videos WHERE channel_id = ? AND status = 'published' ORDER BY created_at DESC LIMIT 30",
    [channel.id],
  );
  const members = db.all(
    `SELECT cm.user_id, cm.role, cm.created_at, u.username, u.avatar_url, u.points, u.is_owner
       FROM channel_members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.channel_id = ? ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END
      LIMIT 100`,
    [channel.id],
  );
  res.json({
    channel: channelView(channel, viewerId),
    posts: posts.map((post) => require('./content').enrichPost(post, viewerId)),
    videos: videos.map((video) => require('./content').enrichVideo(video, viewerId)),
    members: members.map((member) => ({
      id: member.user_id,
      username: member.username,
      avatar_url: member.avatar_url,
      role: member.role,
      joined_at: member.created_at,
      level: perms.levelFor(member.points),
      badges: perms.badgesFor(member.user_id),
    })),
  });
});

router.post('/channels', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const name = auth.cleanText(req.body.name, 80);
  if (name.length < 2) return res.status(400).json({ error: 'Название канала: минимум 2 символа.' });
  const type = ['blog', 'news', 'music', 'brand', 'community'].includes(req.body.type) ? req.body.type : 'blog';
  if (type === 'news' && !perms.hasPermission(req.user.id, 'news.create') && !perms.isOwner(req.user.id)) {
    return res.status(403).json({ error: 'Новостной канал может создать автор новостей или владелец.' });
  }
  const owned = Number(db.get('SELECT COUNT(*) AS c FROM channels WHERE owner_id = ?', [req.user.id]).c);
  const limit = perms.isOwner(req.user.id) ? 100 : 10;
  if (owned >= limit) return res.status(429).json({ error: `Максимум ${limit} каналов на аккаунт.` });
  const now = Date.now();
  const id = db.insert(
    `INSERT INTO channels (slug, name, description, avatar_url, cover_url, owner_id, type, category, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [uniqueSlug(name), name, auth.cleanText(req.body.description, 500),
      String(req.body.avatar_url || '') || null, String(req.body.cover_url || '') || null,
      req.user.id, type, auth.cleanText(req.body.category, 40) || 'general', now],
  );
  db.run("INSERT INTO channel_members (channel_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)",
    [id, req.user.id, now]);
  game.award(req.user.id, game.POINTS.channel_created, 'channel_created', { channelId: id });
  perms.logAudit(req.user.id, 'channel.create', 'channel', id, { name, type }, req.ip);
  res.status(201).json({ ok: true, channel: channelView(db.get('SELECT * FROM channels WHERE id = ?', [id]), req.user.id) });
});

router.patch('/channels/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const channel = db.get('SELECT * FROM channels WHERE id = ?', [Number(req.params.id)]);
  if (!channel) return res.status(404).json({ error: 'Канал не найден.' });
  if (!canManage(channel.id, req.user.id)) return res.status(403).json({ error: 'Нет прав управления каналом.' });
  const name = req.body.name !== undefined ? auth.cleanText(req.body.name, 80) : channel.name;
  const description = req.body.description !== undefined ? auth.cleanText(req.body.description, 500) : channel.description;
  const avatar = req.body.avatar_url !== undefined ? (String(req.body.avatar_url || '') || null) : channel.avatar_url;
  const cover = req.body.cover_url !== undefined ? (String(req.body.cover_url || '') || null) : channel.cover_url;
  db.run('UPDATE channels SET name = ?, description = ?, avatar_url = ?, cover_url = ? WHERE id = ?',
    [name, description, avatar, cover, channel.id]);
  perms.logAudit(req.user.id, 'channel.update', 'channel', channel.id, { name }, req.ip);
  res.json({ ok: true, channel: channelView(db.get('SELECT * FROM channels WHERE id = ?', [channel.id]), req.user.id) });
});

router.delete('/channels/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const channel = db.get('SELECT * FROM channels WHERE id = ?', [Number(req.params.id)]);
  if (!channel) return res.status(404).json({ error: 'Канал не найден.' });
  if (channel.owner_id !== req.user.id && !perms.hasPermission(req.user.id, 'channels.manage')) {
    return res.status(403).json({ error: 'Нет прав на удаление канала.' });
  }
  db.run('DELETE FROM channel_members WHERE channel_id = ?', [channel.id]);
  db.run('DELETE FROM channels WHERE id = ?', [channel.id]);
  perms.logAudit(req.user.id, 'channel.delete', 'channel', channel.id, { name: channel.name }, req.ip);
  res.json({ ok: true });
});

router.post('/channels/:id/subscribe', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const channel = db.get('SELECT * FROM channels WHERE id = ?', [Number(req.params.id)]);
  if (!channel) return res.status(404).json({ error: 'Канал не найден.' });
  const existing = db.get('SELECT role FROM channel_members WHERE channel_id = ? AND user_id = ?',
    [channel.id, req.user.id]);
  if (existing && existing.role !== 'subscriber') {
    return res.status(400).json({ error: 'Вы участник команды канала.' });
  }
  if (existing) {
    db.run('DELETE FROM channel_members WHERE channel_id = ? AND user_id = ?', [channel.id, req.user.id]);
    return res.json({ ok: true, subscribed: false });
  }
  db.run("INSERT INTO channel_members (channel_id, user_id, role, created_at) VALUES (?, ?, 'subscriber', ?)",
    [channel.id, req.user.id, Date.now()]);
  if (channel.owner_id !== req.user.id) {
    game.notify(channel.owner_id, {
      type: 'channel_subscriber', actorId: req.user.id, targetType: 'channel', targetId: channel.id,
      text: 'новый подписчик канала',
    });
    game.award(req.user.id, 2, 'channel_subscribe');
  }
  res.json({ ok: true, subscribed: true });
});

router.get('/channels/:id/members', (req, res) => {
  const channel = db.get('SELECT * FROM channels WHERE id = ?', [Number(req.params.id)]);
  if (!channel) return res.status(404).json({ error: 'Канал не найден.' });
  const rows = db.all(
    `SELECT cm.user_id, cm.role, cm.created_at, u.username, u.avatar_url, u.points
       FROM channel_members cm JOIN users u ON u.id = cm.user_id WHERE cm.channel_id = ?`,
    [channel.id],
  );
  res.json({
    items: rows.map((row) => ({
      id: row.user_id,
      username: row.username,
      avatar_url: row.avatar_url,
      role: row.role,
      joined_at: row.created_at,
      badges: perms.badgesFor(row.user_id),
    })),
    my_role: channelRole(channel.id, req.user ? req.user.id : null),
    can_manage: canManage(channel.id, req.user ? req.user.id : null),
  });
});

router.post('/channels/:id/members', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const channel = db.get('SELECT * FROM channels WHERE id = ?', [Number(req.params.id)]);
  if (!channel) return res.status(404).json({ error: 'Канал не найден.' });
  if (!canManage(channel.id, req.user.id)) return res.status(403).json({ error: 'Нет прав управления участниками.' });
  const role = CHANNEL_ROLES.includes(req.body.role) && req.body.role !== 'owner' ? req.body.role : 'subscriber';
  const target = db.get('SELECT id, username FROM users WHERE username_lower = ?',
    [String(req.body.username || '').toLowerCase()]);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден.' });
  if (target.id === channel.owner_id) return res.status(400).json({ error: 'Владелец канала уже назначен.' });
  const existing = db.get('SELECT role FROM channel_members WHERE channel_id = ? AND user_id = ?',
    [channel.id, target.id]);
  if (existing) {
    db.run('UPDATE channel_members SET role = ? WHERE channel_id = ? AND user_id = ?', [role, channel.id, target.id]);
  } else {
    db.run('INSERT INTO channel_members (channel_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      [channel.id, target.id, role, Date.now()]);
  }
  game.notify(target.id, {
    type: 'channel_role', actorId: req.user.id, targetType: 'channel', targetId: channel.id,
    text: `вам назначена роль ${role} в канале`,
  });
  perms.logAudit(req.user.id, 'channel.member.set', 'channel', channel.id, { userId: target.id, role }, req.ip);
  res.json({ ok: true });
});

router.delete('/channels/:id/members/:userId', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const channel = db.get('SELECT * FROM channels WHERE id = ?', [Number(req.params.id)]);
  if (!channel) return res.status(404).json({ error: 'Канал не найден.' });
  const targetId = Number(req.params.userId);
  if (targetId === channel.owner_id) return res.status(400).json({ error: 'Нельзя удалить владельца канала.' });
  if (targetId !== req.user.id && !canManage(channel.id, req.user.id)) {
    return res.status(403).json({ error: 'Нет прав.' });
  }
  db.run('DELETE FROM channel_members WHERE channel_id = ? AND user_id = ?', [channel.id, targetId]);
  perms.logAudit(req.user.id, 'channel.member.remove', 'channel', channel.id, { userId: targetId }, req.ip);
  res.json({ ok: true });
});

module.exports = router;
