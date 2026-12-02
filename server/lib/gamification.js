'use strict';

/** Очки активности, уровни, достижения и уведомления — только по реальным действиям. */

const db = require('../db');
const { levelFor } = require('./perms');

const POINTS = {
  register: 20,
  verify_email: 30,
  daily_login: 5,
  post: 10,
  video: 25,
  comment: 5,
  like_given: 1,
  like_received: 2,
  follower_gained: 15,
  channel_created: 20,
  news_post: 15,
  message: 1,
};

function now() {
  return Date.now();
}

function notify(userId, { type, actorId = null, targetType = null, targetId = null, text = '' }) {
  if (!userId) return null;
  return db.insert(
    'INSERT INTO notifications (user_id, type, actor_id, target_type, target_id, text, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    [userId, type, actorId, targetType, targetId, text, now()],
  );
}

function checkAchievements(userId) {
  if (!userId) return [];
  const unlocked = [];
  const achievements = db.all('SELECT * FROM achievements');
  const owned = new Set(
    db.all('SELECT achievement_id FROM user_achievements WHERE user_id = ?', [userId]).map((r) => Number(r.achievement_id)),
  );
  const user = db.get('SELECT points FROM users WHERE id = ?', [userId]);
  if (!user) return [];
  const stats = {
    posts: Number(db.get("SELECT COUNT(*) AS c FROM posts WHERE author_id = ? AND status = 'published'", [userId]).c),
    videos: Number(db.get("SELECT COUNT(*) AS c FROM videos WHERE author_id = ? AND status = 'published'", [userId]).c),
    comments: Number(db.get("SELECT COUNT(*) AS c FROM comments WHERE user_id = ? AND status = 'published'", [userId]).c),
    followers: Number(db.get('SELECT COUNT(*) AS c FROM follows WHERE following_id = ?', [userId]).c),
    points: Number(user.points),
    level: levelFor(user.points),
  };
  for (const achievement of achievements) {
    if (owned.has(Number(achievement.id))) continue;
    const value = stats[achievement.condition_type];
    if (value == null || value < achievement.threshold) continue;
    db.run('INSERT OR IGNORE INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)',
      [userId, achievement.id, now()]);
    db.run('UPDATE users SET points = points + ? WHERE id = ?', [achievement.points_reward, userId]);
    db.run('INSERT INTO points_log (user_id, amount, reason, meta, created_at) VALUES (?, ?, ?, ?, ?)',
      [userId, achievement.points_reward, `achievement:${achievement.slug}`, '{}', now()]);
    notify(userId, { type: 'achievement', targetType: 'achievement', targetId: achievement.id, text: `Достижение «${achievement.name}» открыто!` });
    unlocked.push(achievement.slug);
  }
  return unlocked;
}

function award(userId, amount, reason, meta = {}) {
  if (!userId || !amount) return;
  db.run('UPDATE users SET points = points + ? WHERE id = ?', [amount, userId]);
  db.run('INSERT INTO points_log (user_id, amount, reason, meta, created_at) VALUES (?, ?, ?, ?, ?)',
    [userId, amount, reason, JSON.stringify(meta || {}), now()]);
  checkAchievements(userId);
}

/** Простое ограничение частоты действий (в памяти процесса). */
const spamBuckets = new Map();

function spamAllows(key, max, windowMs = 60000) {
  const now = Date.now();
  const bucket = spamBuckets.get(key);
  if (!bucket || bucket.reset < now) {
    spamBuckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= max;
}

function dailyLogin(userId) {
  const since = now() - 20 * 60 * 60 * 1000;
  const recent = db.get(
    "SELECT id FROM points_log WHERE user_id = ? AND reason = 'daily_login' AND created_at > ?",
    [userId, since],
  );
  if (recent) return false;
  award(userId, POINTS.daily_login, 'daily_login');
  return true;
}

module.exports = { POINTS, award, notify, checkAchievements, dailyLogin, levelFor, spamAllows };
