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

/* Новые сущности обновления: правила, стримы, разрешения, модерация, аудит. */
const EXTRA_SCHEMA = `
CREATE TABLE IF NOT EXISTS render_jobs (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  progress INTEGER NOT NULL DEFAULT 0,
  input_url TEXT,
  music_url TEXT,
  output_url TEXT,
  params TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  section TEXT NOT NULL DEFAULT 'general',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',
  version INTEGER NOT NULL DEFAULT 1,
  updated_by INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rule_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id INTEGER NOT NULL,
  version INTEGER NOT NULL,
  section TEXT,
  title TEXT,
  body TEXT,
  position INTEGER,
  status TEXT,
  saved_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rule_sections (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  closed INTEGER NOT NULL DEFAULT 0,
  notice TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stream_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  channel_id INTEGER,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other',
  subcategory TEXT NOT NULL DEFAULT '',
  cover_url TEXT,
  extra_photo_url TEXT,
  language TEXT NOT NULL DEFAULT 'ru',
  age_rating TEXT NOT NULL DEFAULT '12+',
  tags TEXT NOT NULL DEFAULT '[]',
  scheduled_at INTEGER,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  planned_duration INTEGER NOT NULL DEFAULT 60,
  is_scheduled INTEGER NOT NULL DEFAULT 1,
  settings TEXT NOT NULL DEFAULT '{}',
  goal TEXT NOT NULL DEFAULT '',
  script TEXT NOT NULL DEFAULT '',
  admin_comment TEXT NOT NULL DEFAULT '',
  internal_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  decided_by INTEGER,
  decided_at INTEGER
);
CREATE TABLE IF NOT EXISTS stream_permissions (
  id TEXT PRIMARY KEY,
  application_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  approved_by INTEGER,
  approved_at INTEGER NOT NULL,
  expires_at INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  used_at INTEGER,
  stream_id INTEGER,
  revoked_by INTEGER,
  revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS streams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  application_id INTEGER,
  permission_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other',
  cover_url TEXT,
  status TEXT NOT NULL DEFAULT 'live',
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  peak_viewers INTEGER NOT NULL DEFAULT 0,
  total_views INTEGER NOT NULL DEFAULT 0,
  chat_messages INTEGER NOT NULL DEFAULT 0,
  end_reason TEXT,
  ended_by INTEGER,
  chat_restricted INTEGER NOT NULL DEFAULT 0,
  camera_enabled INTEGER NOT NULL DEFAULT 1,
  mic_enabled INTEGER NOT NULL DEFAULT 1,
  record_requested INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS stream_viewers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stream_id INTEGER NOT NULL,
  user_id INTEGER,
  session_key TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  left_at INTEGER
);
CREATE TABLE IF NOT EXISTS stream_chat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stream_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published',
  deleted_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stream_moderators (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stream_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  assigned_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stream_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stream_id INTEGER NOT NULL,
  from_user INTEGER,
  to_user INTEGER,
  type TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS private_message_access_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  report_id INTEGER,
  conversation_id INTEGER,
  action TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS moderation_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS view_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  seconds INTEGER NOT NULL DEFAULT 8,
  starts_at INTEGER NOT NULL DEFAULT 0,
  ends_at INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  target_type TEXT,
  target_id INTEGER,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stream_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  application_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
`;

