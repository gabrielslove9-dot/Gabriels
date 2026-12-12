'use strict';

/**
 * Функциональная проверка VEXO STREAMS, правил платформы и Private Messages Administration.
 * Проверяются: заявка → одобрение OWNER → одноразовое разрешение → запуск эфира,
 * зритель, живой чат, WebRTC-сигналинг, завершение, запрет повторного запуска,
 * отзыв разрешения, права OWNER/DEVELOPER, журнал доступа к перепискам и версии правил.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vexo-streams-'));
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

function makeClient() {
  const cookies = new Map();
  return {
    cookies,
    async req(method, urlPath, { body, headers: extra } = {}) {
      const headers = { ...(extra || {}) };
      if (cookies.size) {
        headers.cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
      }
      let payload;
      if (body !== undefined) {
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
        if (!value) cookies.delete(name);
        else cookies.set(name, value);
      }
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* не JSON */ }
      return { status: res.status, json, text };
    },
  };
}

async function register(client, email, username, password) {
  const res = await client.req('POST', '/api/auth/register', { body: { email, username, password } });
  assert.strictEqual(res.status, 201, `регистрация ${username}: ${res.text}`);
  return res.json;
}

async function main() {
  const app = await createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '0.0.0.0', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;

  try {
    console.log('VEXO STREAMS — функциональная проверка');

    const owner = makeClient();
    const author = makeClient();
    const viewer = makeClient();
    const stranger = makeClient();

    await register(owner, 'owner@vexo.test', 'vexoowner', 'OwnerPass123');
    const authorData = await register(author, 'author@vexo.test', 'streamer', 'StreamPass123');
    const viewerData = await register(viewer, 'viewer@vexo.test', 'viewer1', 'ViewerPass123');
    await register(stranger, 'stranger@vexo.test', 'stranger1', 'StrangerPass123');

    assert.strictEqual(authorData.user.is_owner, false);
    assert.strictEqual(viewerData.user.is_owner, false);

    const categories = await author.req('GET', '/api/streams/categories');
    assert.strictEqual(categories.status, 200, 'категории стримов недоступны');
    assert.ok(categories.json.items.length > 0, 'нет ни одной категории');
    const category = categories.json.items[0].key;

    /* ---------------------------- заявка на эфир --------------------------- */
    const appRes = await author.req('POST', '/api/streams/applications', {
      body: {
        submit: true,
        agreement: true,
        is_scheduled: false,
        title: 'Тестовый эфир VEXO',
        description: 'Проверка полного цикла заявки и одноразового разрешения.',
        category,
        planned_duration: 30,
        tags: ['тест', 'vexo'],
      },
    });
    assert.strictEqual(appRes.status, 201, `заявка не создана: ${appRes.text}`);
    const appId = appRes.json.id;
    assert.ok(appId, 'нет id заявки');
    assert.strictEqual(appRes.json.application.status, 'submitted', 'заявка не отправлена на рассмотрение');
    ok('автор создаёт и отправляет заявку на трансляцию');

    const strangerPanel = await stranger.req('GET', '/api/owner/streams/applications');
    assert.strictEqual(strangerPanel.status, 403, 'обычный пользователь открыл панель стримов');
    ok('обычный пользователь не получает доступ к панели стримов');

    const panel = await owner.req('GET', '/api/owner/streams/applications?status=submitted');
    assert.strictEqual(panel.status, 200, `панель заявок: ${panel.text}`);
    assert.ok(panel.json.items.some((item) => Number(item.id) === Number(appId)), 'заявка не появилась в панели OWNER');
    ok('заявка появляется в панели OWNER');

    /* ----------------------- одобрение и разрешение ------------------------ */
    const approve = await owner.req('POST', `/api/owner/streams/applications/${appId}/decision`, {
      body: { action: 'approve', expires_in_hours: 48 },
    });
    assert.strictEqual(approve.status, 200, `одобрение: ${approve.text}`);
    const permissionId = approve.json.permission_id;
    assert.ok(permissionId, 'разрешение не создано');
    ok('OWNER одобряет ровно один эфир и выдаёт разрешение');

    const mine = await author.req('GET', '/api/streams/mine');
    assert.strictEqual(mine.status, 200);
    const myPermission = mine.json.permissions.find((item) => item.id === permissionId);
    assert.ok(myPermission, 'разрешение не видно автору');
    assert.strictEqual(myPermission.status, 'pending', 'разрешение не ожидает использования');
    assert.strictEqual(mine.json.applications[0].status, 'approved');
    ok('автор видит одобрение и своё разрешение');

    const approvalNotice = await author.req('GET', '/api/notifications');
    assert.strictEqual(approvalNotice.status, 200);
    assert.ok(
      approvalNotice.json.items.some((item) => String(item.text || '').includes('одобрена')),
      'уведомление об одобрении не пришло',
    );
    ok('автор получает уведомление об одобрении');

    /* ------------------------------ запуск эфира --------------------------- */
    const start = await author.req('POST', '/api/streams/start', { body: { permission_id: permissionId } });
    assert.strictEqual(start.status, 201, `запуск эфира: ${start.text}`);
    const streamId = start.json.stream.id;
    assert.strictEqual(start.json.stream.status, 'live');

    const usedPermission = db.get('SELECT status FROM stream_permissions WHERE id = ?', [permissionId]);
    assert.strictEqual(usedPermission.status, 'used', 'разрешение не помечено использованным');
    ok('эфир запускается по разрешению, разрешение атомарно становится использованным');

    const secondStart = await author.req('POST', '/api/streams/start', { body: { permission_id: permissionId } });
    assert.strictEqual(secondStart.status, 409, 'одно разрешение запустило второй эфир');
    ok('повторно использовать разрешение нельзя');

    /* -------------------- контроль эфира владельцем ---------------------- */
    const camOff = await owner.req('POST', `/api/owner/streams/${streamId}/control`, { body: { camera: false } });
    assert.strictEqual(camOff.status, 200, `отключение камеры: ${camOff.text}`);
    assert.strictEqual(camOff.json.stream.camera_enabled, false, 'камера не отключилась');

    const publicAfterCam = await viewer.req('GET', '/api/streams');
    assert.strictEqual(publicAfterCam.status, 200);
    const camRow = (publicAfterCam.json.streams || []).find((item) => Number(item.id) === Number(streamId));
    assert.ok(camRow, 'эфир пропал из списка зрителей');
    assert.strictEqual(camRow.camera_enabled, false, 'зритель не видит отключённую камеру');

    const micOff = await owner.req('POST', `/api/owner/streams/${streamId}/control`, { body: { microphone: false } });
    assert.strictEqual(micOff.status, 200, `отключение микрофона: ${micOff.text}`);
    assert.strictEqual(micOff.json.stream.microphone_enabled, false, 'микрофон не отключился');

    const backOn = await owner.req('POST', `/api/owner/streams/${streamId}/control`, { body: { camera: true, microphone: true } });
    assert.strictEqual(backOn.status, 200);
    assert.strictEqual(backOn.json.stream.camera_enabled, true, 'камера не включилась обратно');
    assert.strictEqual(backOn.json.stream.microphone_enabled, true, 'микрофон не включился обратно');

    const strangerControl = await stranger.req('POST', `/api/owner/streams/${streamId}/control`, { body: { camera: false } });
    assert.strictEqual(strangerControl.status, 403, 'обычный пользователь управляет чужим эфиром');

    const adminMessage = await owner.req('POST', `/api/owner/streams/${streamId}/message`, { body: { body: 'Предупреждение от администрации' } });
    assert.strictEqual(adminMessage.status, 200, `сообщение владельца в чат эфира: ${adminMessage.text}`);
    const chatAfterAdmin = db.get('SELECT body FROM stream_chat WHERE stream_id = ? AND body = ?', [streamId, 'Предупреждение от администрации']);
    assert.ok(chatAfterAdmin, 'сообщение владельца не сохранилось в чате эфира');
    ok('OWNER управляет эфиром: камера, микрофон и сообщение в чат');

    /* --------------------------- зритель и чат ----------------------------- */
    const join = await viewer.req('POST', `/api/streams/${streamId}/join`, { body: { session_key: 'viewer-session' } });
    assert.strictEqual(join.status, 200, `вход зрителя: ${join.text}`);
    assert.strictEqual(join.json.viewers, 1, 'зритель не учтён в счётчике');
    assert.strictEqual(join.json.is_author, false);

    const active = await owner.req('GET', '/api/owner/streams/active');
    assert.strictEqual(active.status, 200);
    const activeRow = active.json.items.find((item) => Number(item.id) === Number(streamId));
    assert.ok(activeRow, 'активный эфир не виден OWNER');
    assert.ok(Number(activeRow.viewers_now) >= 1, 'зритель не отражён в панели');
    assert.strictEqual(activeRow.viewers, 1, 'счётчик зрителей в карточке эфира неверен');
    ok('второй аккаунт подключается как зритель и виден OWNER');

    const chatPost = await viewer.req('POST', `/api/streams/${streamId}/chat`, { body: { body: 'Привет из теста' } });
    assert.strictEqual(chatPost.status, 201, `сообщение чата: ${chatPost.text}`);
    const chatRead = await author.req('GET', `/api/streams/${streamId}/chat`);
    assert.strictEqual(chatRead.status, 200);
    assert.ok(chatRead.json.items.some((item) => item.body === 'Привет из теста'), 'сообщение не сохранилось');
    ok('живой чат сохраняет сообщения зрителей');

    const signal = await viewer.req('POST', `/api/streams/${streamId}/signal`, {
      body: { type: 'request-offer', payload: { reason: 'viewer-ready' } },
    });
    assert.strictEqual(signal.status, 201, `сигналинг: ${signal.text}`);
    const signals = await author.req('GET', `/api/streams/${streamId}/signal`);
    assert.strictEqual(signals.status, 200);
    assert.ok(
      signals.json.items.some((item) => item.type === 'request-offer' && item.payload.reason === 'viewer-ready'),
      'сигнал WebRTC не доставлен автору',
    );
    ok('WebRTC-сигналинг доставляет запрос зрителя автору эфира');

    const report = await viewer.req('POST', `/api/streams/${streamId}/report`, {
      body: { reason: 'Нарушение правил трансляции', details: 'Проверка центра жалоб' },
    });
    assert.strictEqual(report.status, 201, `жалоба на эфир: ${report.text}`);
    const ownerReports = await owner.req('GET', '/api/owner/reports');
    assert.strictEqual(ownerReports.status, 200);
    assert.ok(
      ownerReports.json.items.some((item) => item.target_type === 'stream' && Number(item.id) === Number(report.json.id)),
      'жалоба на эфир не попала в центр жалоб',
    );
    ok('жалоба на трансляцию попадает в центр жалоб OWNER');

    /* ------------------------ пауза и возобновление ------------------------ */
    const pause = await owner.req('POST', `/api/owner/streams/${streamId}/action`, {
      body: { action: 'pause', reason: 'Проверка модерации' },
    });
    assert.strictEqual(pause.status, 200, `пауза: ${pause.text}`);
    assert.strictEqual(pause.json.stream.status, 'paused');
    const resume = await owner.req('POST', `/api/owner/streams/${streamId}/action`, {
      body: { action: 'resume', reason: 'Проверка завершена' },
    });
    assert.strictEqual(resume.status, 200, `возобновление: ${resume.text}`);
    assert.strictEqual(resume.json.stream.status, 'live');
    ok('OWNER приостанавливает и возобновляет эфир');

    /* --------------- одобрение следующего эфира во время текущего ---------- */
    const nextApp = await author.req('POST', '/api/streams/applications', {
      body: {
        submit: true,
        agreement: true,
        is_scheduled: false,
        title: 'Второй эфир VEXO',
        description: 'Заявка, одобренная во время текущего эфира.',
        category,
        planned_duration: 20,
      },
    });
    assert.strictEqual(nextApp.status, 201, `вторая заявка: ${nextApp.text}`);
    const nextAppId = nextApp.json.id;
    const nextApprove = await owner.req('POST', `/api/owner/streams/applications/${nextAppId}/decision`, {
      body: { action: 'approve', expires_in_hours: 24 },
    });
    assert.strictEqual(nextApprove.status, 200, `одобрение второй заявки: ${nextApprove.text}`);
    const nextPermission = nextApprove.json.permission_id;
    assert.ok(nextPermission);

    const nextMine = await author.req('GET', '/api/streams/mine');
    const pendingPermission = nextMine.json.permissions.find((item) => item.id === nextPermission);
    assert.strictEqual(pendingPermission.status, 'pending', 'второе разрешение не ожидает запуска');
    ok('OWNER одобряет будущий эфир, пока идёт текущий');

    const parallelStart = await author.req('POST', '/api/streams/start', { body: { permission_id: nextPermission } });
    assert.strictEqual(parallelStart.status, 409, 'запущены два одновременных эфира с одного аккаунта');
    ok('два одновременных эфира с одного аккаунта запрещены');

    /* --------------------------- завершение эфира -------------------------- */
    const end = await author.req('POST', `/api/streams/${streamId}/end`, { body: { reason: 'Тест завершён' } });
    assert.strictEqual(end.status, 200, `завершение: ${end.text}`);
    assert.strictEqual(end.json.stream.status, 'ended');

    const lateJoin = await viewer.req('POST', `/api/streams/${streamId}/join`, { body: { session_key: 'late' } });
    assert.strictEqual(lateJoin.status, 409, 'зритель подключился к завершённому эфиру');
    ok('эфир завершается и закрывается для новых зрителей');

    const startNext = await author.req('POST', '/api/streams/start', { body: { permission_id: nextPermission } });
    assert.strictEqual(startNext.status, 201, `запуск следующего эфира: ${startNext.text}`);
    const secondStreamId = startNext.json.stream.id;
    assert.notStrictEqual(secondStreamId, streamId);
    ok('после завершения запускается следующий одобренный эфир');

    /* -------------------------- отзыв разрешения --------------------------- */
    const thirdApp = await author.req('POST', '/api/streams/applications', {
      body: {
        submit: true,
        agreement: true,
        is_scheduled: false,
        title: 'Третий эфир VEXO',
        description: 'Разрешение будет отозвано владельцем до запуска.',
        category,
        planned_duration: 15,
      },
    });
    assert.strictEqual(thirdApp.status, 201);
    const thirdApprove = await owner.req('POST', `/api/owner/streams/applications/${thirdApp.json.id}/decision`, {
      body: { action: 'approve', expires_in_hours: 24 },
    });
    const thirdPermission = thirdApprove.json.permission_id;
    const revoke = await owner.req('POST', `/api/owner/streams/permissions/${thirdPermission}/revoke`, {
      body: { reason: 'Проверка отзыва' },
    });
    assert.strictEqual(revoke.status, 200, `отзыв разрешения: ${revoke.text}`);
    const startRevoked = await author.req('POST', '/api/streams/start', { body: { permission_id: thirdPermission } });
    assert.strictEqual(startRevoked.status, 409, 'отозванное разрешение запустило эфир');
    ok('OWNER отзывает неиспользованное разрешение, запуск невозможен');

    const endSecond = await author.req('POST', `/api/streams/${secondStreamId}/end`, { body: {} });
    assert.strictEqual(endSecond.status, 200);

    /* ------------------------ журнал и сохранность ------------------------- */
    const journal = await owner.req('GET', '/api/owner/journal');
    assert.strictEqual(journal.status, 200);
    assert.ok(
      journal.json.items.some((item) => String(item.action).startsWith('stream.')),
      'в журнале нет действий по стримам',
    );
    const persisted = db.get('SELECT status, permission_id FROM streams WHERE id = ?', [secondStreamId]);
    assert.strictEqual(persisted.status, 'ended');
    assert.strictEqual(persisted.permission_id, nextPermission);
    ok('действия по стримам пишутся в журнал и сохраняются в базе');

    /* ------------------------------- правила ------------------------------- */
    const publicBefore = await stranger.req('GET', '/api/rules');
    assert.strictEqual(publicBefore.status, 200, `публичные правила: ${publicBefore.text}`);
    assert.ok(Array.isArray(publicBefore.json.sections));

    const ruleCreate = await owner.req('POST', '/api/owner/rules/items', {
      body: { section: 'general', title: 'Тестовое правило VEXO', body: 'Первая редакция правила.', status: 'published' },
    });
    assert.strictEqual(ruleCreate.status, 201, `создание правила: ${ruleCreate.text}`);
    const ruleId = ruleCreate.json.id;

    const publicAfter = await stranger.req('GET', '/api/rules');
    const flat = publicAfter.json.sections.flatMap((section) => section.items);
    assert.ok(flat.some((item) => item.id === ruleId), 'опубликованное правило не видно пользователям');

    const ruleEdit = await owner.req('PATCH', `/api/owner/rules/items/${ruleId}`, {
      body: { title: 'Тестовое правило VEXO', body: 'Вторая редакция правила.', status: 'published' },
    });
    assert.strictEqual(ruleEdit.status, 200, `правка правила: ${ruleEdit.text}`);
    const publicEdited = await stranger.req('GET', '/api/rules');
    const editedItem = publicEdited.json.sections.flatMap((s) => s.items).find((item) => item.id === ruleId);
    assert.ok(editedItem && editedItem.body.includes('Вторая редакция'), 'правка правила не применилась');
    assert.ok(editedItem.version >= 2, 'версия правила не увеличилась');

    const versions = await owner.req('GET', `/api/owner/rules/items/${ruleId}/versions`);
    assert.strictEqual(versions.status, 200);
    assert.ok(versions.json.versions.length >= 1, 'история версий правила пуста');

    const restore = await owner.req('POST', `/api/owner/rules/items/${ruleId}/restore`, { body: { version: 1 } });
    assert.strictEqual(restore.status, 200, `восстановление версии: ${restore.text}`);
    const publicRestored = await stranger.req('GET', '/api/rules');
    const restoredItem = publicRestored.json.sections.flatMap((s) => s.items).find((item) => item.id === ruleId);
    assert.ok(restoredItem.body.includes('Первая редакция'), 'версия правила не восстановлена');

    const notifyRules = await owner.req('POST', `/api/owner/rules/items/${ruleId}/notify`, {
      body: { text: 'Обновлены правила VEXO' },
    });
    assert.strictEqual(notifyRules.status, 200, `уведомление о правилах: ${notifyRules.text}`);
    assert.ok(notifyRules.json.recipients > 0, 'уведомление о правилах никому не отправлено');
    ok('правила создаются, редактируются, версионируются, восстанавливаются и рассылаются');

    const strangerRules = await stranger.req('POST', '/api/owner/rules/items', {
      body: { section: 'general', title: 'Чужое правило', body: 'Не должно создаться.' },
    });
    assert.strictEqual(strangerRules.status, 403, 'обычный пользователь изменил правила платформы');
    ok('правила платформы меняет только OWNER');

    /* ------------------- Private Messages Administration ------------------- */
    const strangerPm = await stranger.req('GET', '/api/pm-admin');
    assert.strictEqual(strangerPm.status, 403, 'обычный пользователь открыл PM admin');
    ok('PM Administration закрыт для обычных пользователей');

    const direct = await author.req('POST', '/api/chats/direct', { body: { username: 'viewer1' } });
    assert.ok(direct.status === 200 || direct.status === 201, `диалог: ${direct.text}`);
    const conversationId = direct.json.id || (direct.json.conversation && direct.json.conversation.id);
    assert.ok(conversationId, 'диалог не создан');

    const message = await viewer.req('POST', `/api/chats/${conversationId}/messages`, {
      body: { body: 'Личное сообщение для проверки жалобы' },
    });
    assert.strictEqual(message.status, 201, `сообщение: ${message.text}`);
    const messageId = message.json.item ? message.json.item.id : message.json.id;
    assert.ok(messageId, 'нет id сообщения');

    const messageReport = await author.req('POST', '/api/me/report', {
      body: { target_type: 'message', target_id: messageId, reason: 'Оскорбления в переписке', details: 'Проверка PM admin' },
    });
    assert.strictEqual(messageReport.status, 201, `жалоба на сообщение: ${messageReport.text}`);
    const messageReportId = messageReport.json.id;

    const noReauth = await owner.req('GET', '/api/pm-admin/reports');
    assert.strictEqual(noReauth.status, 428, 'PM admin открылся без повторной авторизации');
    ok('PM Administration требует повторную авторизацию');

    const badReauth = await owner.req('POST', '/api/pm-admin/reauth', { body: { password: 'WrongPass123' } });
    assert.strictEqual(badReauth.status, 401, 'неверный пароль принят');
    const goodReauth = await owner.req('POST', '/api/pm-admin/reauth', { body: { password: 'OwnerPass123' } });
    assert.strictEqual(goodReauth.status, 200, `повторная авторизация: ${goodReauth.text}`);
    const pmToken = goodReauth.json.token;
    assert.ok(pmToken, 'нет токена повторной авторизации');

    const pmReports = await owner.req('GET', '/api/pm-admin/reports', { headers: { 'x-pm-token': pmToken } });
    assert.strictEqual(pmReports.status, 200, `жалобы PM admin: ${pmReports.text}`);
    assert.ok(
      pmReports.json.items.some((item) => Number(item.id) === Number(messageReportId)),
      'жалоба на переписку не видна PM admin',
    );

    const access = await owner.req('POST', `/api/pm-admin/reports/${messageReportId}/access`, {
      headers: { 'x-pm-token': pmToken },
      body: { reason: 'Рассмотрение обоснованной жалобы на переписку' },
    });
    assert.strictEqual(access.status, 200, `доступ к контексту: ${access.text}`);
    assert.ok(
      JSON.stringify(access.json).includes('Личное сообщение для проверки жалобы'),
      'контекст переписки не выдан по жалобе',
    );

    const pmLogs = await owner.req('GET', '/api/pm-admin/logs', { headers: { 'x-pm-token': pmToken } });
    assert.strictEqual(pmLogs.status, 200);
    assert.ok(pmLogs.json.items.length > 0, 'журнал доступа к перепискам пуст');
    assert.ok(
      pmLogs.json.items.some((item) => Number(item.admin_id) === Number(1) || item.admin_id),
      'в журнале нет записи администратора',
    );
    ok('OWNER получает контекст только по жалобе, просмотр записан в журнал');

    const strangerReauth = await stranger.req('POST', '/api/pm-admin/reauth', { body: { password: 'StrangerPass123' } });
    assert.strictEqual(strangerReauth.status, 403, 'посторонний прошёл повторную авторизацию PM admin');
    ok('повторная авторизация недоступна посторонним');

    const grantDev = await owner.req('POST', `/api/owner/users/${viewerData.user.id}/roles`, {
      body: { role: 'developer' },
    });
    assert.strictEqual(grantDev.status, 200, `выдача DEVELOPER: ${grantDev.text}`);
    const devPm = await viewer.req('GET', '/api/pm-admin');
    assert.strictEqual(devPm.status, 200, 'DEVELOPER не получил доступ к PM admin');
    assert.strictEqual(devPm.json.role, 'developer');

    const revokeDev = await owner.req('POST', `/api/owner/users/${viewerData.user.id}/roles`, {
      body: { role: 'developer', action: 'revoke' },
    });
    assert.strictEqual(revokeDev.status, 200);
    const devPmAfter = await viewer.req('GET', '/api/pm-admin');
    assert.strictEqual(devPmAfter.status, 403, 'после снятия роли DEVELOPER доступ сохранился');
    ok('доступ к PM admin даётся только роли DEVELOPER и снимается вместе с ролью');

    /* --------------- блокировка завершает эфир и отзывает разрешения ------ */
    const blockAuthor = await owner.req('POST', `/api/owner/moderation/users/${authorData.user.id}/action`, {
      body: { action: 'block', reason: 'Нарушение правил платформы' },
    });
    assert.strictEqual(blockAuthor.status, 200, `блокировка автора: ${blockAuthor.text}`);

    const activeAfterBlock = await owner.req('GET', '/api/owner/streams/active');
    assert.strictEqual(activeAfterBlock.status, 200);
    assert.ok(
      !(activeAfterBlock.json.items || []).some((item) => Number(item.user_id) === Number(authorData.user.id)),
      'эфир заблокированного автора продолжает идти',
    );

    const permsAfterBlock = await owner.req('GET', '/api/owner/streams/permissions');
    assert.strictEqual(permsAfterBlock.status, 200);
    assert.ok(
      !(permsAfterBlock.json.items || []).some(
        (item) => Number(item.user_id) === Number(authorData.user.id) && item.status === 'pending',
      ),
      'неиспользованное разрешение не отозвано при блокировке',
    );

    const blockedAccess = await author.req('GET', '/api/streams/mine');
    assert.ok([401, 403].includes(blockedAccess.status), 'заблокированный автор продолжает пользоваться платформой');
    ok('блокировка автора завершает эфир и отзывает его разрешения');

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
