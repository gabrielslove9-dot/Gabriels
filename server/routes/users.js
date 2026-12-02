'use strict';

/** Профили: данные, приватность, подписки, блокировки, удаление аккаунта. */

const express = require('express');
const db = require('../db');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const game = require('../lib/gamification');

const router = express.Router();

function counts(userId) {
  return {
    followers: Number(db.get('SELECT COUNT(*) AS c FROM follows WHERE following_id = ?', [userId]).c),
    following: Number(db.get('SELECT COUNT(*) AS c FROM follows WHERE follower_id = ?', [userId]).c),
    posts: Number(db.get("SELECT COUNT(*) AS c FROM posts WHERE author_id = ? AND status = 'published'", [userId]).c),
    videos: Number(db.get("SELECT COUNT(*) AS c FROM videos WHERE author_id = ? AND status = 'published'", [userId]).c),
    likes: Number(db.get(
      `SELECT (SELECT COUNT(*) FROM reactions r JOIN posts p ON p.id = r.target_id AND r.target_type = 'post' AND p.author_id = ?)
            + (SELECT COUNT(*) FROM reactions r JOIN videos v ON v.id = r.target_id AND r.target_type = 'video' AND v.author_id = ?) AS c`,
      [userId, userId],
    ).c),
  };
}

function privacyOf(user) {
  const defaults = { profilePublic: true, showFollowers: true, allowMessages: 'everyone', showSaved: false };
  return { ...defaults, ...perms.safeJson(user.privacy, {}) };
}

function isBlockedPair(a, b) {
  if (!a || !b) return { byMe: false, byThem: false };
  return {
    byMe: !!db.get('SELECT 1 AS x FROM blocks WHERE blocker_id = ? AND blocked_id = ?', [a, b]),
    byThem: !!db.get('SELECT 1 AS x FROM blocks WHERE blocker_id = ? AND blocked_id = ?', [b, a]),
  };
}

router.get('/me/saved', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const rows = db.all(
    `SELECT s.target_type, s.target_id, s.created_at FROM saves s WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 100`,
    [req.user.id],
  );
  const items = rows.map((row) => {
    if (row.target_type === 'post') {
      const post = db.get('SELECT id, title, body, media_url, created_at FROM posts WHERE id = ?', [row.target_id]);
      return post ? { kind: 'post', ...post, saved_at: row.created_at } : null;
    }
    const video = db.get('SELECT id, title, thumb_url, video_url, created_at FROM videos WHERE id = ?', [row.target_id]);
    return video ? { kind: 'video', ...video, saved_at: row.created_at } : null;
  }).filter(Boolean);
  res.json({ items });
});

router.patch('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const user = db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  const fields = [];
  const params = [];

  if (req.body.bio !== undefined) {
    fields.push('bio = ?');
    params.push(auth.cleanText(req.body.bio, 500));
  }
  for (const key of ['avatar_url', 'cover_url']) {
    if (req.body[key] !== undefined) {
      const value = String(req.body[key] || '');
      if (value && !value.startsWith('/uploads/')) {
        return res.status(400).json({ error: 'Изображение должно быть загружено через VEXO.' });
      }
      fields.push(`${key} = ?`);
      params.push(value || null);
    }
  }
  if (req.body.ads_per_hour !== undefined) {
    const value = Math.max(0, Math.min(10, Number(req.body.ads_per_hour) || 0));
    fields.push('ads_per_hour = ?');
    params.push(value);
  }
  if (req.body.privacy !== undefined) {
    const current = privacyOf(user);
    const incoming = req.body.privacy || {};
    const next = {
      profilePublic: incoming.profilePublic === undefined ? current.profilePublic : !!incoming.profilePublic,
      showFollowers: incoming.showFollowers === undefined ? current.showFollowers : !!incoming.showFollowers,
      allowMessages: ['everyone', 'followers', 'nobody'].includes(incoming.allowMessages)
        ? incoming.allowMessages : current.allowMessages,
      showSaved: incoming.showSaved === undefined ? current.showSaved : !!incoming.showSaved,
    };
    fields.push('privacy = ?');
    params.push(JSON.stringify(next));
  }
  if (!fields.length) return res.status(400).json({ error: 'Нет полей для обновления.' });
  params.push(user.id);
  db.run(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, params);
  perms.logAudit(user.id, 'user.profile_updated', 'user', user.id, { fields: fields.length }, req.ip);
  const fresh = db.get('SELECT * FROM users WHERE id = ?', [user.id]);
  res.json({ ok: true, user: perms.publicUser(fresh, { privacy: privacyOf(fresh), ads_per_hour: fresh.ads_per_hour }) });
});

