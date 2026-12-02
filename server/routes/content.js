'use strict';

/** Контент: посты, видео и shorts, ленты, комментарии, реакции, сохранения, поиск, новости. */

const express = require('express');
const db = require('../db');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const game = require('../lib/gamification');

const router = express.Router();

const HASHTAG_RE = /#([\p{L}\p{N}_]{2,40})/gu;
const SPAM_WINDOW = 5 * 60 * 1000;
const spam = new Map();

function spamGuard(key, max) {
  const now = Date.now();
  const entry = spam.get(key);
  if (!entry || entry.reset < now) {
    spam.set(key, { count: 1, reset: now + SPAM_WINDOW });
    return true;
  }
  entry.count += 1;
  return entry.count <= max;
}

function extractHashtags(...texts) {
  const tags = new Set();
  for (const text of texts) {
    if (!text) continue;
    for (const match of String(text).matchAll(HASHTAG_RE)) tags.add(match[1].toLowerCase());
  }
  return Array.from(tags).slice(0, 20);
}

function parseTags(value) {
  const list = perms.safeJson(value, []);
  return Array.isArray(list) ? list : [];
}

function authorOf(userId) {
  const user = db.get('SELECT id, username, avatar_url, is_owner, points, status FROM users WHERE id = ?', [userId]);
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    avatar_url: user.avatar_url,
    is_owner: !!Number(user.is_owner),
    level: perms.levelFor(user.points),
    badges: perms.badgesFor(user.id),
    roles: perms.activeRoles(user.id).map((role) => ({ slug: role.slug, name: role.name, color: role.color })),
  };
}

function reactionCounts(targetType, targetId) {
  const rows = db.all(
    'SELECT type, COUNT(*) AS c FROM reactions WHERE target_type = ? AND target_id = ? GROUP BY type',
    [targetType, targetId],
  );
  const counts = { like: 0, love: 0, fire: 0, wow: 0, sad: 0 };
  let total = 0;
  for (const row of rows) {
    counts[row.type] = Number(row.c);
    total += Number(row.c);
  }
  return { counts, total };
}

function enrichPost(post, viewerId) {
  const { counts, total } = reactionCounts('post', post.id);
  const comments = Number(db.get(
    "SELECT COUNT(*) AS c FROM comments WHERE target_type = 'post' AND target_id = ? AND status = 'published'",
    [post.id],
  ).c);
  const reposts = Number(db.get("SELECT COUNT(*) AS c FROM reposts WHERE target_type = 'post' AND target_id = ?", [post.id]).c);
  return {
    kind: 'post',
    id: post.id,
    type: post.type,
    title: post.title,
    body: post.body,
    media_url: post.media_url,
    media_type: post.media_type,
    hashtags: parseTags(post.hashtags),
    category: post.category,
    channel_id: post.channel_id,
    channel_name: post.channel_id
      ? (db.get('SELECT name FROM channels WHERE id = ?', [post.channel_id]) || {}).name : null,
    is_ad: !!post.is_ad,
    ad_id: post.ad_id,
    pinned: !!post.pinned,
    status: post.status,
    created_at: post.created_at,
    author: authorOf(post.author_id),
    reactions: counts,
    reaction_total: total,
    comment_count: comments,
    repost_count: reposts,
    my_reaction: viewerId
      ? (db.get("SELECT type FROM reactions WHERE user_id = ? AND target_type = 'post' AND target_id = ?", [viewerId, post.id]) || {}).type || null
      : null,
    saved: viewerId ? !!db.get('SELECT 1 AS x FROM saves WHERE user_id = ? AND target_type = ? AND target_id = ?', [viewerId, 'post', post.id]) : false,
    reposted: viewerId ? !!db.get('SELECT 1 AS x FROM reposts WHERE user_id = ? AND target_type = ? AND target_id = ?', [viewerId, 'post', post.id]) : false,
  };
}

function enrichVideo(video, viewerId) {
  const { counts, total } = reactionCounts('video', video.id);
  const comments = Number(db.get(
    "SELECT COUNT(*) AS c FROM comments WHERE target_type = 'video' AND target_id = ? AND status = 'published'",
    [video.id],
  ).c);
  const music = video.music_id ? db.get('SELECT id, title, artist, url FROM music_tracks WHERE id = ?', [video.music_id]) : null;
  return {
    kind: 'video',
    id: video.id,
    title: video.title,
    description: video.description,
    video_url: video.video_url,
    thumb_url: video.thumb_url,
    duration: video.duration,
    video_kind: video.kind,
    hashtags: parseTags(video.hashtags),
    trim_start: video.trim_start,
    trim_end: video.trim_end,
    views: video.views,
    status: video.status,
    channel_id: video.channel_id,
    channel_name: video.channel_id
      ? (db.get('SELECT name FROM channels WHERE id = ?', [video.channel_id]) || {}).name : null,
    music,
    created_at: video.created_at,
    author: authorOf(video.author_id),
    reactions: counts,
    reaction_total: total,
    comment_count: comments,
    my_reaction: viewerId
      ? (db.get("SELECT type FROM reactions WHERE user_id = ? AND target_type = 'video' AND target_id = ?", [viewerId, video.id]) || {}).type || null
      : null,
    saved: viewerId ? !!db.get('SELECT 1 AS x FROM saves WHERE user_id = ? AND target_type = ? AND target_id = ?', [viewerId, 'video', video.id]) : false,
  };
}

