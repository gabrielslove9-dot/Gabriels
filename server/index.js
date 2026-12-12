'use strict';

/** Точка входа VEXO SOCIAL: API, статика, SPA, инициализация базы и хранилища. */

const path = require('path');
const fs = require('fs');
const express = require('express');

const config = require('./config');
const db = require('./db');
const auth = require('./lib/auth');
const perms = require('./lib/perms');
const upload = require('./lib/upload');

async function createApp() {
  await db.initDb();
  upload.ensureDirs();
  upload.ensureMusicLibrary();
  auth.initMailer();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  const security = require('./lib/security');
  app.use(security.headers);
  app.use(security.pathGuard);
  app.use(express.json({ limit: '2mb' }));

  // Определяем пользователя по подписанной httpOnly cookie сессии.
  app.use((req, res, next) => {
    const token = auth.sessionToken(req);
    const session = token ? auth.findSession(token) : null;
    if (session) {
      req.user = session;
      req.sessionTwofa = Number(session.twofa);
    }
    next();
  });

  // Режимы платформы: техработы, закрытая регистрация, запрет входа, режим чтения.
  app.use('/api', security.rateLimit({ windowMs: 60000, max: 1200, name: 'api' }));
  app.use('/api', require('./lib/network').guard);

  // Потоковые загрузки (тело запроса — сам файл, без multipart).
  const { router: uploadRouter } = require('./routes/upload');
  app.use('/api/upload', uploadRouter);

  const authRoutes = require('./routes/auth');
  app.use('/api/auth', authRoutes.router);
  app.use('/api/users', require('./routes/users'));
  app.use('/api', require('./routes/content').router);
  app.use('/api', require('./routes/social'));
  app.use('/api', require('./routes/channels'));
  app.use('/api', require('./routes/chats'));
  app.use('/api/owner', require('./routes/owner').router);
  app.use('/api/owner', require('./routes/ownerx').router);
  app.use('/api/rules', require('./routes/rules').router);
  app.use('/api/streams', require('./routes/streams').router);
  app.use('/api/pm-admin', require('./routes/pmadmin').router);
  app.use('/api/me', require('./routes/me'));
  app.use('/api', require('./routes/network'));
  app.use('/api', require('./routes/announcements'));
  app.use('/api/editor', require('./routes/editor').router);

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      app: 'VEXO SOCIAL',
      db: 'sqlite',
      users: Number(db.get('SELECT COUNT(*) AS c FROM users').c),
      mail_mode: auth.mailModeName(),
      time: Date.now(),
    });
  });

  app.use('/uploads', express.static(upload.ROOT, {
    maxAge: '7d',
    setHeaders(res) { res.setHeader('Accept-Ranges', 'bytes'); },
  }));

  const distDir = path.join(__dirname, '..', 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { maxAge: '1h', index: false }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => res.type('text/plain').send('VEXO SOCIAL API работает. Соберите клиент: npm run build'));
  }

  app.use((req, res) => {
    if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Маршрут не найден.' });
    return res.status(404).send('Страница не найдена');
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error('[vexo]', err);
    if (req.path.startsWith('/api')) {
      return res.status(status).json({ error: status >= 500 ? 'Внутренняя ошибка сервера.' : err.message });
    }
    return res.status(status).send(err.message || 'Ошибка');
  });

  return app;
}

async function start() {
  const app = await createApp();
  const server = app.listen(config.PORT, config.HOST, () => {
    console.log(`VEXO SOCIAL слушает http://${config.HOST}:${config.PORT}`);
    console.log(`Почта: ${auth.mailModeName() === 'smtp' ? 'SMTP настроен' : 'SMTP не настроен (ссылки в ответе API/журнале)'}`);
  });
  const shutdown = () => {
    db.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return server;
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Не удалось запустить VEXO SOCIAL:', err);
    process.exit(1);
  });
}

module.exports = { createApp, start };
