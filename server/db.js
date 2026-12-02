'use strict';

/**
 * Слой базы данных VEXO SOCIAL.
 * Реальный SQL (SQLite через sql.js/WASM), файловая персистентность в data/vexo.sqlite.
 * Все данные приложения (пользователи, видео, посты, чаты, роли, значки, уведомления)
 * хранятся здесь — никаких фальшивых счётчиков.
 */

const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'vexo.sqlite');
const WASM_DIR = path.dirname(require.resolve('sql.js'));

let SQL = null;
let db = null;
let dirty = false;
let flushTimer = null;

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  cover_url TEXT,
  birth_date TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0,
  verify_token TEXT,
  verify_expires INTEGER,
  reset_token TEXT,
  reset_expires INTEGER,
  privacy TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active',
  ban_reason TEXT,
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  recovery_codes TEXT NOT NULL DEFAULT '[]',
  points INTEGER NOT NULL DEFAULT 0,
  ads_per_hour INTEGER NOT NULL DEFAULT 2,
  is_owner INTEGER NOT NULL DEFAULT 0,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS roles (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#8b5cf6',
  badge TEXT NOT NULL DEFAULT 'none',
  icon TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 0,
  permissions TEXT NOT NULL DEFAULT '[]',
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL,
  role_slug TEXT NOT NULL,
  granted_by INTEGER,
  granted_at INTEGER NOT NULL,
  expires_at INTEGER,
  PRIMARY KEY (user_id, role_slug)
);

CREATE TABLE IF NOT EXISTS user_badges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  color TEXT NOT NULL,
  granted_by INTEGER,
  granted_at INTEGER NOT NULL,
  expires_at INTEGER
);