const DEFAULT_RULES = [
  ['general', 'Общие правила VEXO', 'VEXO — открытая платформа. Уважайте других людей, соблюдайте законы и не используйте сервис для причинения вреда. Регистрируясь, вы принимаете эти правила.'],
  ['communication', 'Правила общения', 'Общайтесь уважительно. Запрещены оскорбления, унижения, дискриминация по любому признаку и намеренное разжигание конфликтов.'],
  ['video', 'Правила публикации видео', 'Загружайте только собственные или законно используемые материалы. Указывайте реальные названия и обложки без вводящего в заблуждение содержания.'],
  ['comments', 'Правила комментариев', 'Комментарии должны относиться к содержанию публикации. Спам, реклама сторонних сервисов и травля в комментариях запрещены.'],
  ['messages', 'Правила личных сообщений', 'Личные сообщения видны только участникам диалога. Запрещены угрозы, мошенничество, массовые рассылки и отправка нежелательных файлов.'],
  ['streams', 'Правила стримов', 'Трансляция начинается только после одобрения заявки владельцем. Одно разрешение — один эфир. Запрещены трансляции без согласия участников и нарушение авторских прав.'],
  ['safety', 'Правила безопасности', 'Не публикуйте чужие персональные данные, адреса, документы и номера. Сообщайте о подозрительных аккаунтах через раздел жалоб.'],
  ['copyright', 'Авторские права', 'Используйте только свои материалы или контент с разрешения правообладателя. Нарушения рассматриваются по жалобе правообладателя.'],
  ['fraud', 'Запрет мошенничества и спама', 'Запрещены фишинг, финансовые схемы, продажа аккаунтов, накрутка подписчиков и автоматические массовые действия.'],
  ['abuse', 'Запрет угроз и травли', 'Угрозы физической расправой, преследование и скоординированная травля приводят к блокировке аккаунта и передаче данных правоохранительным органам при необходимости.'],
  ['privacy', 'Защита личных данных', 'Платформа не предоставляет произвольный доступ к перепискам. Просмотр контекста возможен только в рамках обоснованной жалобы и фиксируется в журнале доступа.'],
  ['responsibility', 'Ответственность за нарушения', 'Меры: предупреждение, ограничение функций, скрытие контента, временная или постоянная блокировка. Тяжесть нарушения определяет модерация.'],
  ['appeals', 'Порядок подачи жалоб', 'Жалоба подаётся из профиля, публикации, сообщения или трансляции. Укажите причину и при необходимости приложите ссылку. Решение можно оспорить через поддержку.'],
];

const DEFAULT_STREAM_CATEGORIES = [
  ['gaming', 'Игры'], ['music', 'Музыка'], ['talk', 'Общение'], ['tech', 'Технологии'],
  ['news', 'Новости'], ['sport', 'Спорт'], ['creative', 'Творчество'], ['education', 'Обучение'],
  ['other', 'Другое'],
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
  return db.getRowsModified();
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
  db.run(EXTRA_SCHEMA);
  ensureColumns();
  seed();
  seedExtras();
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

function ensureColumns() {
  const wanted = [
    ['streams', 'camera_enabled', 'INTEGER NOT NULL DEFAULT 1'],
    ['streams', 'mic_enabled', 'INTEGER NOT NULL DEFAULT 1'],
    ['users', 'network_admin', 'INTEGER NOT NULL DEFAULT 0'],
  ];
  wanted.forEach(([table, column, definition]) => {
    let names = [];
    try {
      const info = db.exec(`PRAGMA table_info(${table})`);
      names = info.length ? info[0].values.map((row) => String(row[1])) : [];
    } catch (err) {
      names = [];
    }
    if (names.length && !names.includes(column)) {
      try { db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`); } catch (err) { /* уже есть */ }
    }
  });
}

function seedExtras() {
  const now = Date.now();
  if (!get('SELECT id FROM rules LIMIT 1')) {
    DEFAULT_RULES.forEach(([section, title, body], index) => {
      run('INSERT INTO rules (section, title, body, position, status, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
        [section, title, body, index, 'published', now, now]);
    });
  }
  const sectionNames = {
    general: 'Общие положения', communication: 'Общение', video: 'Видео', comments: 'Комментарии',
    messages: 'Личные сообщения', streams: 'Трансляции', safety: 'Безопасность', copyright: 'Авторские права',
    fraud: 'Мошенничество и спам', abuse: 'Угрозы и травля', privacy: 'Личные данные',
    responsibility: 'Ответственность', appeals: 'Жалобы',
  };
  Object.entries(sectionNames).forEach(([key, name], index) => {
    if (!get('SELECT key FROM rule_sections WHERE key = ?', [key])) {
      run('INSERT INTO rule_sections (key, name, position, closed, notice, updated_at) VALUES (?, ?, ?, 0, \'\', ?)', [key, name, index, now]);
    }
  });
  if (!setting('stream_categories')) setSetting('stream_categories', DEFAULT_STREAM_CATEGORIES.map(([key, label]) => ({ key, label })));
  if (setting('streams_enabled') === null) setSetting('streams_enabled', true);
  if (setting('streams_chat_default') === null) setSetting('streams_chat_default', true);
  if (setting('streams_recordings') === null) setSetting('streams_recordings', false);
  if (setting('streams_require_agreement') === null) setSetting('streams_require_agreement', true);
  if (setting('rules_closed') === null) setSetting('rules_closed', false);
}

module.exports = {
  initDb, run, all, get, insert, transaction, setting, setSetting, saveNow, close, restoreFrom, DB_PATH,
};
