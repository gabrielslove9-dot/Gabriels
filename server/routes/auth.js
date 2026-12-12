'use strict';

const express = require('express');
const db = require('../db');
const config = require('../config');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const game = require('../lib/gamification');

const router = express.Router();

function origin(req) {
  if (config.PUBLIC_URL) return config.PUBLIC_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  return `${proto}://${req.get('host')}`;
}

function sessionPayload(user) {
  return {
    user: perms.publicUser(user, {
      email: user.email,
      email_verified: !!user.email_verified,
      privacy: perms.safeJson(user.privacy, {}),
      ads_per_hour: user.ads_per_hour,
      totp_enabled: !!user.totp_enabled,
      permissions: Array.from(perms.permissionsFor(user.id)),
      is_owner: perms.isOwner(user.id),
      settings_access: perms.hasPermission(user.id, 'settings.access') || perms.isOwner(user.id),
      panel_access: perms.hasPermission(user.id, 'panel.access') || perms.isOwner(user.id),
    }),
    mail_mode: auth.mailModeName(),
    owner_email_configured: config.OWNER_EMAIL,
  };
}

/** Выдать роль OWNER по серверному адресу — единственный автоматический путь. */
function grantOwnerIfConfigured(user, ip) {
  if (!config.isOwnerEmail(user.email)) return false;
  const now = Date.now();
  if (!perms.roleRow('owner')) return false;
  const existing = db.get('SELECT user_id FROM user_roles WHERE user_id = ? AND role_slug = ?', [user.id, 'owner']);
  if (!existing) {
    db.run('INSERT INTO user_roles (user_id, role_slug, granted_by, granted_at, expires_at) VALUES (?, ?, NULL, ?, NULL)',
      [user.id, 'owner', now]);
  }
  // Адрес владельца задан в защищённой конфигурации сервера, поэтому подтверждение почты
  // для него не требуется: владелец не должен зависеть от почтового сервера.
  db.run('UPDATE users SET is_owner = 1, ads_per_hour = 0, email_verified = 1, verify_token = NULL, verify_expires = NULL WHERE id = ?', [user.id]);
  db.run('INSERT OR IGNORE INTO user_badges (user_id, type, label, color, granted_by, granted_at) VALUES (?, ?, ?, ?, NULL, ?)',
    [user.id, 'owner', 'OWNER', '#fbbf24', now]);
  perms.logAudit(user.id, 'owner.auto_assigned', 'user', user.id, { email: user.email }, ip);
  game.notify(user.id, { type: 'owner', text: 'Вам назначена роль OWNER. Доступна OWNER PANEL.' });
  return true;
}

/* ------------------------------- регистрация ----------------------------- */

