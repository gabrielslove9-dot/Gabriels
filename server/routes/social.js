'use strict';

/** Уведомления, рейтинги, достижения, жалобы, реклама и музыкальная библиотека. */

const express = require('express');
const db = require('../db');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const game = require('../lib/gamification');

const router = express.Router();

/* ------------------------------ уведомления ------------------------------ */

router.get('/notifications', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const rows = db.all(
    `SELECT n.*, u.username AS actor_username, u.avatar_url AS actor_avatar
       FROM notifications n LEFT JOIN users u ON u.id = n.actor_id
      WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 60`,
    [req.user.id],
  );
  const unread = Number(db.get('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0', [req.user.id]).c);
  res.json({
    items: rows.map((row) => ({
      id: row.id,
      type: row.type,
      text: row.text,
      target_type: row.target_type,
      target_id: row.target_id,
      is_read: !!row.is_read,
      created_at: row.created_at,
      actor: row.actor_id ? {
        id: row.actor_id,
        username: row.actor_username,
        avatar_url: row.actor_avatar,
        badges: perms.badgesFor(row.actor_id),
      } : null,
    })),
    unread,
  });
});

router.post('/notifications/read', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (req.body.id) {
    db.run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [Number(req.body.id), req.user.id]);
  } else {
    db.run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user.id]);
  }
  res.json({ ok: true });
});

/* -------------------------- очки, уровни, рейтинги ----------------------- */

router.get('/gamification/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const user = db.get('SELECT points FROM users WHERE id = ?', [req.user.id]);
  const points = Number(user.points);
  const level = perms.levelFor(points);
  const nextLevelAt = (level ** 2) * 100;
  res.json({
    points,
    level,
    next_level_at: nextLevelAt,
    progress: Math.min(100, Math.round((points / Math.max(1, nextLevelAt)) * 100)),
    achievements: db.all(
      `SELECT a.slug, a.name, a.description, a.icon, a.points_reward, ua.unlocked_at
         FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id
        WHERE ua.user_id = ? ORDER BY ua.unlocked_at DESC`,
      [req.user.id],
    ),
    all_achievements: db.all('SELECT slug, name, description, icon, threshold, condition_type FROM achievements ORDER BY threshold'),
    history: db.all('SELECT amount, reason, created_at FROM points_log WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', [req.user.id]),
  });
});

router.get('/leaderboard', (req, res) => {
  const period = req.query.period === 'week' ? 'week' : 'all';
  let rows;
  if (period === 'week') {
    const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
    rows = db.all(
      `SELECT u.id, u.username, u.avatar_url, u.points, u.is_owner, COALESCE(SUM(pl.amount), 0) AS score
         FROM users u LEFT JOIN points_log pl ON pl.user_id = u.id AND pl.created_at > ?
        WHERE u.status = 'active' GROUP BY u.id ORDER BY score DESC LIMIT 25`,
      [since],
    );
  } else {
    rows = db.all(
      `SELECT id, username, avatar_url, points, is_owner, points AS score
         FROM users WHERE status = 'active' ORDER BY points DESC LIMIT 25`,
    );
  }
  const creators = db.all(
    `SELECT u.id, u.username, u.avatar_url, u.is_owner,
            (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers
       FROM users u WHERE u.status = 'active'
      ORDER BY followers DESC LIMIT 15`,
  );
  res.json({
    period,
    items: rows.map((row, index) => ({
      rank: index + 1,
      id: row.id,
      username: row.username,
      avatar_url: row.avatar_url,
      score: Number(row.score),
      points: Number(row.points),
      level: perms.levelFor(row.points),
      badges: perms.badgesFor(row.id),
    })),
    creators: creators.map((row, index) => ({
      rank: index + 1,
      id: row.id,
      username: row.username,
      avatar_url: row.avatar_url,
      followers: Number(row.followers),
      badges: perms.badgesFor(row.id),
    })),
  });
});