function blockedIds(viewerId) {
  if (!viewerId) return [];
  const rows = db.all('SELECT blocked_id AS id FROM blocks WHERE blocker_id = ? UNION SELECT blocker_id AS id FROM blocks WHERE blocked_id = ?',
    [viewerId, viewerId]);
  return rows.map((row) => Number(row.id));
}

/* ---------------------------------- лента -------------------------------- */

function fetchPosts({ where = '', params = [], limit = 20, offset = 0, order = 'p.created_at DESC' } = {}) {
  return db.all(
    `SELECT p.* FROM posts p JOIN users u ON u.id = p.author_id
      WHERE p.status = 'published' AND u.status != 'deleted' ${where ? `AND ${where}` : ''}
      ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
}

function fetchVideos({ where = '', params = [], limit = 20, offset = 0, order = 'v.created_at DESC' } = {}) {
  return db.all(
    `SELECT v.* FROM videos v JOIN users u ON u.id = v.author_id
      WHERE v.status = 'published' AND u.status != 'deleted' ${where ? `AND ${where}` : ''}
      ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
}

function activeAds(limit = 6) {
  const now = Date.now();
  return db.all(
    `SELECT a.*, u.username AS advertiser_username FROM ads a JOIN users u ON u.id = a.advertiser_id
      WHERE a.status = 'active' AND (a.starts_at IS NULL OR a.starts_at <= ?) AND (a.ends_at IS NULL OR a.ends_at > ?)
      ORDER BY CASE a.type WHEN 'official' THEN 0 ELSE 1 END, a.created_at DESC LIMIT ?`,
    [now, now, limit],
  );
}

function adItem(ad, viewerId) {
  if (viewerId) {
    db.run('INSERT INTO ad_events (ad_id, type, user_id, created_at) VALUES (?, ?, ?, ?)',
      [ad.id, 'impression', viewerId, Date.now()]);
  }
  return {
    kind: 'ad',
    id: `ad-${ad.id}`,
    ad_id: ad.id,
    ad_type: ad.type,
    title: ad.title,
    body: ad.body,
    media_url: ad.media_url,
    target_url: ad.target_url,
    target_id: ad.target_id,
    label: ad.type === 'official' ? 'Официально VEXO' : 'Реклама',
    advertiser: ad.advertiser_username,
  };
}

router.get('/feed', (req, res) => {
  const viewerId = req.user ? req.user.id : null;
  const tab = String(req.query.tab || 'home');
  const limit = Math.min(40, Math.max(5, Number(req.query.limit) || 20));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const hidden = blockedIds(viewerId);
  const blockSql = hidden.length ? `p.author_id NOT IN (${hidden.map(() => '?').join(',')})` : '';
  const vBlockSql = hidden.length ? `v.author_id NOT IN (${hidden.map(() => '?').join(',')})` : '';

  let posts = [];
  let videos = [];

  if (tab === 'news') {
    posts = fetchPosts({
      where: ["p.type = 'news'", blockSql].filter(Boolean).join(' AND '),
      params: hidden, limit, offset,
    });
  } else if (tab === 'following') {
    if (!viewerId) return res.json({ items: [], requiresAuth: true });
    const followWhere = `(p.author_id IN (SELECT following_id FROM follows WHERE follower_id = ?)
      OR p.channel_id IN (SELECT channel_id FROM channel_members WHERE user_id = ?))`;
    posts = fetchPosts({
      where: [followWhere, blockSql].filter(Boolean).join(' AND '),
      params: [viewerId, viewerId, ...hidden], limit, offset,
    });
    videos = fetchVideos({
      where: [`(v.author_id IN (SELECT following_id FROM follows WHERE follower_id = ?))`, "v.kind = 'long'", vBlockSql].filter(Boolean).join(' AND '),
      params: [viewerId, ...hidden], limit, offset,
    });
  } else if (tab === 'popular') {
    const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
    posts = fetchPosts({
      where: ['p.created_at > ?', blockSql].filter(Boolean).join(' AND '),
      params: [since, ...hidden], limit, offset,
      order: `(SELECT COUNT(*) FROM reactions r WHERE r.target_type='post' AND r.target_id=p.id) * 3
        + (SELECT COUNT(*) FROM comments c WHERE c.target_type='post' AND c.target_id=p.id AND c.status='published') * 2 DESC`,
    });
    videos = fetchVideos({
      where: ['v.created_at > ?', "v.kind = 'long'", vBlockSql].filter(Boolean).join(' AND '),
      params: [since, ...hidden], limit, offset,
      order: 'v.views DESC, (SELECT COUNT(*) FROM reactions r WHERE r.target_type=\'video\' AND r.target_id=v.id) DESC',
    });
  } else if (tab === 'recommended') {
    posts = fetchPosts({
      where: blockSql || '', params: hidden, limit, offset,
      order: `(SELECT COUNT(*) FROM reactions r WHERE r.target_type='post' AND r.target_id=p.id) * 4
        + (SELECT COUNT(*) FROM comments c WHERE c.target_type='post' AND c.target_id=p.id) * 3
        + (p.created_at / 1000000000.0) * 0.0001 DESC`,
    });
    videos = fetchVideos({
      where: ["v.kind = 'long'", vBlockSql].filter(Boolean).join(' AND '), params: hidden, limit, offset,
      order: 'v.views * 0.5 + (SELECT COUNT(*) FROM reactions r WHERE r.target_type=\'video\' AND r.target_id=v.id) * 5 DESC',
    });
  } else {
    posts = fetchPosts({ where: blockSql || '', params: hidden, limit, offset });
    videos = fetchVideos({ where: ["v.kind = 'long'", vBlockSql].filter(Boolean).join(' AND '), params: hidden, limit, offset });
  }

  let items = [...posts.map((post) => enrichPost(post, viewerId)), ...videos.map((video) => enrichVideo(video, viewerId))]
    .sort((a, b) => Number(b.created_at) - Number(a.created_at));

  if (tab === 'popular' || tab === 'recommended') {
    items.sort((a, b) => (Number(b.reaction_total) * 3 + Number(b.views || 0) * 0.05)
      - (Number(a.reaction_total) * 3 + Number(a.views || 0) * 0.05));
  }

  // Реклама с учётом персональной частоты.
  const viewer = viewerId ? db.get('SELECT ads_per_hour FROM users WHERE id = ?', [viewerId]) : null;
  const adsEnabled = db.setting('ads_enabled', true);
  const frequency = viewer ? Number(viewer.ads_per_hour) : Number(db.setting('ads_default_frequency', 2));
  if (adsEnabled && frequency > 0 && tab !== 'following') {
    const interval = Math.min(10, Math.max(2, 11 - frequency));
    const ads = activeAds(10);
    if (ads.length) {
      const withAds = [];
      let adIndex = 0;
      items.forEach((item, index) => {
        withAds.push(item);
        if ((index + 1) % interval === 0 && adIndex < ads.length) {
          withAds.push(adItem(ads[adIndex], viewerId));
          adIndex += 1;
        }
      });
      items = withAds;
    }
  }

  const official = activeAds(3).filter((ad) => ad.type === 'official').map((ad) => adItem(ad, viewerId));
  res.json({ items, official, tab, offset, hasMore: posts.length + videos.length >= limit });
});

/* -------------------------------- публикации ----------------------------- */

router.get('/posts', (req, res) => {
  const viewerId = req.user ? req.user.id : null;
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const filters = [];
  const params = [];
  if (req.query.author) {
    filters.push('p.author_id = (SELECT id FROM users WHERE username_lower = ?)');
    params.push(String(req.query.author).toLowerCase());
  }
  if (req.query.channel) {
    filters.push('p.channel_id = ?');
    params.push(Number(req.query.channel));
  }
  if (req.query.category) {
    filters.push('p.category = ?');
    params.push(String(req.query.category));
  }
  if (req.query.tag) {
    filters.push('p.hashtags LIKE ?');
    params.push(`%"${String(req.query.tag).toLowerCase()}"%`);
  }
  const rows = fetchPosts({ where: filters.join(' AND '), params, limit, offset });
  res.json({ items: rows.map((row) => enrichPost(row, viewerId)) });
});

router.get('/posts/:id', (req, res) => {
  const post = db.get("SELECT * FROM posts WHERE id = ? AND status != 'deleted'", [Number(req.params.id)]);
  if (!post) return res.status(404).json({ error: 'Публикация не найдена.' });
  res.json({ post: enrichPost(post, req.user ? req.user.id : null) });
});

router.post('/posts', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!spamGuard(`post:${req.user.id}`, 12)) {
    return res.status(429).json({ error: 'Слишком много публикаций подряд. Подождите немного.' });
  }
  const type = ['post', 'news'].includes(req.body.type) ? req.body.type : 'post';
  const body = auth.cleanText(req.body.body, 8000);
  const title = auth.cleanText(req.body.title, 200);
  const mediaUrl = String(req.body.media_url || '');
  if (!body && !title && !mediaUrl) return res.status(400).json({ error: 'Добавьте текст или медиа.' });
  if (mediaUrl && !mediaUrl.startsWith('/uploads/')) return res.status(400).json({ error: 'Некорректный адрес медиа.' });

  const channelId = req.body.channel_id ? Number(req.body.channel_id) : null;
  if (channelId) {
    const member = db.get(
      "SELECT role FROM channel_members WHERE channel_id = ? AND user_id = ? AND role IN ('owner','admin','editor')",
      [channelId, req.user.id],
    );
    if (!member) return res.status(403).json({ error: 'Нет прав публикации в этом канале.' });
  }
  if (type === 'news' && !perms.hasPermission(req.user.id, 'news.create') && !perms.isOwner(req.user.id)) {
    if (!channelId) return res.status(403).json({ error: 'Публикация новостей доступна авторам новостей и редакциям каналов.' });
    const channel = db.get('SELECT type FROM channels WHERE id = ?', [channelId]);
    if (!channel || channel.type !== 'news') {
      return res.status(403).json({ error: 'Новости можно публиковать только в новостных каналах.' });
    }
  }
  const category = type === 'news' ? auth.cleanText(req.body.category, 40) || 'world' : null;
  if (category && !db.get('SELECT slug FROM news_categories WHERE slug = ?', [category])) {
    return res.status(400).json({ error: 'Неизвестная категория новостей.' });
  }

  const now = Date.now();
  const id = db.insert(
    `INSERT INTO posts (author_id, type, title, body, media_url, media_type, hashtags, category, channel_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?)`,
    [req.user.id, type, title, body, mediaUrl || null,
      mediaUrl ? String(req.body.media_type || 'image') : null,
      JSON.stringify(extractHashtags(title, body)), category, channelId, now],
  );
  game.award(req.user.id, type === 'news' ? game.POINTS.news_post : game.POINTS.post, type === 'news' ? 'news_post' : 'post');
  if (channelId) {
    const subscribers = db.all(
      "SELECT user_id FROM channel_members WHERE channel_id = ? AND role = 'subscriber' AND user_id != ?",
      [channelId, req.user.id],
    );
    for (const sub of subscribers) {
      game.notify(sub.user_id, {
        type: 'channel_post', actorId: req.user.id, targetType: 'post', targetId: id,
        text: type === 'news' ? 'новость в канале' : 'новая публикация в канале',
      });
    }
  }
  const followers = db.all('SELECT follower_id FROM follows WHERE following_id = ?', [req.user.id]);
  for (const follower of followers) {
    game.notify(follower.follower_id, { type: 'new_post', actorId: req.user.id, targetType: 'post', targetId: id, text: 'новая публикация' });
  }
  res.status(201).json({ ok: true, post: enrichPost(db.get('SELECT * FROM posts WHERE id = ?', [id]), req.user.id) });
});