router.post('/register', auth.rateLimit({ windowMs: 10 * 60 * 1000, max: 12, keyPrefix: 'register' }), async (req, res) => {
  if (!db.setting('registration_open', true)) {
    return res.status(403).json({ error: 'Регистрация временно закрыта администрацией.' });
  }
  const netFlags = require('../lib/network').flags();
  if (netFlags.maintenance) {
    return res.status(503).json({ error: 'На платформе технические работы: регистрация временно недоступна.' });
  }
  if (netFlags.registration_closed) {
    return res.status(403).json({ error: 'Регистрация временно закрыта администрацией VEXO.' });
  }
  const username = auth.validateUsername(req.body.username);
  if (!username.ok) return res.status(400).json({ error: username.error });
  const email = auth.validateEmail(req.body.email);
  if (!email.ok) return res.status(400).json({ error: email.error });
  const password = auth.validatePassword(req.body.password);
  if (!password.ok) return res.status(400).json({ error: password.error });

  if (db.get('SELECT id FROM users WHERE username_lower = ?', [username.value.toLowerCase()])) {
    return res.status(409).json({ error: 'Этот никнейм уже занят.' });
  }
  if (db.get('SELECT id FROM users WHERE email = ?', [email.value])) {
    return res.status(409).json({ error: 'Аккаунт с этой почтой уже существует. Войдите или восстановите пароль.' });
  }

  const now = Date.now();
  const userId = db.insert(
    `INSERT INTO users (username, username_lower, email, password_hash, birth_date, email_verified,
      privacy, status, points, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, 'active', 0, ?)`,
    [
      username.value, username.value.toLowerCase(), email.value, auth.hashPassword(password.value),
      auth.cleanText(req.body.birthDate, 10) || null,
      JSON.stringify({ profilePublic: true, showFollowers: true, allowMessages: 'everyone', showSaved: false }),
      now,
    ],
  );
  db.run('INSERT OR IGNORE INTO user_roles (user_id, role_slug, granted_by, granted_at, expires_at) VALUES (?, ?, NULL, ?, NULL)',
    [userId, 'user', now]);
  game.award(userId, game.POINTS.register, 'register');
  perms.logAudit(userId, 'user.register', 'user', userId, { username: username.value }, req.ip);

  // Подтверждение почты не требуется никому: регистрация сразу создаёт сессию.
  // Владелец с серверного адреса получает роль OWNER тем же запросом.
  const ownerAssigned = grantOwnerIfConfigured({ id: userId, email: email.value }, req.ip);
  const { token: sessionToken } = auth.createSession(userId, req, { twofa: 1 });
  auth.setSessionCookie(res, sessionToken);
  db.run('UPDATE users SET last_login_at = ? WHERE id = ?', [Date.now(), userId]);
  const freshUser = db.get('SELECT * FROM users WHERE id = ?', [userId]);
  return res.status(201).json({
    ok: true,
    userId,
    ownerAssigned,
    verificationRequired: false,
    message: ownerAssigned
      ? 'Аккаунт создан: вам назначена роль OWNER. Подтверждение почты не требуется.'
      : 'Аккаунт создан, вы вошли в систему. Подтверждение почты не требуется.',
    ...sessionPayload(freshUser),
  });
});

router.post('/verify', auth.rateLimit({ windowMs: 10 * 60 * 1000, max: 20, keyPrefix: 'verify' }), (req, res) => {
  const token = auth.cleanText(req.body.token, 200);
  if (!token) return res.status(400).json({ error: 'Токен не указан.' });
  const user = db.get('SELECT * FROM users WHERE verify_token = ?', [token]);
  if (!user) return res.status(400).json({ error: 'Ссылка недействительна или уже использована.' });
  if (user.verify_expires && Number(user.verify_expires) < Date.now()) {
    return res.status(400).json({ error: 'Срок действия ссылки истёк. Запросите новую.' });
  }
  db.run('UPDATE users SET email_verified = 1, verify_token = NULL, verify_expires = NULL WHERE id = ?', [user.id]);
  game.award(user.id, game.POINTS.verify_email, 'verify_email');
  // Роль OWNER проверяется по записи ПОСЛЕ установки email_verified.
  const verifiedUser = db.get('SELECT * FROM users WHERE id = ?', [user.id]);
  const becameOwner = grantOwnerIfConfigured(verifiedUser, req.ip);
  const fresh = db.get('SELECT * FROM users WHERE id = ?', [user.id]);
  const { token: sessionToken } = auth.createSession(user.id, req, { twofa: 1 });
  auth.setSessionCookie(res, sessionToken);
  db.run('UPDATE users SET last_login_at = ? WHERE id = ?', [Date.now(), user.id]);
  perms.logAudit(user.id, 'user.email_verified', 'user', user.id, { becameOwner }, req.ip);
  return res.json({ ok: true, becameOwner, ...sessionPayload(fresh) });
});

router.post('/resend-verification', auth.rateLimit({ windowMs: 10 * 60 * 1000, max: 5, keyPrefix: 'resend' }), async (req, res) => {
  const email = auth.validateEmail(req.body.email);
  if (!email.ok) return res.status(400).json({ error: email.error });
  const user = db.get('SELECT * FROM users WHERE email = ?', [email.value]);
  if (!user || Number(user.email_verified)) {
    return res.json({ ok: true, message: 'Если аккаунт существует и не подтверждён, письмо отправлено.' });
  }
  const token = auth.randomToken(24);
  db.run('UPDATE users SET verify_token = ?, verify_expires = ? WHERE id = ?',
    [token, Date.now() + 24 * 60 * 60 * 1000, user.id]);
  const link = `${origin(req)}/verify?token=${token}`;
  const mail = await auth.sendMail(user.email, 'Подтверждение почты — VEXO SOCIAL',
    `<p>Подтвердите почту: <a href="${link}">${link}</a></p>`);
  return res.json({ ok: true, verification_url: mail.sent ? undefined : link });
});

