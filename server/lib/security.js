'use strict';

/**
 * Защитный слой VEXO SOCIAL.
 * Заголовки безопасности (CSP, HSTS, запрет встраивания), ограничение частоты
 * запросов, блокировка обхода путей и безопасные имена файлов.
 */

const buckets = new Map();
let lastSweep = Date.now();

function clientKey(req) {
  return req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function sweep(now, windowMs) {
  if (now - lastSweep < 30000) return;
  lastSweep = now;
  for (const [key, hits] of buckets.entries()) {
    if (!hits.length || now - hits[hits.length - 1] > windowMs * 2) buckets.delete(key);
  }
}

/** Ограничитель частоты запросов по адресу клиента. */
function rateLimit(options = {}) {
  const windowMs = Number(options.windowMs) || 60000;
  const max = Number(options.max) || 1200;
  const name = options.name || 'api';

  return function limiter(req, res, next) {
    const now = Date.now();
    sweep(now, windowMs);
    const key = `${name}:${clientKey(req)}`;
    const hits = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (hits.length >= max) {
      buckets.set(key, hits);
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: 'Слишком много запросов. Попробуйте позже.' });
    }
    hits.push(now);
    buckets.set(key, hits);
    return next();
  };
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

/** Заголовки, которые закрывают кликджекинг, XSS-загрузки и утечку referrer. */
function headers(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()'
  );
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if ((req.path || '').indexOf('/api') === 0) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
}

/** Блокирует попытки выйти за пределы разрешённых каталогов. */
function pathGuard(req, res, next) {
  const raw = req.originalUrl || req.url || '';
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch (error) {
    decoded = raw;
  }
  const bad = (value) => value.indexOf('\0') !== -1 || /(^|\/)\.\.(\/|$)/.test(value) || value.indexOf('/./') !== -1;
  if (bad(raw) || bad(decoded)) {
    return res.status(400).json({ error: 'Некорректный адрес запроса.' });
  }
  return next();
}

/** Приводит имя загружаемого файла к безопасному виду. */
function safeFileName(name) {
  const cleaned = String(name || 'file')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]+/g, '_')
    .replace(/^\.+/, '_')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(-120);
  return cleaned || 'file';
}

module.exports = { headers, rateLimit, pathGuard, safeFileName, CSP };