router.patch('/posts/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const post = db.get('SELECT * FROM posts WHERE id = ?', [Number(req.params.id)]);
  if (!post) return res.status(404).json({ error: 'Публикация не найдена.' });
  if (post.author_id !== req.user.id && !perms.hasPermission(req.user.id, 'content.moderate')) {
    return res.status(403).json({ error: 'Нет прав на редактирование.' });
  }
  const title = req.body.title !== undefined ? auth.cleanText(req.body.title, 200) : post.title;
  const body = req.body.body !== undefined ? auth.cleanText(req.body.body, 8000) : post.body;
  const pinned = req.body.pinned !== undefined && post.author_id === req.user.id ? (req.body.pinned ? 1 : 0) : post.pinned;
  db.run('UPDATE posts SET title = ?, body = ?, hashtags = ?, pinned = ?, updated_at = ? WHERE id = ?',
    [title, body, JSON.stringify(extractHashtags(title, body)), pinned, Date.now(), post.id]);
  perms.logAudit(req.user.id, 'post.update', 'post', post.id, {}, req.ip);
  res.json({ ok: true, post: enrichPost(db.get('SELECT * FROM posts WHERE id = ?', [post.id]), req.user.id) });
});

router.delete('/posts/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const post = db.get('SELECT * FROM posts WHERE id = ?', [Number(req.params.id)]);
  if (!post) return res.status(404).json({ error: 'Публикация не найдена.' });
  if (post.author_id !== req.user.id && !perms.hasPermission(req.user.id, 'content.delete')) {
    return res.status(403).json({ error: 'Нет прав на удаление.' });
  }
  db.run("UPDATE posts SET status = 'deleted' WHERE id = ?", [post.id]);
  perms.logAudit(req.user.id, 'post.delete', 'post', post.id, {}, req.ip);
  res.json({ ok: true });
});