router.delete('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const user = db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!auth.verifyPassword(req.body.password, user.password_hash)) {
    return res.status(401).json({ error: 'Неверный пароль.' });
  }
  if (String(req.body.confirm || '').toUpperCase() !== 'УДАЛИТЬ') {
    return res.status(400).json({ error: 'Введите слово УДАЛИТЬ для подтверждения.' });
  }
  const now = Date.now();
  const safeName = `deleted_${user.id}`;
  db.run(
    `UPDATE users SET status = 'deleted', bio = '', avatar_url = NULL, cover_url = NULL,
       username = ?, username_lower = ?, email = ?, deleted_at = ?, is_owner = 0
     WHERE id = ?`,
    [safeName, safeName, `${safeName}@deleted.vexo.local`, now, user.id],
  );
  db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
  db.run('DELETE FROM follows WHERE follower_id = ? OR following_id = ?', [user.id, user.id]);
  db.run("UPDATE posts SET status = 'deleted' WHERE author_id = ?", [user.id]);
  db.run("UPDATE videos SET status = 'deleted' WHERE author_id = ?", [user.id]);
  db.run('UPDATE user_roles SET expires_at = ? WHERE user_id = ?', [now, user.id]);
  perms.logAudit(user.id, 'user.self_deleted', 'user', user.id, { recoverable: true }, req.ip);
  auth.clearSessionCookie(res);
  res.json({ ok: true, message: 'Аккаунт удалён. Данные сохранены в архиве для возможного восстановления владельцем.' });
});

router.get('/:username', (req, res) => {
  const username = String(req.params.username || '').toLowerCase();
  const user = db.get('SELECT * FROM users WHERE username_lower = ?', [username]);
  if (!user || user.status === 'deleted') return res.status(404).json({ error: 'Профиль не найден.' });
  const viewerId = req.user ? req.user.id : null;
  const isSelf = viewerId === user.id;
  const privacy = privacyOf(user);
  const blocked = isBlockedPair(viewerId, user.id);
  const isFollowing = viewerId
    ? !!db.get('SELECT 1 AS x FROM follows WHERE follower_id = ? AND following_id = ?', [viewerId, user.id]) : false;
  const canModerate = viewerId ? perms.hasPermission(viewerId, 'content.moderate') : false;
  const canView = isSelf || privacy.profilePublic || isFollowing || canModerate;

  const stats = counts(user.id);
  const payload = {
    user: perms.publicUser(user, {
      privacy,
      stats,
      isFollowing,
      isSelf,
      blocked,
      canView,
      canMessage: isSelf ? false : canMessage(viewerId, user, privacy),
      email: isSelf ? user.email : undefined,
      email_verified: isSelf ? !!user.email_verified : undefined,
      achievements: db.all(
        `SELECT a.slug, a.name, a.description, a.icon, ua.unlocked_at
           FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id
          WHERE ua.user_id = ? ORDER BY ua.unlocked_at DESC`,
        [user.id],
      ),
      channel_count: Number(db.get('SELECT COUNT(*) AS c FROM channels WHERE owner_id = ?', [user.id]).c),
    }),
  };
  if (!canView) {
    payload.user.bio = '';
    payload.user.stats = null;
  } else {
    payload.videos = db.all(
      `SELECT v.*, (SELECT COUNT(*) FROM reactions r WHERE r.target_type='video' AND r.target_id=v.id) AS like_count
         FROM videos v WHERE v.author_id = ? AND v.status = 'published'
        ORDER BY v.created_at DESC LIMIT 12`,
      [user.id],
    );
    payload.posts = db.all(
      `SELECT p.*, (SELECT COUNT(*) FROM reactions r WHERE r.target_type='post' AND r.target_id=p.id) AS like_count,
              (SELECT COUNT(*) FROM comments c WHERE c.target_type='post' AND c.target_id=p.id AND c.status='published') AS comment_count
         FROM posts p WHERE p.author_id = ? AND p.status = 'published'
        ORDER BY p.created_at DESC LIMIT 20`,
      [user.id],
    );
    payload.channels = db.all('SELECT * FROM channels WHERE owner_id = ? ORDER BY created_at DESC', [user.id]);
  }
  if (!privacy.showFollowers && !isSelf && !canModerate) payload.followers_hidden = true;
  res.json(payload);
});