CREATE TABLE IF NOT EXISTS user_permissions (
  user_id INTEGER NOT NULL,
  permission TEXT NOT NULL,
  granted_by INTEGER,
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, permission)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip TEXT,
  ua TEXT,
  twofa INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id INTEGER NOT NULL,
  following_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (follower_id, following_id)
);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL,
  blocked_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  cover_url TEXT,
  owner_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'blog',
  category TEXT NOT NULL DEFAULT 'general',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_members (
  channel_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'subscriber',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'post',
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  media_url TEXT,
  media_type TEXT,
  hashtags TEXT NOT NULL DEFAULT '[]',
  category TEXT,
  channel_id INTEGER,
  is_ad INTEGER NOT NULL DEFAULT 0,
  ad_id INTEGER,
  pinned INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  video_url TEXT NOT NULL,
  thumb_url TEXT,
  duration REAL NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'long',
  hashtags TEXT NOT NULL DEFAULT '[]',
  music_id INTEGER,
  trim_start REAL NOT NULL DEFAULT 0,
  trim_end REAL,
  views INTEGER NOT NULL DEFAULT 0,
  channel_id INTEGER,
  status TEXT NOT NULL DEFAULT 'published',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS video_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id INTEGER NOT NULL,
  user_id INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  parent_id INTEGER,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'like',
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS saves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS reposts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS news_categories (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  actor_id INTEGER,
  target_type TEXT,
  target_id INTEGER,
  text TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL DEFAULT 'direct',
  title TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  created_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at INTEGER NOT NULL,
  last_read_at INTEGER,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  sender_id INTEGER NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  reply_to INTEGER,
  status TEXT NOT NULL DEFAULT 'sent',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS message_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT,
  size INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

CREATE TABLE IF NOT EXISTS music_tracks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  bpm INTEGER NOT NULL DEFAULT 90,
  duration REAL NOT NULL DEFAULT 30,
  license TEXT NOT NULL DEFAULT 'VEXO Free License',
  url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  advertiser_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'post',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  media_url TEXT,
  target_url TEXT,
  target_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  free_slot INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  starts_at INTEGER,
  ends_at INTEGER
);

CREATE TABLE IF NOT EXISTS ad_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ad_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  user_id INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  resolved_by INTEGER,
  resolution TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id INTEGER,
  meta TEXT NOT NULL DEFAULT '{}',
  ip TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🏆',
  condition_type TEXT NOT NULL,
  threshold INTEGER NOT NULL,
  points_reward INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id INTEGER NOT NULL,
  achievement_id INTEGER NOT NULL,
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS points_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_videos_created ON videos(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_videos_kind ON videos(kind, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_target ON comments(target_type, target_id, created_at);
CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at DESC);
`;

const SYSTEM_ROLES = [
  {
    slug: 'owner', name: 'OWNER', color: '#fbbf24', badge: 'owner', icon: '👑', priority: 100,
    permissions: ['*'],
  },
  {
    slug: 'developer', name: 'DEVELOPER', color: '#22d3ee', badge: 'developer', icon: '🛠', priority: 90,
    permissions: ['panel.access', 'users.view', 'content.moderate', 'logs.view', 'system.view'],
  },
  {
    slug: 'admin', name: 'ADMIN', color: '#60a5fa', badge: 'none', icon: '🛡', priority: 80,
    permissions: ['panel.access', 'users.view', 'users.manage', 'content.moderate', 'reports.manage', 'channels.manage', 'news.manage', 'ads.manage'],
  },
  {
    slug: 'moderator', name: 'MODERATOR', color: '#a78bfa', badge: 'none', icon: '⚖️', priority: 70,
    permissions: ['panel.access', 'content.moderate', 'reports.manage', 'users.view'],
  },
  {
    slug: 'support', name: 'SUPPORT', color: '#38bdf8', badge: 'none', icon: '💬', priority: 60,
    permissions: ['panel.access', 'reports.view', 'users.view'],
  },
  { slug: 'verified', name: 'VERIFIED', color: '#3b82f6', badge: 'blue', icon: '✔', priority: 50, permissions: [] },
  { slug: 'blogger', name: 'BLOGGER', color: '#c084fc', badge: 'none', icon: '🎥', priority: 40, permissions: [] },
  { slug: 'popular_blogger', name: 'POPULAR BLOGGER', color: '#a855f7', badge: 'purple', icon: '🔥', priority: 45, permissions: [] },
  { slug: 'creator', name: 'CREATOR', color: '#818cf8', badge: 'none', icon: '✨', priority: 35, permissions: [] },
  { slug: 'news_creator', name: 'NEWS CREATOR', color: '#2dd4bf', badge: 'none', icon: '📰', priority: 36, permissions: ['news.create'] },
  { slug: 'partner', name: 'PARTNER', color: '#f59e0b', badge: 'partner', icon: '🤝', priority: 55, permissions: [] },
  { slug: 'vip', name: 'VIP', color: '#f472b6', badge: 'vip', icon: '💎', priority: 30, permissions: [] },
  { slug: 'premium', name: 'PREMIUM', color: '#eab308', badge: 'none', icon: '⭐', priority: 25, permissions: [] },
  { slug: 'user', name: 'USER', color: '#94a3b8', badge: 'none', icon: '', priority: 0, permissions: [] },
];

const NEWS_CATEGORIES = [
  ['world', 'В мире'], ['tech', 'Технологии'], ['sport', 'Спорт'],
  ['culture', 'Культура'], ['business', 'Экономика'], ['science', 'Наука'],
  ['vexo', 'VEXO'], ['society', 'Общество'],
];

const ACHIEVEMENTS = [
  ['first-post', 'Первый шаг', 'Опубликуйте первую запись', '✍️', 'posts', 1, 10],
  ['ten-posts', 'Автор', 'Опубликуйте 10 записей', '📝', 'posts', 10, 50],
  ['first-video', 'В кадре', 'Загрузите первое видео', '🎬', 'videos', 1, 25],
  ['ten-videos', 'Видеомейкер', 'Загрузите 10 видео', '🎥', 'videos', 10, 120],
  ['first-follower', 'Первые подписчики', 'Получите первого подписчика', '👥', 'followers', 1, 20],
  ['hundred-followers', 'Популярный автор', '100 подписчиков', '🔥', 'followers', 100, 300],
  ['first-comment', 'В диалоге', 'Оставьте первый комментарий', '💬', 'comments', 1, 5],
  ['level-5', 'Пятый уровень', 'Достигните 5 уровня активности', '⭐', 'level', 5, 100],
  ['level-10', 'Десятый уровень', 'Достигните 10 уровня активности', '🌟', 'level', 10, 250],
  ['thousand-points', 'Тысячник', 'Наберите 1000 очков активности', '💎', 'points', 1000, 100],
];

const DEFAULT_SETTINGS = {
  ads_enabled: true,
  ads_default_frequency: 2,
  free_ads_per_day: 2,
  registration_open: true,
  maintenance: false,
  platform_name: 'VEXO SOCIAL',
  max_video_mb: 512,
  owner_panel_notice: 'Добро пожаловать в OWNER PANEL',
};

function markDirty() {
  dirty = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    saveNow();
  }, 400);
  if (flushTimer.unref) flushTimer.unref();
}

function saveNow() {
  if (!db || !dirty) return;
  try {
    const dir = path.dirname(DB_PATH);
    fs.mkdirSync(dir, { recursive: true });
    const data = Buffer.from(db.export());
    const tmp = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, DB_PATH);
    dirty = false;
  } catch (err) {
    console.error('[db] не удалось сохранить базу:', err.message);
  }
}

function run(sql, params = []) {
  db.run(sql, params);
  markDirty();
}

function all(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

function get(sql, params = []) {
  const rows = all(sql, params);
  return rows.length ? rows[0] : null;
}

function insert(sql, params = []) {
  run(sql, params);
  const row = get('SELECT last_insert_rowid() AS id');
  return row ? Number(row.id) : null;
}

function transaction(fn) {
  db.run('BEGIN');
  try {
    const result = fn();
    db.run('COMMIT');
    markDirty();
    return result;
  } catch (err) {
    try { db.run('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}

function setting(key, fallback = null) {
  const row = get('SELECT value FROM system_settings WHERE key = ?', [key]);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return row.value; }
}

function setSetting(key, value) {
  const serialized = JSON.stringify(value);
  if (get('SELECT key FROM system_settings WHERE key = ?', [key])) {
    run('UPDATE system_settings SET value = ? WHERE key = ?', [serialized, key]);
  } else {
    run('INSERT INTO system_settings (key, value) VALUES (?, ?)', [key, serialized]);
  }
}

function seed() {
  const now = Date.now();
  for (const role of SYSTEM_ROLES) {
    const exists = get('SELECT slug FROM roles WHERE slug = ?', [role.slug]);
    if (exists) continue;
    run(
      `INSERT INTO roles (slug, name, color, badge, icon, priority, permissions, is_system, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [role.slug, role.name, role.color, role.badge, role.icon, role.priority, JSON.stringify(role.permissions), now],
    );
  }
  for (const [slug, name] of NEWS_CATEGORIES) {
    run('INSERT OR IGNORE INTO news_categories (slug, name) VALUES (?, ?)', [slug, name]);
  }
  for (const [slug, name, description, icon, condition, threshold, reward] of ACHIEVEMENTS) {
    run(
      `INSERT OR IGNORE INTO achievements (slug, name, description, icon, condition_type, threshold, points_reward)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [slug, name, description, icon, condition, threshold, reward],
    );
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (!get('SELECT key FROM system_settings WHERE key = ?', [key])) setSetting(key, value);
  }
  saveNow();
}

async function initDb() {
  SQL = await initSqlJs({ locateFile: (file) => path.join(WASM_DIR, file) });
  let data = null;
  try {
    if (fs.existsSync(DB_PATH)) data = new Uint8Array(fs.readFileSync(DB_PATH));
  } catch (err) {
    console.error('[db] не удалось прочитать файл базы:', err.message);
  }
  db = data ? new SQL.Database(data) : new SQL.Database();
  db.run('PRAGMA foreign_keys = ON');
  db.run(SCHEMA);
  seed();
  markDirty();
  saveNow();
  return db;
}

function close() {
  saveNow();
  if (db) db.close();
  db = null;
}

/** Восстановление базы из резервной копии (файл SQLite). */
function restoreFrom(file) {
  const data = new Uint8Array(fs.readFileSync(file));
  const next = new SQL.Database(data);
  next.run('PRAGMA foreign_keys = ON');
  if (db) db.close();
  db = next;
  dirty = true;
  saveNow();
}

module.exports = {
  initDb, run, all, get, insert, transaction, setting, setSetting, saveNow, close, restoreFrom, DB_PATH,
};