/* ---------------------------------- видео -------------------------------- */

router.get('/videos', (req, res) => {
  const viewerId = req.user ? req.user.id : null;
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const filters = [];
  const params = [];
  if (req.query.kind === 'short' || req.query.kind === 'long') {
    filters.push('v.kind = ?');
    params.push(req.query.kind);
  }
  if (req.query.author) {
    filters.push('v.author_id = (SELECT id FROM users WHERE username_lower = ?)');
    params.push(String(req.query.author).toLowerCase());
  }
  if (req.query.channel) {
    filters.push('v.channel_id = ?');
    params.push(Number(req.query.channel));
  }
  if (req.query.tag) {
    filters.push('v.hashtags LIKE ?');
    params.push(`%"${String(req.query.tag).toLowerCase()}"%`);
  }
  const order = req.query.sort === 'popular'
    ? 'v.views DESC, v.created_at DESC'
    : req.query.sort === 'liked'
      ? "(SELECT COUNT(*) FROM reactions r WHERE r.target_type='video' AND r.target_id=v.id) DESC"
      : 'v.created_at DESC';
  const rows = fetchVideos({ where: filters.join(' AND '), params, limit, offset, order });
  res.json({ items: rows.map((row) => enrichVideo(row, viewerId)), offset, hasMore: rows.length >= limit });
});