function canMessage(viewerId, target, privacy) {
  if (!viewerId) return false;
  const blocked = isBlockedPair(viewerId, target.id);
  if (blocked.byMe || blocked.byThem) return false;
  if (privacy.allowMessages === 'nobody') return false;
  if (privacy.allowMessages === 'followers') {
    return !!db.get('SELECT 1 AS x FROM follows WHERE follower_id = ? AND following_id = ?', [target.id, viewerId]);
  }
  return true;
}

function followListHandler(list) {
  return (req, res) => {
  const username = String(req.params.username || '').toLowerCase();
  const user = db.get('SELECT * FROM users WHERE username_lower = ?', [username]);
  if (!user) return res.status(404).json({ error: 'Профиль не найден.' });
  const viewerId = req.user ? req.user.id : null;
  const privacy = privacyOf(user);
  const isSelf = viewerId === user.id;
  if (!privacy.showFollowers && !isSelf && !perms.hasPermission(viewerId, 'content.moderate')) {
    return res.status(403).json({ error: 'Список подписчиков скрыт настройками приватности.' });
  }
  const rows = list === 'followers'
    ? db.all(`SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id
              WHERE f.following_id = ? AND u.status != 'deleted' ORDER BY f.created_at DESC LIMIT 200`, [user.id])
    : db.all(`SELECT u.* FROM follows f JOIN users u ON u.id = f.following_id
              WHERE f.follower_id = ? AND u.status != 'deleted' ORDER BY f.created_at DESC LIMIT 200`, [user.id]);
  res.json({ items: rows.map((row) => perms.publicUser(row)) });
  };
}

router.get('/:username/followers', followListHandler('followers'));
router.get('/:username/following', followListHandler('following'));

router.post('/:id/follow', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const targetId = Number(req.params.id);
  if (targetId === req.user.id) return res.status(400).json({ error: 'Нельзя подписаться на себя.' });
  const target = db.get("SELECT * FROM users WHERE id = ? AND status = 'active'", [targetId]);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден.' });
  const blocked = isBlockedPair(req.user.id, targetId);
  if (blocked.byMe || blocked.byThem) return res.status(403).json({ error: 'Действие недоступно из-за блокировки.' });
  const existing = db.get('SELECT 1 AS x FROM follows WHERE follower_id = ? AND following_id = ?', [req.user.id, targetId]);
  if (existing) return res.json({ ok: true, following: true, message: 'Вы уже подписаны.' });
  db.run('INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)', [req.user.id, targetId, Date.now()]);
  game.award(targetId, game.POINTS.follower_gained, 'follower_gained', { from: req.user.id });
  game.notify(targetId, { type: 'follow', actorId: req.user.id, targetType: 'user', targetId: req.user.id, text: 'подписался на вас' });
  perms.logAudit(req.user.id, 'user.follow', 'user', targetId, {}, req.ip);
  res.json({ ok: true, following: true, followers: counts(targetId).followers });
});

router.delete('/:id/follow', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const targetId = Number(req.params.id);
  db.run('DELETE FROM follows WHERE follower_id = ? AND following_id = ?', [req.user.id, targetId]);
  res.json({ ok: true, following: false, followers: counts(targetId).followers });
});

router.post('/:id/block', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const targetId = Number(req.params.id);
  if (targetId === req.user.id) return res.status(400).json({ error: 'Нельзя заблокировать себя.' });
  db.run('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)',
    [req.user.id, targetId, Date.now()]);
  db.run('DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)',
    [req.user.id, targetId, targetId, req.user.id]);
  perms.logAudit(req.user.id, 'user.block', 'user', targetId, {}, req.ip);
  res.json({ ok: true, blocked: true });
});

router.delete('/:id/block', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  db.run('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?', [req.user.id, Number(req.params.id)]);
  res.json({ ok: true, blocked: false });
});

module.exports = router;