/* ---------------------------------- вход -------------------------------- */

router.post('/login', auth.rateLimit({ windowMs: 10 * 60 * 1000, max: 15, keyPrefix: 'login' }), (req, res) => {
  const identifier = auth.cleanText(req.body.email || req.body.identifier, 190).toLowerCase();
  const password = String(req.body.password || '');
  if (!identifier || !password) return res.status(400).json({ error: 'Введите почту (или никнейм) и пароль.' });

  const user = db.get('SELECT * FROM users WHERE email = ? OR username_lower = ?', [identifier, identifier]);
  if (!user || !auth.verifyPassword(password, user.password_hash)) {
    perms.logAudit(user ? user.id : null, 'auth.login_failed', 'user', user ? user.id : null, { identifier }, req.ip);
    return res.status(401).json({ error: 'Неверные данные для входа.' });
  }
  if (user.status === 'banned') {
    return res.status(403).json({ error: `Аккаунт заблокирован. Причина: ${user.ban_reason || 'нарушение правил'}.` });
  }
  if (user.status === 'deleted') return res.status(403).json({ error: 'Аккаунт удалён.' });
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Аккаунт приостановлен. Обратитесь в поддержку.' });
  }

  const netState = require('../lib/network').flags();
  if (!require('../lib/network').isAdmin(user.id)) {
    if (netState.maintenance) {
      return res.status(503).json({ error: 'На платформе технические работы. Вход временно недоступен.' });
    }
    if (netState.login_blocked) {
      return res.status(403).json({ error: 'Вход в аккаунты временно закрыт администрацией VEXO.' });
    }
  }

  // Вход под серверным адресом владельца всегда восстанавливает роль OWNER без
  // подтверждения почты — даже если аккаунт был создан раньше.
  grantOwnerIfConfigured(user, req.ip);

  if (Number(user.totp_enabled)) {
    const { token } = auth.createSession(user.id, req, { twofa: 0, ttl: 5 * 60 * 1000 });
    auth.setSessionCookie(res, token, 5 * 60 * 1000);
    return res.json({ ok: true, twoFactorRequired: true, message: 'Введите код из приложения-аутентификатора.' });
  }

  const { token } = auth.createSession(user.id, req, { twofa: 1 });
  auth.setSessionCookie(res, token);
  db.run('UPDATE users SET last_login_at = ? WHERE id = ?', [Date.now(), user.id]);
  game.dailyLogin(user.id);
  perms.logAudit(user.id, 'auth.login', 'user', user.id, {}, req.ip);
  const fresh = db.get('SELECT * FROM users WHERE id = ?', [user.id]);
  return res.json({ ok: true, ...sessionPayload(fresh) });
});

router.post('/2fa', auth.rateLimit({ windowMs: 5 * 60 * 1000, max: 12, keyPrefix: '2fa' }), (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Сессия истекла, войдите снова.' });
  const code = String(req.body.code || '').replace(/\s/g, '');
  const user = db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  let ok = auth.verifyTotp(user.totp_secret, code);
  let method = ok ? 'totp' : null;
  if (!ok) {
    const codes = perms.safeJson(user.recovery_codes, []);
    const hashed = auth.sha256(code.toUpperCase());
    if (codes.includes(hashed)) {
      ok = true;
      method = 'recovery_code';
      db.run('UPDATE users SET recovery_codes = ? WHERE id = ?',
        [JSON.stringify(codes.filter((item) => item !== hashed)), user.id]);
    }
  }
  // Экстренный код владельца — значение OWNER_SETUP_SECRET из защищённой конфигурации сервера.
  // Нужен, если приложение-аутентификатор и коды восстановления недоступны.
  if (!ok && config.OWNER_SETUP_SECRET && perms.isOwner(user.id)) {
    const provided = auth.sha256(code);
    const expected = auth.sha256(String(config.OWNER_SETUP_SECRET).replace(/\s/g, ''));
    if (provided === expected) { ok = true; method = 'owner_emergency_code'; }
  }
  if (!ok) return res.status(401).json({ error: 'Неверный код подтверждения.' });
  db.run('UPDATE sessions SET twofa = 1, expires_at = ? WHERE id = ?',
    [Date.now() + config.SESSION_TTL_MS, auth.sha256(auth.sessionToken(req))]);
  db.run('UPDATE users SET last_login_at = ? WHERE id = ?', [Date.now(), user.id]);
  game.dailyLogin(user.id);
  perms.logAudit(user.id, 'auth.2fa_success', 'user', user.id, { method }, req.ip);
  return res.json({ ok: true, ...sessionPayload(db.get('SELECT * FROM users WHERE id = ?', [user.id])) });
});