router.get('/videos/:id', (req, res) => {
  const video = db.get("SELECT * FROM videos WHERE id = ? AND status != 'deleted'", [Number(req.params.id)]);
  if (!video) return res.status(404).json({ error: 'Видео не найдено.' });
  const viewerId = req.user ? req.user.id : null;
  res.json({ video: enrichVideo(video, viewerId) });
});

router.post('/videos', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!spamGuard(`video:${req.user.id}`, 8)) return res.status(429).json({ error: 'Слишком много загрузок подряд.' });
  const videoUrl = String(req.body.video_url || '');
  if (!videoUrl.startsWith('/uploads/videos/')) {
    return res.status(400).json({ error: 'Сначала загрузите видеофайл в хранилище VEXO.' });
  }
  const thumb = String(req.body.thumb_url || '');
  if (thumb && !thumb.startsWith('/uploads/')) return res.status(400).json({ error: 'Некорректная обложка.' });
  const duration = Math.max(0, Number(req.body.duration) || 0);
  const kind = req.body.kind === 'short' ? 'short' : 'long';
  if (kind === 'short' && duration > 180) {
    return res.status(400).json({ error: 'SHORTS — до 180 секунд. Для длинного видео выберите «Длинное видео».' });
  }
  const title = auth.cleanText(req.body.title, 160) || 'Без названия';
  const description = auth.cleanText(req.body.description, 4000);
  const musicId = req.body.music_id ? Number(req.body.music_id) : null;
  if (musicId && !db.get('SELECT id FROM music_tracks WHERE id = ?', [musicId])) {
    return res.status(400).json({ error: 'Трек не найден в музыкальной библиотеке.' });
  }
  const channelId = req.body.channel_id ? Number(req.body.channel_id) : null;
  if (channelId) {
    const member = db.get("SELECT role FROM channel_members WHERE channel_id = ? AND user_id = ? AND role IN ('owner','admin','editor')",
      [channelId, req.user.id]);
    if (!member) return res.status(403).json({ error: 'Нет прав публикации в этом канале.' });
  }
  const now = Date.now();
  const id = db.insert(
    `INSERT INTO videos (author_id, title, description, video_url, thumb_url, duration, kind, hashtags, music_id,
        trim_start, trim_end, views, channel_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'published', ?)`,
    [req.user.id, title, description, videoUrl, thumb || null, duration, kind,
      JSON.stringify(extractHashtags(title, description)), musicId,
      Math.max(0, Number(req.body.trim_start) || 0),
      req.body.trim_end ? Number(req.body.trim_end) : null, channelId, now],
  );
  game.award(req.user.id, game.POINTS.video, 'video', { videoId: id });
  const followers = db.all('SELECT follower_id FROM follows WHERE following_id = ?', [req.user.id]);
  for (const follower of followers) {
    game.notify(follower.follower_id, {
      type: 'new_video', actorId: req.user.id, targetType: 'video', targetId: id,
      text: kind === 'short' ? 'новый VEXO SHORT' : 'новое видео',
    });
  }
  res.status(201).json({ ok: true, video: enrichVideo(db.get('SELECT * FROM videos WHERE id = ?', [id]), req.user.id) });
});

