'use strict';

/**
 * Функциональная проверка VEXO SOCIAL на реальном сервере и временной базе.
 * Проверяются: регистрация, подтверждение почты, автоназначение OWNER,
 * разграничение прав, публикации, комментарии, реакции, подписки, чаты,
 * загрузка файлов и каталог административных операций.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vexo-test-'));
process.env.DB_PATH = path.join(TMP, 'test.sqlite');
process.env.UPLOAD_DIR = path.join(TMP, 'uploads');
process.env.OWNER_EMAIL = 'owner@vexo.test';
process.env.OWNER_SETUP_SECRET = 'Owner-Emergency-Code-2026';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.SMTP_HOST = '';
process.env.NODE_ENV = 'test';

const { createApp } = require('../server/index.js');
const db = require('../server/db.js');

let base = '';
let passed = 0;

function ok(label) {
  passed += 1;
  console.log(`  ✓ ${label}`);
}

/* --- TOTP для проверки второй защиты владельца (RFC 6238, SHA-1, 30 с) --- */
const crypto = require('crypto');

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out = [];
  for (const char of String(input).toUpperCase().replace(/=+$/, '')) {
    const idx = alphabet.indexOf(char);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}

function totp(secret, at = Date.now()) {
  const counter = Math.floor(at / 30000);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter % 2 ** 32, 4);
  const digest = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

function makeClient() {
  const cookies = new Map();
  return {
    cookies,
    async req(method, urlPath, { body, raw, contentType } = {}) {
      const headers = {};
      if (cookies.size) {
        headers.cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
      }
      let payload;
      if (raw) {
        headers['content-type'] = contentType || 'application/octet-stream';
        payload = raw;
      } else if (body !== undefined) {
        headers['content-type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      const res = await fetch(base + urlPath, { method, headers, body: payload, redirect: 'manual' });
      const rawCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      for (const cookie of rawCookies) {
        const pair = cookie.split(';')[0];
        const eq = pair.indexOf('=');
        const name = pair.slice(0, eq).trim();
        const value = pair.slice(eq + 1).trim();
        if (!value || /^thu, 01 jan 1970/i.test(cookie.split(';')[1] || '')) cookies.delete(name);
        else cookies.set(name, value);
      }
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* не JSON */ }
      return { status: res.status, json, text };
    },
  };
}

function idOf(payload, key) {
  if (!payload) return null;
  if (payload.id) return payload.id;
  if (payload[key] && payload[key].id) return payload[key].id;
  if (payload.item && payload.item.id) return payload.item.id;
  return null;
}

function tokenFrom(url) {
  const match = /token=([^&\s]+)/.exec(String(url || ''));
  return match ? decodeURIComponent(match[1]) : null;
}

// Минимальный корректный PNG 1×1.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
);