router.post('/logout', (req, res) => {
  const token = auth.sessionToken(req);
  if (req.user) perms.logAudit(req.user.id, 'auth.logout', 'user', req.user.id, {}, req.ip);
  auth.destroySession(token);
  auth.clearSessionCookie(res);
  res.json({ ok: true });
});

/* ---------------------------- восстановление ---------------------------- */

router.post('/forgot', auth.rateLimit({ windowMs: 15 * 60 * 1000, max: 6, keyPrefix: 'forgot' }), async (req, res) => {
  const email = auth.validateEmail(req.body.email);
  if (!email.ok) return res.status(400).json({ error: email.error });
  const user = db.get('SELECT * FROM users WHERE email = ?', [email.value]);
  const response = { ok: true, message: 'Если аккаунт существует, письмо со ссылкой отправлено.' };
  if (!user) return res.json(response);

  const issueReset = () => {
    const token = auth.randomToken(24);
    db.run('UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?',
      [token, Date.now() + 60 * 60 * 1000, user.id]);
    return `${origin(req)}/reset?token=${token}`;
  };

  // Ссылку сброса нельзя отдавать в ответе кому угодно: это позволило бы захватить аккаунт.
  // Владельцу она выдаётся только вместе с серверным секретом OWNER_SETUP_SECRET.
  const ownerAccount = config.isOwnerEmail(user.email);
  const secretOk = Boolean(config.OWNER_SETUP_SECRET)
    && String(req.body.secret || '') === config.OWNER_SETUP_SECRET;

  if (!ownerAccount || !secretOk) {
    const link = issueReset();
    await auth.sendMail(user.email, 'Восстановление пароля — VEXO SOCIAL',
      `<p>Сброс пароля: <a href="${link}">${link}</a> (действует 1 час)</p>`);
    perms.logAudit(user.id, 'auth.reset_requested', 'user', user.id, {}, req.ip);
    if (ownerAccount) response.hint = 'Для сброса без почты укажите код владельца.';
    return res.json(response);
  }

  const link = issueReset();
  perms.logAudit(user.id, 'auth.reset_requested_owner_code', 'user', user.id, {}, req.ip);
  response.message = 'Код владельца принят. Задайте новый пароль.';
  response.reset_url = link;
  return res.json(response);
});

router.post('/reset', auth.rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'reset' }), (req, res) => {
  const token = auth.cleanText(req.body.token, 200);
  const password = auth.validatePassword(req.body.password);
  if (!password.ok) return res.status(400).json({ error: password.error });
  const user = db.get('SELECT * FROM users WHERE reset_token = ?', [token]);
  if (!user || !user.reset_expires || Number(user.reset_expires) < Date.now()) {
    return res.status(400).json({ error: 'Ссылка недействительна или истекла.' });
  }
  db.run('UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires = NULL WHERE id = ?',
    [auth.hashPassword(password.value), user.id]);
  db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
  perms.logAudit(user.id, 'auth.password_reset', 'user', user.id, {}, req.ip);
  return res.json({ ok: true, message: 'Пароль обновлён. Войдите с новым паролем.' });
});

/* --------------------------------- профиль ------------------------------- */

router.get('/me', (req, res) => {
  if (!req.user) return res.json({ user: null, mail_mode: auth.mailModeName() });
  return res.json(sessionPayload(req.user));
});