router.delete('/videos/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const video = db.get('SELECT * FROM videos WHERE id = ?', [Number(req.params.id)]);
  if (!video) return res.status(404).json({ error: 'Видео не найдено.' });
  if (video.author_id !== req.user.id && !perms.hasPermission(req.user.id, 'content.delete')) {
    return res.status(403).json({ error: 'Нет прав на удаление.' });
  }
  db.run("UPDATE videos SET status = 'deleted' WHERE id = ?", [video.id]);
  perms.logAudit(req.user.id, 'video.delete', 'video', video.id, {}, req.ip);
  res.json({ ok: true });
});

router.post('/videos/:id/view', (req, res) => {
  const id = Number(req.params.id);
  const video = db.get("SELECT * FROM videos WHERE id = ? AND status = 'published'", [id]);
  if (!video) return res.status(404).json({ error: 'Видео не найдено.' });
  const viewerId = req.user ? req.user.id : null;
  const since = Date.now() - 30 * 60 * 1000;
  const recent = viewerId
    ? db.get('SELECT id FROM video_views WHERE video_id = ? AND user_id = ? AND created_at > ?', [id, viewerId, since])
    : db.get('SELECT id FROM video_views WHERE video_id = ? AND user_id IS NULL AND created_at > ?', [id, since]);
  if (!recent) {
    db.run('INSERT INTO video_views (video_id, user_id, created_at) VALUES (?, ?, ?)', [id, viewerId, Date.now()]);
    db.run('UPDATE videos SET views = views + 1 WHERE id = ?', [id]);
  }
  res.json({ ok: true, views: Number(video.views) + (recent ? 0 : 1) });
});

/* -------------------------------- комментарии ---------------------------- */

router.get('/comments', (req, res) => {
  const targetType = ['post', 'video', 'news'].includes(req.query.targetType) ? req.query.targetType : 'post';
  const targetId = Number(req.query.targetId);
  if (!targetId) return res.status(400).json({ error: 'Не указан объект комментариев.' });
  const rows = db.all(
    `SELECT c.*, u.username, u.avatar_url, u.is_owner FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.target_type = ? AND c.target_id = ? AND c.status = 'published' ORDER BY c.created_at ASC LIMIT 500`,
    [targetType, targetId],
  );
  const viewerId = req.user ? req.user.id : null;
  res.json({
    items: rows.map((row) => ({
      id: row.id,
      body: row.body,
      created_at: row.created_at,
      parent_id: row.parent_id,
      author: authorOf(row.user_id),
      reactions: reactionCounts('comment', row.id).counts,
      my_reaction: viewerId
        ? (db.get("SELECT type FROM reactions WHERE user_id = ? AND target_type = 'comment' AND target_id = ?", [viewerId, row.id]) || {}).type || null
        : null,
      can_delete: viewerId === row.user_id || (viewerId ? perms.hasPermission(viewerId, 'content.moderate') : false),
    })),
  });
});

router.post('/comments', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!spamGuard(`comment:${req.user.id}`, 20)) return res.status(429).json({ error: 'Слишком много комментариев. Подождите.' });
  const targetType = ['post', 'video', 'news'].includes(req.body.targetType) ? req.body.targetType : 'post';
  const targetId = Number(req.body.targetId);
  const body = auth.cleanText(req.body.body, 2000);
  if (!body) return res.status(400).json({ error: 'Комментарий пуст.' });
  const parentId = req.body.parentId ? Number(req.body.parentId) : null;
  const table = targetType === 'video' ? 'videos' : 'posts';
  const target = db.get(`SELECT * FROM ${table} WHERE id = ?`, [targetId]);
  if (!target) return res.status(404).json({ error: 'Объект комментария не найден.' });
  if (target.author_id === req.user.id && targetType !== 'video') {
    // автор может комментировать свои записи — это нормально
  }
  const blocked = db.get('SELECT 1 AS x FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)',
    [req.user.id, target.author_id, target.author_id, req.user.id]);
  if (blocked) return res.status(403).json({ error: 'Комментирование недоступно из-за блокировки.' });
  if (parentId && !db.get('SELECT id FROM comments WHERE id = ? AND target_type = ? AND target_id = ?', [parentId, targetType, targetId])) {
    return res.status(400).json({ error: 'Ответ на несуществующий комментарий.' });
  }
  const id = db.insert(
    "INSERT INTO comments (user_id, target_type, target_id, parent_id, body, status, created_at) VALUES (?, ?, ?, ?, ?, 'published', ?)",
    [req.user.id, targetType, targetId, parentId, body, Date.now()],
  );
  game.award(req.user.id, game.POINTS.comment, 'comment');
  if (target.author_id !== req.user.id) {
    game.notify(target.author_id, { type: 'comment', actorId: req.user.id, targetType, targetId, text: 'новый комментарий' });
  }
  if (parentId) {
    const parent = db.get('SELECT user_id FROM comments WHERE id = ?', [parentId]);
    if (parent && parent.user_id !== req.user.id) {
      game.notify(parent.user_id, { type: 'reply', actorId: req.user.id, targetType, targetId, text: 'ответил на ваш комментарий' });
    }
  }
  res.status(201).json({ ok: true, id });
});

