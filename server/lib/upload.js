'use strict';

/** Хранилище файлов: потоковая запись загрузок, генерация свободной музыкальной библиотеки. */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const db = require('../db');

const ROOT = path.resolve(__dirname, '..', '..', config.UPLOAD_DIR);

const DIRS = {
  video: path.join(ROOT, 'videos'),
  image: path.join(ROOT, 'images'),
  avatar: path.join(ROOT, 'avatars'),
  file: path.join(ROOT, 'files'),
  music: path.join(ROOT, 'music'),
  audio: path.join(ROOT, 'audio'),
};

function ensureDirs() {
  for (const dir of Object.values(DIRS)) fs.mkdirSync(dir, { recursive: true });
  cleanupChunkSessions();
}

const MIME_EXT = {
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-matroska': 'mkv',
  'video/x-msvideo': 'avi', 'video/3gpp': '3gp', 'video/mpeg': 'mpg',
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic',
  'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/webm': 'weba', 'audio/ogg': 'ogg',
  'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'application/zip': 'zip',
};

/** Расширение → MIME. Телефоны часто присылают файл без типа (octet-stream). */
const EXT_MIME = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mkv: 'video/x-matroska', avi: 'video/x-msvideo', '3gp': 'video/3gpp', mpg: 'video/mpeg',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  gif: 'image/gif', heic: 'image/heic',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
  pdf: 'application/pdf', txt: 'text/plain', zip: 'application/zip',
};

/** Тип по имени файла из заголовка X-File-Name (urlencoded) или fallback. */
function mimeFromName(rawName) {
  let name = String(rawName || '');
  try { name = decodeURIComponent(name); } catch { /* оставляем как есть */ }
  const ext = name.toLowerCase().includes('.') ? name.toLowerCase().split('.').pop() : '';
  return EXT_MIME[ext] || '';
}

function safeExt(mime, fallback = 'bin') {
  return MIME_EXT[String(mime || '').toLowerCase()] || fallback;
}

/**
 * Потоковое сохранение тела запроса в файл.
 * Возвращает публичный URL /uploads/<folder>/<file>.
 */
function saveStream(req, { folder = 'file', maxBytes = config.MAX_FILE_BYTES, kinds = null } = {}) {
  return new Promise((resolve, reject) => {
    const dir = DIRS[folder] || DIRS.file;
    fs.mkdirSync(dir, { recursive: true });
    let mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!mime || mime === 'application/octet-stream') {
      const guessed = mimeFromName(req.headers['x-file-name']);
      if (guessed) mime = guessed;
      else mime = mime || 'application/octet-stream';
    }
    if (kinds && !kinds.some((prefix) => mime.startsWith(prefix))) {
      reject(Object.assign(new Error(`Недопустимый тип файла: ${mime}`), { status: 415 }));
      return;
    }
    const ext = safeExt(mime, folder === 'video' ? 'mp4' : folder === 'image' ? 'jpg' : 'bin');
    const filename = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
    const target = path.join(dir, filename);
    const out = fs.createWriteStream(target);
    let size = 0;
    let aborted = false;

    const cleanup = () => {
      try { fs.unlinkSync(target); } catch { /* ignore */ }
    };

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes && !aborted) {
        aborted = true;
        out.destroy();
        cleanup();
        reject(Object.assign(new Error(`Файл слишком большой (максимум ${Math.floor(maxBytes / (1024 * 1024))} МБ).`), { status: 413 }));
        req.destroy();
      }
    });
    req.on('error', (err) => { cleanup(); reject(err); });
    out.on('error', (err) => { cleanup(); reject(err); });
    out.on('finish', () => {
      if (aborted) return;
      if (size === 0) {
        cleanup();
        reject(Object.assign(new Error('Пустой файл.'), { status: 400 }));
        return;
      }
      // URL строится по реальному каталогу хранения (images/avatars/...), а не по имени профиля.
      resolve({
        url: `/uploads/${path.basename(dir)}/${filename}`,
        path: target,
        size,
        mime,
        name: filename,
      });
    });
    req.pipe(out);
  });
}