router.post('/2fa/setup', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!perms.isOwner(req.user.id)) return res.status(403).json({ error: 'Двухфакторная защита доступна владельцу.' });
  const secret = auth.generateTotpSecret();
  db.run('UPDATE users SET totp_secret = ? WHERE id = ?', [secret, req.user.id]);
  perms.logAudit(req.user.id, 'owner.2fa_setup_started', 'user', req.user.id, {}, req.ip);
  const uri = auth.totpUri(secret, req.user.email);
  return res.json({
    ok: true,
    secret,
    secret_formatted: secret.replace(/(.{4})/g, '$1 ').trim(),
    uri,
    otpauth: uri,
  });
});

router.post('/2fa/enable', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!perms.isOwner(req.user.id)) return res.status(403).json({ error: 'Недостаточно прав.' });
  const user = db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!user.totp_secret) return res.status(400).json({ error: 'Сначала запустите настройку 2FA.' });
  if (!auth.verifyTotp(user.totp_secret, req.body.code)) {
    return res.status(400).json({ error: 'Код не подходит. Проверьте время на устройстве.' });
  }
  const codes = auth.generateRecoveryCodes();
  const hashed = codes.map((code) => auth.sha256(code));
  db.run('UPDATE users SET totp_enabled = 1, recovery_codes = ? WHERE id = ?', [JSON.stringify(hashed), user.id]);
  perms.logAudit(user.id, 'owner.2fa_enabled', 'user', user.id, {}, req.ip);
  return res.json({ ok: true, recovery_codes: codes });
});

/** Новые одноразовые коды восстановления — только владельцу и только с паролем. */
router.post('/2fa/recovery-codes', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!perms.isOwner(req.user.id)) return res.status(403).json({ error: 'Недостаточно прав.' });
  const user = db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!Number(user.totp_enabled)) return res.status(400).json({ error: 'Сначала включите двухфакторную защиту.' });
  if (!auth.verifyPassword(req.body.password, user.password_hash)) {
    return res.status(401).json({ error: 'Неверный пароль.' });
  }
  const codes = auth.generateRecoveryCodes();
  db.run('UPDATE users SET recovery_codes = ? WHERE id = ?',
    [JSON.stringify(codes.map((item) => auth.sha256(item))), user.id]);
  perms.logAudit(user.id, 'owner.2fa_recovery_regenerated', 'user', user.id, { count: codes.length }, req.ip);
  return res.json({ ok: true, recovery_codes: codes });
});

router.post('/2fa/disable', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!perms.isOwner(req.user.id)) return res.status(403).json({ error: 'Недостаточно прав.' });
  const user = db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!auth.verifyPassword(req.body.password, user.password_hash)) {
    return res.status(401).json({ error: 'Неверный пароль.' });
  }
  db.run('UPDATE users SET totp_enabled = 0, totp_secret = NULL, recovery_codes = ? WHERE id = ?',
    [JSON.stringify([]), user.id]);
  perms.logAudit(user.id, 'owner.2fa_disabled', 'user', user.id, {}, req.ip);
  return res.json({ ok: true });
});

/** Безопасная процедура назначения OWNER уже существующему подтверждённому аккаунту. */
router.post('/owner-claim', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Сначала войдите в аккаунт с серверным адресом владельца.' });
  const user = db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!config.isOwnerEmail(user.email)) {
    perms.logAudit(user.id, 'owner.claim_denied', 'user', user.id, { reason: 'email_mismatch' }, req.ip);
    return res.status(403).json({ error: 'Этот аккаунт не является настроенным аккаунтом владельца.' });
  }
  if (!Number(user.email_verified)) {
    return res.status(403).json({ error: 'Сначала подтвердите электронную почту.' });
  }
  if (config.OWNER_SETUP_SECRET) {
    const secret = String(req.body.secret || '');
    if (secret !== config.OWNER_SETUP_SECRET) {
      perms.logAudit(user.id, 'owner.claim_denied', 'user', user.id, { reason: 'bad_secret' }, req.ip);
      return res.status(403).json({ error: 'Неверный код подтверждения владельца.' });
    }
  }
  grantOwnerIfConfigured(user, req.ip);
  perms.logAudit(user.id, 'owner.claim_success', 'user', user.id, {}, req.ip);
  return res.json({ ok: true, ...sessionPayload(db.get('SELECT * FROM users WHERE id = ?', [user.id])) });
});

module.exports = { router, sessionPayload, grantOwnerIfConfigured, origin };