router.delete('/comments/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const comment = db.get('SELECT * FROM comments WHERE id = ?', [Number(req.params.id)]);
  if (!comment) return res.status(404).json({ error: 'Комментарий не найден.' });
  if (comment.user_id !== req.user.id && !perms.hasPermission(req.user.id, 'content.moderate')) {
    return res.status(403).json({ error: 'Нет прав на удаление комментария.' });
  }
  db.run("UPDATE comments SET status = 'deleted' WHERE id = ?", [comment.id]);
  perms.logAudit(req.user.id, 'comment.delete', 'comment', comment.id, {}, req.ip);
  res.json({ ok: true });
});

/* --------------------------- реакции и сохранения ------------------------ */

router.post('/reactions', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const targetType = ['post', 'video', 'comment'].includes(req.body.targetType) ? req.body.targetType : null;
  const targetId = Number(req.body.targetId);
  const type = ['like', 'love', 'fire', 'wow', 'sad'].includes(req.body.type) ? req.body.type : 'like';
  if (!targetType || !targetId) return res.status(400).json({ error: 'Некорректная цель реакции.' });
  const table = targetType === 'post' ? 'posts' : targetType === 'video' ? 'videos' : 'comments';
  const target = db.get(`SELECT * FROM ${table} WHERE id = ?`, [targetId]);
  if (!target) return res.status(404).json({ error: 'Объект не найден.' });
  const existing = db.get('SELECT * FROM reactions WHERE user_id = ? AND target_type = ? AND target_id = ?',
    [req.user.id, targetType, targetId]);
  let state;
  if (existing && existing.type === type) {
    db.run('DELETE FROM reactions WHERE id = ?', [existing.id]);
    state = null;
  } else if (existing) {
    db.run('UPDATE reactions SET type = ? WHERE id = ?', [type, existing.id]);
    state = type;
  } else {
    db.run('INSERT INTO reactions (user_id, target_type, target_id, type, created_at) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, targetType, targetId, type, Date.now()]);
    state = type;
  }
  const authorId = target.author_id || target.user_id;
  if (state && authorId && authorId !== req.user.id) {
    game.award(authorId, game.POINTS.like_received, 'like_received', { targetType, targetId });
    game.notify(authorId, { type: 'reaction', actorId: req.user.id, targetType, targetId, text: 'оценил вашу публикацию' });
  }
  res.json({ ok: true, my_reaction: state, reactions: reactionCounts(targetType, targetId).counts });
});

router.post('/saves', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const targetType = ['post', 'video'].includes(req.body.targetType) ? req.body.targetType : null;
  const targetId = Number(req.body.targetId);
  if (!targetType || !targetId) return res.status(400).json({ error: 'Некорректная цель.' });
  const existing = db.get('SELECT id FROM saves WHERE user_id = ? AND target_type = ? AND target_id = ?',
    [req.user.id, targetType, targetId]);
  if (existing) {
    db.run('DELETE FROM saves WHERE id = ?', [existing.id]);
    return res.json({ ok: true, saved: false });
  }
  db.run('INSERT INTO saves (user_id, target_type, target_id, created_at) VALUES (?, ?, ?, ?)',
    [req.user.id, targetType, targetId, Date.now()]);
  res.json({ ok: true, saved: true });
});

router.post('/reposts', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const targetType = ['post', 'video'].includes(req.body.targetType) ? req.body.targetType : null;
  const targetId = Number(req.body.targetId);
  if (!targetType || !targetId) return res.status(400).json({ error: 'Некорректная цель репоста.' });
  const table = targetType === 'post' ? 'posts' : 'videos';
  const target = db.get(`SELECT * FROM ${table} WHERE id = ?`, [targetId]);
  if (!target) return res.status(404).json({ error: 'Объект не найден.' });
  const existing = db.get('SELECT id FROM reposts WHERE user_id = ? AND target_type = ? AND target_id = ?',
    [req.user.id, targetType, targetId]);
  if (existing) {
    db.run('DELETE FROM reposts WHERE id = ?', [existing.id]);
    return res.json({ ok: true, reposted: false });
  }
  db.run('INSERT INTO reposts (user_id, target_type, target_id, comment, created_at) VALUES (?, ?, ?, ?, ?)',
    [req.user.id, targetType, targetId, auth.cleanText(req.body.comment, 300), Date.now()]);
  if (target.author_id !== req.user.id) {
    game.notify(target.author_id, { type: 'repost', actorId: req.user.id, targetType, targetId, text: 'сделал репост' });
  }
  res.json({ ok: true, reposted: true });
});