function removeUpload(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return;
  const rel = url.replace('/uploads/', '');
  const target = path.join(ROOT, rel);
  if (!target.startsWith(ROOT)) return;
  try { fs.unlinkSync(target); } catch { /* ignore */ }
}

/* --------------------------- музыкальная библиотека ---------------------- */

const MUSIC = [
  { slug: 'neon-drive', title: 'Neon Drive', artist: 'VEXO Audio', bpm: 108, duration: 28, root: 220, mode: [0, 3, 7, 10], style: 'synth' },
  { slug: 'violet-sky', title: 'Violet Sky', artist: 'VEXO Audio', bpm: 92, duration: 30, root: 174.6, mode: [0, 4, 7, 11], style: 'pad' },
  { slug: 'midnight-city', title: 'Midnight City', artist: 'VEXO Audio', bpm: 120, duration: 26, root: 196, mode: [0, 2, 3, 7], style: 'synth' },
  { slug: 'deep-blue', title: 'Deep Blue', artist: 'VEXO Audio', bpm: 84, duration: 32, root: 146.8, mode: [0, 3, 5, 10], style: 'pad' },
  { slug: 'pulse-vexo', title: 'Pulse VEXO', artist: 'VEXO Audio', bpm: 128, duration: 24, root: 261.6, mode: [0, 3, 7, 12], style: 'synth' },
  { slug: 'lofi-vexo', title: 'Lo-Fi VEXO', artist: 'VEXO Audio', bpm: 76, duration: 34, root: 164.8, mode: [0, 3, 7, 9], style: 'lofi' },
];