/* --------------------------------- жалобы -------------------------------- */

const REPORT_REASONS = ['spam', 'abuse', 'violence', 'adult', 'copyright', 'misinformation', 'scam', 'other'];

router.post('/reports', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const targetType = ['user', 'post', 'video', 'comment', 'message', 'channel'].includes(req.body.targetType)
    ? req.body.targetType : null;
  const targetId = Number(req.body.targetId);
  const reason = REPORT_REASONS.includes(req.body.reason) ? req.body.reason : 'other';
  if (!targetType || !targetId) return res.status(400).json({ error: 'Некорректная цель жалобы.' });
  const duplicate = db.get(
    "SELECT id FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status IN ('open','in_review')",
    [req.user.id, targetType, targetId],
  );
  if (duplicate) return res.status(409).json({ error: 'Жалоба уже отправлена и рассматривается.' });
  const id = db.insert(
    'INSERT INTO reports (reporter_id, target_type, target_id, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, \'open\', ?)',
    [req.user.id, targetType, targetId, reason, auth.cleanText(req.body.details, 1000), Date.now()],
  );
  perms.logAudit(req.user.id, 'report.create', targetType, targetId, { reason }, req.ip);
  res.status(201).json({ ok: true, id, message: 'Жалоба принята. Модерация рассмотрит её по правилам платформы.' });
});

/* --------------------------------- реклама ------------------------------- */

router.get('/ads/mine', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const items = db.all('SELECT * FROM ads WHERE advertiser_id = ? ORDER BY created_at DESC', [req.user.id]);
  res.json({
    items: items.map((ad) => ({
      ...ad,
      impressions: Number(db.get("SELECT COUNT(*) AS c FROM ad_events WHERE ad_id = ? AND type = 'impression'", [ad.id]).c),
      clicks: Number(db.get("SELECT COUNT(*) AS c FROM ad_events WHERE ad_id = ? AND type = 'click'", [ad.id]).c),
    })),
    limits: {
      free_ads_per_day: Number(db.setting('free_ads_per_day', 2)),
      used_today: Number(db.get(
        "SELECT COUNT(*) AS c FROM ads WHERE advertiser_id = ? AND created_at > ?",
        [req.user.id, Date.now() - 24 * 60 * 60 * 1000],
      ).c),
      ads_enabled: !!db.setting('ads_enabled', true),
    },
  });
});