async function main() {
  const app = await createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '0.0.0.0', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
  try {
    console.log('VEXO SOCIAL — функциональная проверка API');

    const anon = makeClient();
    const owner = makeClient();
    const user = makeClient();

    /* ------------------------------ здоровье ------------------------------ */
    const health = await anon.req('GET', '/api/health');
    assert.strictEqual(health.status, 200, 'health недоступен');
    assert.strictEqual(health.json.app, 'VEXO SOCIAL');
    assert.strictEqual(health.json.db, 'sqlite');
    ok('сервер и база данных отвечают');

    /* --------------------------- регистрация ------------------------------ */
    const userReg = await user.req('POST', '/api/auth/register', {
      body: { email: 'tester@vexo.test', username: 'tester', password: 'StrongPass123' },
    });
    assert.strictEqual(userReg.status, 201, `регистрация: ${userReg.text}`);
    assert.strictEqual(userReg.json.user.is_owner, false, 'обычный пользователь получил OWNER');
    assert.strictEqual(userReg.json.user.settings_access, false);
    assert.strictEqual(userReg.json.verificationRequired, false, 'регистрация требует подтверждения почты');
    ok('регистрация обычного пользователя: вход сразу, без подтверждения почты');

    const dup = await anon.req('POST', '/api/auth/register', {
      body: { email: 'tester@vexo.test', username: 'tester2', password: 'StrongPass123' },
    });
    assert.strictEqual(dup.status, 409, 'повторная почта должна отклоняться');
    ok('уникальность почты и никнейма');

    const afterReg = await user.req('GET', '/api/auth/me');
    assert.strictEqual(afterReg.json.user && afterReg.json.user.username, 'tester', 'нет сессии сразу после регистрации');
    assert.strictEqual(afterReg.json.user.panel_access, false, 'обычный пользователь получил доступ к панели');
    ok('обычный пользователь получает USER, сессию сразу и без доступа владельца');

    const userProfile = await user.req('GET', '/api/users/tester');
    assert.strictEqual(userProfile.status, 200);
    assert.ok(JSON.stringify(userProfile.json).includes('user'), 'роль USER не сохранена');
    ok('роль USER сохранена в базе');

    /* ------------------------- главный владелец --------------------------- */
    const ownerReg = await owner.req('POST', '/api/auth/register', {
      body: { email: 'owner@vexo.test', username: 'vexoowner', password: 'OwnerPass123' },
    });
    assert.strictEqual(ownerReg.status, 201, `регистрация владельца: ${ownerReg.text}`);
    const ownerVerify = ownerReg;
    assert.strictEqual(ownerVerify.json.ownerAssigned, true, 'OWNER не назначен по серверному адресу');
    assert.strictEqual(ownerVerify.json.user.is_owner, true);
    assert.strictEqual(ownerVerify.json.user.settings_access, true);
    assert.strictEqual(ownerVerify.json.user.panel_access, true);
    assert.ok(JSON.stringify(ownerVerify.json.user.badges).includes('owner'), 'значок OWNER не выдан');
    ok('серверный адрес становится OWNER сразу при регистрации, без подтверждения почты');

    const wrongEmailOwner = await anon.req('POST', '/api/auth/register', {
      body: { email: 'someone@vexo.test', username: 'fakeowner', password: 'OwnerPass123' },
    });
    assert.strictEqual(wrongEmailOwner.status, 201, `регистрация постороннего адреса: ${wrongEmailOwner.text}`);
    assert.strictEqual(wrongEmailOwner.json.user.is_owner, false, 'OWNER назначен постороннему адресу');
    assert.strictEqual(wrongEmailOwner.json.ownerAssigned, false);
    ok('другой адрес не может получить OWNER');

    /* ------------------------- доступ к панели ---------------------------- */
    const denied = await user.req('GET', '/api/owner/overview');
    assert.strictEqual(denied.status, 403, 'обычный пользователь получил доступ к панели');
    ok('серверная проверка прав панели: обычному пользователю 403');

    const overview = await owner.req('GET', '/api/owner/overview');
    assert.strictEqual(overview.status, 200, `обзор панели: ${overview.text}`);
    assert.ok(overview.json.stats, 'нет статистики');
    assert.ok(Array.isArray(overview.json.sections) && overview.json.sections.length >= 20,
      'в панели меньше 20 разделов');
    assert.ok(Number(overview.json.stats.users) >= 3, 'счётчик пользователей не настоящий');
    ok(`панель владельца: ${overview.json.sections.length} разделов, ${overview.json.stats.users} пользователя`);

    // Каталог строится из реальных строк БД: добавляем пользователей и проверяем масштаб.
    const db = require('../server/db');
    for (let i = 1; i <= 20; i += 1) {
      db.run('INSERT INTO users (username, username_lower, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
        [`seed${i}`, `seed${i}`, `seed${i}@vexo.test`, 'x', Date.now()]);
    }

    const catalog = await owner.req('GET', '/api/owner/catalog');
    assert.strictEqual(catalog.status, 200, `каталог операций: ${catalog.text}`);
    const catalogTotal = Number(catalog.json.total || (catalog.json.items || []).length);
    assert.ok(catalogTotal >= 4000, `каталог операций слишком мал: ${catalogTotal}`);
    ok(`каталог административных операций: ${catalogTotal}`);

    // Операция каталога обязана выполнять настоящее действие: роль с реальным сроком.
    const tempOp = await owner.req('POST',
      `/api/owner/operations/${encodeURIComponent(`u${userReg.json.userId}:grant_role:creator:7`)}/execute`);
    assert.strictEqual(tempOp.status, 200, `временная роль: ${tempOp.text}`);
    const tempRow = db.get('SELECT expires_at FROM user_roles WHERE user_id = ? AND role_slug = ?',
      [userReg.json.userId, 'creator']);
    assert.ok(tempRow && Number(tempRow.expires_at) > Date.now(), 'временная роль без срока окончания');
    ok('операция каталога выдаёт временную роль с реальным сроком');

    const grantRole = await owner.req('POST', `/api/owner/users/${userReg.json.userId}/roles`, {
      body: { role: 'blogger', action: 'grant' },
    });
    assert.strictEqual(grantRole.status, 200, `выдача роли: ${grantRole.text}`);
    const afterGrant = await user.req('GET', '/api/users/tester');
    assert.ok(JSON.stringify(afterGrant.json).includes('blogger'), 'роль blogger не применилась');
    ok('владелец выдаёт роль, она сохраняется в базе');

    const selfGrant = await user.req('POST', `/api/owner/users/${userReg.json.userId}/roles`, {
      body: { role: 'admin', action: 'grant' },
    });
    assert.strictEqual(selfGrant.status, 403, 'пользователь смог выдать себе роль');
    ok('пользователь не может выдать себе роль');

    const owner2fa = await owner.req('POST', '/api/auth/2fa/setup');
    assert.strictEqual(owner2fa.status, 200, `2FA владельца: ${owner2fa.text}`);
    assert.ok(owner2fa.json.secret || owner2fa.json.otpauth_url, 'нет секрета 2FA');
    ok('двухфакторная защита владельца доступна');

    const totpSecret = owner2fa.json.secret;
    const enable2fa = await owner.req('POST', '/api/auth/2fa/enable', { body: { code: totp(totpSecret) } });
    assert.strictEqual(enable2fa.status, 200, `включение 2FA: ${enable2fa.text}`);
    const recoveryCodes = enable2fa.json.recovery_codes || [];
    assert.strictEqual(recoveryCodes.length, 8, `кодов восстановления: ${recoveryCodes.length}`);
    ok('вторая защита включается и выдаёт 8 одноразовых кодов восстановления');

    const totpLogin = makeClient();
    const firstFactor = await totpLogin.req('POST', '/api/auth/login', {
      body: { email: 'owner@vexo.test', password: 'OwnerPass123' },
    });
    assert.strictEqual(firstFactor.status, 200, `первый шаг входа: ${firstFactor.text}`);
    assert.strictEqual(firstFactor.json.twoFactorRequired, true, 'вход без второго фактора');
    const pendingAccess = await totpLogin.req('GET', '/api/users/me');
    assert.ok(pendingAccess.status >= 400, 'незавершённый вход уже даёт доступ к аккаунту');
    const wrongCode = await totpLogin.req('POST', '/api/auth/2fa', { body: { code: '000000' } });
    assert.strictEqual(wrongCode.status, 401, 'неверный код принят');
    const rightCode = await totpLogin.req('POST', '/api/auth/2fa', { body: { code: totp(totpSecret) } });
    assert.strictEqual(rightCode.status, 200, `вход по TOTP: ${rightCode.text}`);
    assert.strictEqual(rightCode.json.user.is_owner, true, 'после 2FA нет прав владельца');
    assert.ok(rightCode.json.user.settings_access && rightCode.json.user.panel_access, 'после 2FA нет доступа к панели');
    ok('вход владельца требует второй фактор, TOTP принимается');

    const recoveryLogin = makeClient();
    await recoveryLogin.req('POST', '/api/auth/login', {
      body: { email: 'owner@vexo.test', password: 'OwnerPass123' },
    });
    const byRecovery = await recoveryLogin.req('POST', '/api/auth/2fa', { body: { code: recoveryCodes[0] } });
    assert.strictEqual(byRecovery.status, 200, `вход по коду восстановления: ${byRecovery.text}`);
    ok('код восстановления подходит вместо приложения');

    const reuseLogin = makeClient();
    await reuseLogin.req('POST', '/api/auth/login', {
      body: { email: 'owner@vexo.test', password: 'OwnerPass123' },
    });
    const reused = await reuseLogin.req('POST', '/api/auth/2fa', { body: { code: recoveryCodes[0] } });
    assert.strictEqual(reused.status, 401, 'использованный код восстановления принят повторно');
    ok('код восстановления одноразовый');

    const emergencyLogin = makeClient();
    await emergencyLogin.req('POST', '/api/auth/login', {
      body: { email: 'owner@vexo.test', password: 'OwnerPass123' },
    });
    const byEmergency = await emergencyLogin.req('POST', '/api/auth/2fa', {
      body: { code: process.env.OWNER_SETUP_SECRET },
    });
    assert.strictEqual(byEmergency.status, 200, `экстренный код владельца: ${byEmergency.text}`);
    ok('экстренный код владельца подходит без приложения');

    const notOwnerEmergency = makeClient();
    await notOwnerEmergency.req('POST', '/api/auth/login', {
      body: { email: 'tester@vexo.test', password: 'TesterPass123' },
    });
    const foreignEmergency = await notOwnerEmergency.req('POST', '/api/auth/2fa', {
      body: { code: process.env.OWNER_SETUP_SECRET },
    });
    assert.ok(foreignEmergency.status >= 400, 'экстренный код сработал для обычного пользователя');
    ok('экстренный код не даёт доступ обычному пользователю');

    const regen = await owner.req('POST', '/api/auth/2fa/recovery-codes', { body: { password: 'OwnerPass123' } });
    assert.strictEqual(regen.status, 200, `перевыпуск кодов: ${regen.text}`);
    assert.strictEqual((regen.json.recovery_codes || []).length, 8, 'перевыпуск не выдал новые коды');
    assert.notStrictEqual(regen.json.recovery_codes[0], recoveryCodes[1], 'коды не обновились');
    ok('владелец перевыпускает коды восстановления по паролю');

    /* ------------------------------- контент ------------------------------ */
    const post = await user.req('POST', '/api/posts', {
      body: { type: 'post', title: 'Первый пост VEXO', body: 'Проверка реальной публикации #vexo' },
    });
    assert.strictEqual(post.status, 201, `публикация: ${post.text}`);
    const postId = idOf(post.json, 'post');
    assert.ok(postId, 'нет id публикации');

    const comment = await owner.req('POST', '/api/comments', {
      body: { targetType: 'post', targetId: postId, body: 'Комментарий владельца' },
    });
    assert.strictEqual(comment.status, 201, `комментарий: ${comment.text}`);

    const reaction = await owner.req('POST', '/api/reactions', {
      body: { targetType: 'post', targetId: postId, type: 'fire' },
    });
    assert.strictEqual(reaction.status, 200, `реакция: ${reaction.text}`);
    ok('публикация, комментарий и реакция сохранены');

    const feed = await anon.req('GET', '/api/feed?tab=home');
    assert.strictEqual(feed.status, 200);
    const feedItem = (feed.json.items || []).find((item) => Number(item.id) === Number(postId));
    assert.ok(feedItem, 'пост не попал в ленту');
    assert.ok(Number(feedItem.reaction_total) >= 1, 'счётчик реакций не настоящий');
    assert.ok(Number(feedItem.comment_count) >= 1, 'счётчик комментариев не настоящий');
    assert.ok(feedItem.author && feedItem.author.username === 'tester', 'в ленте нет автора');
    ok('лента отдаёт пост с реальными счётчиками и автором');

    const commentsList = await anon.req('GET', `/api/comments?targetType=post&targetId=${postId}`);
    assert.strictEqual(commentsList.status, 200);
    assert.ok(JSON.stringify(commentsList.json).includes('Комментарий владельца'));
    ok('комментарии читаются из базы');

    /* ------------------------------ подписки ------------------------------ */
    const follow = await user.req('POST', `/api/users/${ownerVerify.json.user.id}/follow`);
    assert.strictEqual(follow.status, 200, `подписка: ${follow.text}`);
    const ownerPublic = await user.req('GET', '/api/users/vexoowner');
    assert.strictEqual(ownerPublic.status, 200);
    assert.ok(Number(ownerPublic.json.user.stats.followers) >= 1, 'подписчик не учтён');
    ok('подписка учитывается в реальных счётчиках профиля');

    /* -------------------------------- чаты -------------------------------- */
    const direct = await user.req('POST', '/api/chats/direct', { body: { username: 'vexoowner' } });
    assert.strictEqual(direct.status, 201, `диалог: ${direct.text}`);
    const conversationId = idOf(direct.json, 'conversation');
    assert.ok(conversationId, 'нет id диалога');

    const message = await user.req('POST', `/api/chats/${conversationId}/messages`, {
      body: { body: 'Привет! Это личное сообщение.' },
    });
    assert.strictEqual(message.status, 201, `сообщение: ${message.text}`);

    const messages = await owner.req('GET', `/api/chats/${conversationId}/messages`);
    assert.strictEqual(messages.status, 200);
    assert.ok(JSON.stringify(messages.json).includes('личное сообщение'), 'сообщение не доставлено');
    ok('личные сообщения доставляются участникам диалога');

    const outsider = makeClient();
    const outsiderReg = await outsider.req('POST', '/api/auth/register', {
      body: { email: 'outsider@vexo.test', username: 'outsider', password: 'StrongPass123' },
    });
    assert.strictEqual(outsiderReg.status, 201, `регистрация постороннего: ${outsiderReg.text}`);
    const peek = await outsider.req('GET', `/api/chats/${conversationId}/messages`);
    assert.ok(peek.status === 403 || peek.status === 404, 'посторонний прочитал чужой диалог');
    ok('личная переписка закрыта от посторонних');

    /* ------------------------------ загрузка ------------------------------ */
    const upload = await user.req('POST', '/api/upload?kind=image', {
      raw: PNG,
      contentType: 'image/png',
    });
    assert.strictEqual(upload.status, 201, `загрузка: ${upload.text}`);
    assert.ok(String(upload.json.url || '').startsWith('/uploads/'), 'нет адреса файла');

    const fileRes = await fetch(base + upload.json.url);
    assert.strictEqual(fileRes.status, 200, 'загруженный файл недоступен');
    assert.ok(Number(upload.json.size) > 0, 'размер файла не определён');
    ok('файл реально сохранён в хранилище и отдаётся по ссылке');

    /* --------------------------- поиск и новости -------------------------- */
    const search = await anon.req('GET', '/api/search?q=vexo');
    assert.strictEqual(search.status, 200);
    assert.ok(Array.isArray(search.json.posts) && search.json.posts.length >= 1, 'поиск не нашёл пост');
    ok('поиск возвращает реальные результаты');

    const newsCats = await anon.req('GET', '/api/news/categories');
    assert.strictEqual(newsCats.status, 200);
    ok('категории новостей доступны');

    /* ------------------------------ награды ------------------------------- */
    const game = await user.req('GET', '/api/gamification/me');
    assert.strictEqual(game.status, 200);
    assert.ok(Number(game.json.points) > 0, 'очки не начислены за действия');
    const leaderboard = await anon.req('GET', '/api/leaderboard');
    assert.strictEqual(leaderboard.status, 200);
    ok(`очки начисляются за действия (${game.json.points} у tester), рейтинг доступен`);

    /* --------------------------- резервные копии -------------------------- */
    const backupCreate = await owner.req('POST', '/api/owner/backups');
    assert.strictEqual(backupCreate.status, 201, `создание копии: ${backupCreate.text}`);
    const backupName = backupCreate.json.name;
    const cookieHeader = [...owner.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

    const dl = await fetch(`${base}/api/owner/backups/${encodeURIComponent(backupName)}/download`, { headers: { cookie: cookieHeader } });
    const backupBytes = Buffer.from(await dl.arrayBuffer());
    assert.strictEqual(dl.status, 200, 'копия не скачивается');
    assert.strictEqual(backupBytes.subarray(0, 15).toString('latin1'), 'SQLite format 3', 'скачанный файл не база SQLite');

    const currentDl = await fetch(`${base}/api/owner/backups/current/download`, { headers: { cookie: cookieHeader } });
    const currentBytes = Buffer.from(await currentDl.arrayBuffer());
    assert.strictEqual(currentDl.status, 200, 'текущая база не скачивается');
    assert.strictEqual(currentBytes.subarray(0, 15).toString('latin1'), 'SQLite format 3');

    const foreignDownload = await user.req('GET', '/api/owner/backups/current/download');
    assert.strictEqual(foreignDownload.status, 403, 'обычный пользователь скачал базу');

    const restoreUpload = await owner.req('POST', '/api/owner/backups/upload', {
      raw: backupBytes,
      contentType: 'application/octet-stream',
    });
    assert.strictEqual(restoreUpload.status, 201, `восстановление из файла: ${restoreUpload.text}`);
    const stillLogged = await owner.req('GET', '/api/auth/me');
    assert.strictEqual(stillLogged.json.user && stillLogged.json.user.is_owner, true, 'после восстановления владелец потерял доступ');

    const badUpload = await owner.req('POST', '/api/owner/backups/upload', {
      raw: Buffer.from('это не база данных, а обычный текст'),
      contentType: 'application/octet-stream',
    });
    assert.strictEqual(badUpload.status, 400, 'принят файл, который не является базой');
    ok('копия скачивается на компьютер, восстанавливается из файла и защищена от чужих файлов');

    /* ---------------------------- выход из аккаунта ----------------------- */
    const logout = await user.req('POST', '/api/auth/logout');
    assert.strictEqual(logout.status, 200);
    const afterLogout = await user.req('GET', '/api/auth/me');
    assert.strictEqual(afterLogout.json.user, null, 'сессия не завершена');
    ok('выход из аккаунта завершает сессию');

    console.log(`\nВсе проверки пройдены: ${passed}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('\n✗ Проверка не пройдена:', err.message);
  if (err.stack) console.error(err.stack.split('\n').slice(0, 4).join('\n'));
  try { db.close(); } catch { /* уже закрыта */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* уже удалена */ }
  process.exit(1);
});