function wavBuffer(seconds, sampleRate, synth) {
  const total = Math.floor(seconds * sampleRate);
  const data = Buffer.alloc(total * 2);
  let phase = 0;
  for (let i = 0; i < total; i += 1) {
    const t = i / sampleRate;
    const value = Math.max(-1, Math.min(1, synth(t, i)));
    data.writeInt16LE(Math.round(value * 32000), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function renderTrack(track) {
  const sampleRate = 22050;
  const beat = 60 / track.bpm;
  const chordLen = beat * 4;
  return wavBuffer(track.duration, sampleRate, (t) => {
    const chordIndex = Math.floor(t / chordLen) % track.mode.length;
    const semis = track.mode[chordIndex];
    const freq = track.root * (2 ** (semis / 12));
    const fifth = track.root * (2 ** (((semis + 7) % 12) / 12));
    const local = t % chordLen;
    const env = Math.min(1, local * 6) * Math.exp(-local * 0.35);
    let value = 0;
    if (track.style === 'pad') {
      value = Math.sin(2 * Math.PI * freq * t) * 0.32
        + Math.sin(2 * Math.PI * fifth * t) * 0.22
        + Math.sin(2 * Math.PI * (freq * 2) * t) * 0.08;
      value *= 0.55 + 0.45 * Math.sin(2 * Math.PI * (t / 8));
    } else if (track.style === 'lofi') {
      value = Math.sin(2 * Math.PI * freq * t) * 0.3
        + Math.sin(2 * Math.PI * (freq * 1.5) * t) * 0.12
        + Math.sin(2 * Math.PI * 60 * t) * 0.05;
      value *= env;
    } else {
      const arp = Math.floor(t / (beat / 2)) % 4;
      const arpFreq = freq * (2 ** ([0, 4, 7, 12][arp] / 12));
      value = Math.sin(2 * Math.PI * arpFreq * t) * 0.26
        + Math.sin(2 * Math.PI * freq * t) * 0.2
        + Math.sin(2 * Math.PI * 55 * t) * 0.12 * Math.exp(-(t % beat) * 8);
      value *= 0.7 + 0.3 * Math.exp(-(t % (beat / 2)) * 4);
    }
    return value;
  });
}

function ensureMusicLibrary() {
  ensureDirs();
  for (const track of MUSIC) {
    const file = path.join(DIRS.music, `${track.slug}.wav`);
    if (!fs.existsSync(file)) {
      try { fs.writeFileSync(file, renderTrack(track)); } catch (err) { console.error('[music]', err.message); }
    }
    const url = `/uploads/music/${track.slug}.wav`;
    const existing = db.get('SELECT id FROM music_tracks WHERE slug = ?', [track.slug]);
    if (!existing) {
      db.insert(
        `INSERT INTO music_tracks (slug, title, artist, bpm, duration, license, url)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [track.slug, track.title, track.artist, track.bpm, track.duration,
          'VEXO Free License — свободно для видео на платформе', url],
      );
    }
  }
}

/* --------------------------- загрузка по частям -------------------------- */

const CHUNK_ROOT = path.join(ROOT, '.chunks');
const CHUNK_SIZE = 6 * 1024 * 1024;
const MAX_CHUNKS = 700; // 700 × 6 МБ ≈ 4 ГБ — с запасом под лимит видео
const SESSION_TTL = 12 * 60 * 60 * 1000;

function sessionDir(id) {
  return path.join(CHUNK_ROOT, id);
}

function validSessionId(id) {
  return typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
}

function readChunkMeta(id) {
  if (!validSessionId(id)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(sessionDir(id), 'meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

function writeChunkMeta(id, meta) {
  fs.writeFileSync(path.join(sessionDir(id), 'meta.json'), JSON.stringify(meta));
}

/** Убираем брошенные сессии, чтобы не занимать диск. */
function cleanupChunkSessions() {
  try {
    if (!fs.existsSync(CHUNK_ROOT)) return;
    const now = Date.now();
    for (const name of fs.readdirSync(CHUNK_ROOT)) {
      const dir = path.join(CHUNK_ROOT, name);
      try {
        if (now - fs.statSync(dir).mtimeMs > SESSION_TTL) fs.rmSync(dir, { recursive: true, force: true });
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

function createChunkSession({ folder = 'video', mime, size, userId, maxBytes, name }) {
  ensureDirs();
  fs.mkdirSync(CHUNK_ROOT, { recursive: true });
  const id = crypto.randomBytes(12).toString('hex');
  fs.mkdirSync(sessionDir(id), { recursive: true });
  const meta = {
    id, folder, mime: String(mime || ''), name: String(name || ''),
    size: Number(size) || 0, userId, maxBytes: Number(maxBytes) || config.MAX_VIDEO_BYTES,
    createdAt: Date.now(), sizes: {},
  };
  writeChunkMeta(id, meta);
  return meta;
}

/** Сохранение одной части; повторная часть с тем же номером заменяет старую. */
function saveChunkPart(id, index, req, { userId }) {
  return new Promise((resolve, reject) => {
    const meta = readChunkMeta(id);
    if (!meta) {
      reject(Object.assign(new Error('Загрузка не найдена — начните заново.'), { status: 404 }));
      return;
    }
    if (meta.userId !== userId) {
      reject(Object.assign(new Error('Эта загрузка принадлежит другому аккаунту.'), { status: 403 }));
      return;
    }
    if (!Number.isInteger(index) || index < 0 || index >= MAX_CHUNKS) {
      reject(Object.assign(new Error('Неверный номер части файла.'), { status: 400 }));
      return;
    }

    const partPath = path.join(sessionDir(id), `part-${String(index).padStart(5, '0')}`);
    const out = fs.createWriteStream(partPath);
    let size = 0;
    let failed = false;

    const fail = (err) => {
      if (failed) return;
      failed = true;
      out.destroy();
      try { fs.unlinkSync(partPath); } catch { /* ignore */ }
      reject(err);
    };

    req.on('data', (chunk) => {
      size += chunk.length;
      const already = Object.entries(meta.sizes || {})
        .filter(([key]) => key !== String(index))
        .reduce((sum, [, value]) => sum + Number(value || 0), 0);
      if (already + size > meta.maxBytes) {
        const limitGb = (meta.maxBytes / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',');
        fail(Object.assign(new Error(`Файл больше лимита ${limitGb} ГБ.`), { status: 413 }));
        req.destroy();
      }
    });
    req.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => {
      if (failed) return;
      if (size === 0) {
        fail(Object.assign(new Error('Пустая часть файла.'), { status: 400 }));
        return;
      }
      const fresh = readChunkMeta(id) || meta;
      fresh.sizes = { ...(fresh.sizes || {}), [String(index)]: size };
      writeChunkMeta(id, fresh);
      const received = Object.values(fresh.sizes).reduce((sum, value) => sum + Number(value || 0), 0);
      resolve({ index, size, received, total: fresh.size });
    });
    req.pipe(out);
  });
}

/** Склейка частей в готовый файл в папке профиля. */
async function completeChunks(id, { userId }) {
  const meta = readChunkMeta(id);
  if (!meta) throw Object.assign(new Error('Загрузка не найдена — начните заново.'), { status: 404 });
  if (meta.userId !== userId) throw Object.assign(new Error('Эта загрузка принадлежит другому аккаунту.'), { status: 403 });

  const dir = sessionDir(id);
  const parts = fs.readdirSync(dir).filter((file) => file.startsWith('part-')).sort();
  if (!parts.length) throw Object.assign(new Error('Не загружено ни одной части файла.'), { status: 400 });

  const sizes = parts.map((file) => fs.statSync(path.join(dir, file)).size);
  const total = sizes.reduce((sum, value) => sum + value, 0);
  if (total === 0) throw Object.assign(new Error('Файл пустой.'), { status: 400 });
  if (meta.size && total !== meta.size) {
    const missing = meta.size - total;
    throw Object.assign(new Error(`Не хватает ${Math.max(0, missing)} байт — часть файла не загрузилась. Попробуйте снова.`), { status: 400 });
  }

  const folder = DIRS[meta.folder] ? meta.folder : 'file';
  const target = DIRS[folder];
  const ext = safeExt(meta.mime, folder === 'video' ? 'mp4' : folder === 'image' ? 'jpg' : 'bin');
  const filename = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  const output = path.join(target, filename);
  const out = fs.createWriteStream(output);

  await new Promise((resolve, reject) => {
    let failed = false;
    const fail = (err) => {
      if (failed) return;
      failed = true;
      out.destroy();
      try { fs.unlinkSync(output); } catch { /* ignore */ }
      reject(err);
    };
    out.on('error', fail);
    (async () => {
      try {
        for (const file of parts) {
          await new Promise((done, bad) => {
            const input = fs.createReadStream(path.join(dir, file));
            input.on('error', bad);
            input.on('end', done);
            input.pipe(out, { end: false });
          });
        }
        out.end(() => { if (!failed) resolve(); });
      } catch (err) {
        fail(err);
      }
    })();
  });

  fs.rmSync(dir, { recursive: true, force: true });
  return {
    url: `/uploads/${path.basename(target)}/${filename}`,
    path: output,
    size: total,
    mime: meta.mime,
    name: filename,
  };
}

function abortChunks(id, { userId }) {
  const meta = readChunkMeta(id);
  if (!meta) return { ok: true };
  if (meta.userId !== userId) throw Object.assign(new Error('Эта загрузка принадлежит другому аккаунту.'), { status: 403 });
  fs.rmSync(sessionDir(id), { recursive: true, force: true });
  return { ok: true };
}

module.exports = {
  ensureDirs, saveStream, removeUpload, ensureMusicLibrary, DIRS, ROOT,
  mimeFromName, safeExt,
  CHUNK_SIZE, CHUNK_ROOT,
  createChunkSession, saveChunkPart, completeChunks, abortChunks, readChunkMeta,
};
