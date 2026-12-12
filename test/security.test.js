'use strict';

/**
 * Проверка защитного слоя VEXO SOCIAL и объявлений владельца:
 * заголовки безопасности, закрытый доступ к управлению объявлениями,
 * блокировка обхода путей и публичное чтение активного объявления.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vexo-sec-'));
process.env.DB_PATH = path.join(TMP, 'sec.sqlite');
process.env.UPLOAD_DIR = path.join(TMP, 'uploads');
process.env.OWNER_EMAIL = 'owner@vexo.test';
process.env.OWNER_SETUP_SECRET = 'Owner-Emergency-Code-2026';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.SMTP_HOST = '';
process.env.NODE_ENV = 'test';

const { createApp } = require('../server/index.js');

let passed = 0;
function ok(label) {
  passed += 1;
  console.log(`  ✓ ${label}`);
}

(async () => {
  const app = await createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const active = await fetch(`${base}/api/announcements/active`);
    const activeBody = await active.json();
    assert.strictEqual(active.status, 200);
    assert.strictEqual(activeBody.item, null);
    ok('активное объявление читается публично (пока объявлений нет)');

    assert.ok(active.headers.get('content-security-policy'), 'нет Content-Security-Policy');
    assert.strictEqual(active.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(active.headers.get('x-frame-options'), 'нет X-Frame-Options');
    assert.ok(active.headers.get('permissions-policy'), 'нет Permissions-Policy');
    assert.ok(active.headers.get('referrer-policy'), 'нет Referrer-Policy');
    ok('заголовки безопасности отдаются API');

    const csp = active.headers.get('content-security-policy');
    assert.ok(csp.includes("object-src 'none'"), 'CSP без object-src');
    assert.ok(csp.includes("base-uri 'self'"), 'CSP без base-uri');
    ok('CSP запрещает посторонние скрипты и объекты');

    const adminList = await fetch(`${base}/api/announcements/admin`);
    assert.ok([401, 403].includes(adminList.status), `список объявлений открыт: ${adminList.status}`);
    ok('список объявлений закрыт без входа');

    const adminCreate = await fetch(`${base}/api/announcements/admin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'взлом', seconds: 5 }),
    });
    assert.ok([401, 403].includes(adminCreate.status), `создание объявления открыто: ${adminCreate.status}`);
    ok('создать объявление может только владелец');

    const adminDelete = await fetch(`${base}/api/announcements/admin/1`, { method: 'DELETE' });
    assert.ok([401, 403].includes(adminDelete.status), `удаление объявления открыто: ${adminDelete.status}`);
    ok('удалить объявление может только владелец');

    const traversal = await fetch(`${base}/api/%2e%2e%2f%2e%2e%2fetc%2fpasswd`);
    assert.ok([400, 404].includes(traversal.status), `обход путей не заблокирован: ${traversal.status}`);
    const traversalText = await traversal.text();
    assert.ok(!traversalText.includes('root:'), 'сервер вернул системный файл');
    ok('обход путей заблокирован');

    const head = await fetch(`${base}/api/network/state`);
    assert.ok(head.status === 200 || head.status === 401 || head.status === 403);
    assert.ok(!head.headers.get('x-powered-by'), 'раскрыт x-powered-by');
    ok('сервер не раскрывает технологический стек');
  } finally {
    server.close();
  }

  console.log(`\nПроверки безопасности пройдены: ${passed}`);
})().catch((error) => {
  console.error('✗ Проверка безопасности не пройдена:', error.message);
  process.exit(1);
});