router.post('/ads', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!db.setting('ads_enabled', true)) return res.status(403).json({ error: 'Рекламный модуль временно отключён.' });
  const type = ['post', 'video', 'channel', 'blogger'].includes(req.body.type) ? req.body.type : 'post';
  const title = auth.cleanText(req.body.title, 160);
  if (!title) return res.status(400).json({ error: 'Укажите заголовок рекламы.' });
  const mediaUrl = String(req.body.media_url || '');
  if (mediaUrl && !mediaUrl.startsWith('/uploads/')) return res.status(400).json({ error: 'Некорректное медиа.' });
  const targetUrl = auth.cleanText(req.body.target_url, 300);
  if (targetUrl && !/^https?:\/\//.test(targetUrl) && !targetUrl.startsWith('/')) {
    return res.status(400).json({ error: 'Ссылка должна начинаться с http(s):// или /' });
  }
  const freeLimit = Number(db.setting('free_ads_per_day', 2));
  const used = Number(db.get(
    'SELECT COUNT(*) AS c FROM ads WHERE advertiser_id = ? AND created_at > ?',
    [req.user.id, Date.now() - 24 * 60 * 60 * 1000],
  ).c);
  const freeSlot = used < freeLimit;
  // Бесплатные размещения проходят правила платформы: без внешних взрослых/скам-ссылок.
  const status = freeSlot ? 'active' : 'pending';
  const now = Date.now();
  const id = db.insert(
    `INSERT INTO ads (advertiser_id, type, title, body, media_url, target_url, target_id, status, free_slot, created_at, starts_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.user.id, type, title, auth.cleanText(req.body.body, 500), mediaUrl || null, targetUrl || null,
      req.body.target_id ? Number(req.body.target_id) : null, status, freeSlot ? 1 : 0, now, now],
  );
  perms.logAudit(req.user.id, 'ad.create', 'ad', id, { type, status }, req.ip);
  res.status(201).json({
    ok: true,
    id,
    status,
    message: freeSlot
      ? 'Бесплатное размещение активировано по правилам платформы.'
      : 'Лимит бесплатных размещений исчерпан — заявка отправлена на рассмотрение.',
  });
});

router.patch('/ads/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const ad = db.get('SELECT * FROM ads WHERE id = ?', [Number(req.params.id)]);
  if (!ad) return res.status(404).json({ error: 'Реклама не найдена.' });
  if (ad.advertiser_id !== req.user.id && !perms.hasPermission(req.user.id, 'ads.manage')) {
    return res.status(403).json({ error: 'Нет прав на изменение.' });
  }
  const action = String(req.body.action || '');
  const nextStatus = action === 'pause' ? 'paused' : action === 'resume' ? 'active' : ad.status;
  db.run('UPDATE ads SET status = ? WHERE id = ?', [nextStatus, ad.id]);
  res.json({ ok: true, status: nextStatus });
});

router.post('/ads/:id/click', (req, res) => {
  const ad = db.get('SELECT * FROM ads WHERE id = ?', [Number(req.params.id)]);
  if (!ad) return res.status(404).json({ error: 'Реклама не найдена.' });
  db.run('INSERT INTO ad_events (ad_id, type, user_id, created_at) VALUES (?, ?, ?, ?)',
    [ad.id, 'click', req.user ? req.user.id : null, Date.now()]);
  res.json({ ok: true, target_url: ad.target_url });
});

/* --------------------------- музыкальная библиотека ---------------------- */

router.get('/music', (req, res) => {
  const query = String(req.query.q || '').trim().slice(0, 80);
  const tracks = query
    ? db.all('SELECT * FROM music_tracks WHERE title LIKE ? OR artist LIKE ? ORDER BY title LIMIT 60',
      [`%${query}%`, `%${query}%`])
    : db.all('SELECT * FROM music_tracks ORDER BY id LIMIT 200');
  res.json({
    items: tracks,
    query,
    license_note: 'Все треки доступны для использования в видео на VEXO SOCIAL.',
  });
});

router.post('/music', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!perms.hasPermission(req.user.id, 'music.manage') && !perms.isOwner(req.user.id)) {
    return res.status(403).json({ error: 'Пополнение библиотеки доступно владельцу и администраторам музыки.' });
  }
  const title = auth.cleanText(req.body.title, 120);
  const artist = auth.cleanText(req.body.artist, 120) || 'VEXO Audio';
  const url = String(req.body.url || '');
  if (!title || !url.startsWith('/uploads/')) return res.status(400).json({ error: 'Укажите название и загруженный аудиофайл.' });
  const slug = `${title.toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-').slice(0, 40)}-${Date.now().toString(36)}`;
  const id = db.insert(
    'INSERT INTO music_tracks (slug, title, artist, bpm, duration, license, url) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [slug, title, artist, Number(req.body.bpm) || 90, Number(req.body.duration) || 0, 'VEXO Free License', url],
  );
  perms.logAudit(req.user.id, 'music.create', 'music', id, { title }, req.ip);
  res.status(201).json({ ok: true, id });
});

/* ------------------------------ настройки -------------------------------- */

router.get('/settings/public', (req, res) => {
  res.json({
    platform_name: db.setting('platform_name', 'VEXO SOCIAL'),
    registration_open: !!db.setting('registration_open', true),
    ads_enabled: !!db.setting('ads_enabled', true),
    max_video_mb: Number(db.setting('max_video_mb', 512)),
    mail_mode: auth.mailModeName(),
  });
});

module.exports = router;