/* ---------------------------------- поиск -------------------------------- */

router.get('/search', (req, res) => {
  const q = auth.cleanText(req.query.q, 80);
  if (!q) return res.json({ users: [], videos: [], posts: [], channels: [], news: [], hashtags: [] });
  const like = `%${q.toLowerCase()}%`;
  const viewerId = req.user ? req.user.id : null;
  const users = db.all(
    `SELECT * FROM users WHERE status = 'active' AND (username_lower LIKE ? OR lower(bio) LIKE ?)
      ORDER BY (CASE WHEN username_lower = ? THEN 0 ELSE 1 END), points DESC LIMIT 12`,
    [like, like, q.toLowerCase()],
  ).map((user) => perms.publicUser(user));
  const videos = db.all(
    `SELECT * FROM videos WHERE status = 'published' AND (lower(title) LIKE ? OR lower(description) LIKE ? OR hashtags LIKE ?)
      ORDER BY views DESC LIMIT 12`,
    [like, like, like],
  ).map((video) => enrichVideo(video, viewerId));
  const posts = db.all(
    `SELECT * FROM posts WHERE status = 'published' AND (lower(title) LIKE ? OR lower(body) LIKE ? OR hashtags LIKE ?)
      ORDER BY created_at DESC LIMIT 12`,
    [like, like, like],
  ).map((post) => enrichPost(post, viewerId));
  const channels = db.all('SELECT * FROM channels WHERE lower(name) LIKE ? OR lower(description) LIKE ? LIMIT 12', [like, like]);
  const news = posts.filter((post) => post.type === 'news');
  const tags = db.all('SELECT hashtags FROM posts WHERE status = \'published\' AND hashtags LIKE ? LIMIT 50', [like]);
  const hashtags = Array.from(new Set(tags.flatMap((row) => parseTags(row.hashtags)))).filter((tag) => tag.includes(q.toLowerCase())).slice(0, 10);
  res.json({ users, videos, posts, channels, news, hashtags, query: q });
});

router.get('/hashtags/:tag', (req, res) => {
  const tag = String(req.params.tag || '').toLowerCase().replace(/[^\p{L}\p{N}_]/gu, '');
  if (!tag) return res.status(400).json({ error: 'Неверный хештег.' });
  const viewerId = req.user ? req.user.id : null;
  const posts = db.all("SELECT * FROM posts WHERE status = 'published' AND hashtags LIKE ? ORDER BY created_at DESC LIMIT 30",
    [`%"${tag}"%`]).map((post) => enrichPost(post, viewerId));
  const videos = db.all("SELECT * FROM videos WHERE status = 'published' AND hashtags LIKE ? ORDER BY created_at DESC LIMIT 30",
    [`%"${tag}"%`]).map((video) => enrichVideo(video, viewerId));
  res.json({ tag, items: [...posts, ...videos].sort((a, b) => Number(b.created_at) - Number(a.created_at)) });
});

router.get('/trends', (req, res) => {
  const rows = db.all("SELECT hashtags FROM posts WHERE status = 'published' AND created_at > ? LIMIT 300",
    [Date.now() - 14 * 24 * 60 * 60 * 1000]);
  const counter = new Map();
  for (const row of rows) for (const tag of parseTags(row.hashtags)) counter.set(tag, (counter.get(tag) || 0) + 1);
  res.json({
    items: Array.from(counter.entries())
      .sort((a, b) => b[1] - a[1]).slice(0, 12)
      .map(([tag, count]) => ({ tag, count })),
  });
});

/* --------------------------------- новости ------------------------------- */

router.get('/news/categories', (req, res) => {
  res.json({ items: db.all('SELECT * FROM news_categories ORDER BY name') });
});

router.get('/news', (req, res) => {
  const viewerId = req.user ? req.user.id : null;
  const filters = ["p.type = 'news'", "p.status = 'published'"];
  const params = [];
  if (req.query.category) {
    filters.push('p.category = ?');
    params.push(String(req.query.category));
  }
  if (req.query.q) {
    filters.push('(lower(p.title) LIKE ? OR lower(p.body) LIKE ?)');
    params.push(`%${String(req.query.q).toLowerCase()}%`, `%${String(req.query.q).toLowerCase()}%`);
  }
  const rows = db.all(
    `SELECT p.* FROM posts p JOIN users u ON u.id = p.author_id
      WHERE ${filters.join(' AND ')} AND u.status != 'deleted'
      ORDER BY p.created_at DESC LIMIT 40`,
    params,
  );
  res.json({ items: rows.map((row) => enrichPost(row, viewerId)) });
});

module.exports = { router, enrichPost, enrichVideo, extractHashtags, authorOf, spamGuard };
