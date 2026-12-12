'use strict';

/**
 * Монтаж видео на сервере через ffmpeg: обрезка, текст поверх кадра, музыка.
 * Задачи идут по очереди (на хостинге 1 vCPU), прогресс пишется в render_jobs.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const config = require('../config');
const db = require('../db');
const upload = require('./upload');

const FONT_CANDIDATES = [
  process.env.RENDER_FONT,
  '/usr/share/fonts/ttf-dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/liberation/LiberationSans-Bold.ttf',
].filter(Boolean);

let ffmpegReady = null;

function ffmpegAvailable() {
  if (ffmpegReady !== null) return ffmpegReady;
  try {
    const result = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 8000 });
    ffmpegReady = result.status === 0;
  } catch { ffmpegReady = false; }
  return ffmpegReady;
}

function fontFile() {
  for (const candidate of FONT_CANDIDATES) {
    try { if (fs.existsSync(candidate)) return candidate; } catch { /* ignore */ }
  }
  return null;
}

/** Публичный URL /uploads/... -> путь на диске (только внутри хранилища). */
function localPath(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return null;
  const target = path.join(upload.ROOT, url.replace('/uploads/', ''));
  if (!target.startsWith(upload.ROOT)) return null;
  return target;
}

function probe(file) {
  return new Promise((resolve) => {
    let out = '';
    let child;
    try {
      child = spawn('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
    } catch {
      resolve({ duration: 0, hasAudio: false, hasVideo: false });
      return;
    }
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.on('error', () => resolve({ duration: 0, hasAudio: false, hasVideo: false }));
    child.on('close', () => {
      try {
        const data = JSON.parse(out);
        const streams = data.streams || [];
        resolve({
          duration: Number(data.format && data.format.duration) || 0,
          hasAudio: streams.some((s) => s.codec_type === 'audio'),
          hasVideo: streams.some((s) => s.codec_type === 'video'),
        });
      } catch { resolve({ duration: 0, hasAudio: false, hasVideo: false }); }
    });
  });
}

function textFilterValue({ textFile, font, position, from, to }) {
  const y = position === 'top' ? 'h*0.08'
    : position === 'center' ? '(h-text_h)/2'
      : 'h-text_h-h*0.12';
  return [
    `drawtext=textfile='${textFile}'`,
    `fontfile='${font}'`,
    'fontsize=h/16',
    'fontcolor=white',
    'borderw=4',
    'bordercolor=black@0.85',
    'line_spacing=8',
    'x=(w-text_w)/2',
    `y=${y}`,
    `enable='between(t,${from},${to})'`,
  ].join(':');
}

function buildArgs({ input, output, start, duration, music, volume, text, textPosition, textFrom, textTo, font, textFile, inputHasAudio }) {
  const args = ['-hide_banner', '-y'];
  if (start > 0) args.push('-ss', String(start));
  args.push('-t', String(duration), '-i', input);
  if (music) args.push('-stream_loop', '-1', '-i', music);

  const filters = [];
  let chain = '[0:v]scale=trunc(min(1920\\,iw)/2)*2:-2,setsar=1';
  if (text && font && textFile) {
    chain += `,${textFilterValue({ textFile, font, position: textPosition, from: textFrom, to: textTo })}`;
  }
  filters.push(`${chain}[v]`);

  if (music) {
    filters.push(`[1:a]volume=${volume},atrim=0:${duration},asetpts=N/SR/TB[m]`);
    if (inputHasAudio) {
      filters.push('[0:a][m]amix=inputs=2:duration=first:dropout_transition=0,alimiter=limit=0.95[a]');
    } else {
      filters.push('[m]anull[a]');
    }
  }

  args.push('-filter_complex', filters.join(';'), '-map', '[v]');
  if (music) args.push('-map', '[a]');
  else if (inputHasAudio) args.push('-map', '0:a?');

  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p');
  if (music || inputHasAudio) args.push('-c:a', 'aac', '-b:a', '128k');
  args.push('-movflags', '+faststart', '-t', String(duration), output);
  return args;
}

function runFfmpeg(args, { duration, onProgress, timeoutMs = 30 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let tail = '';
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, timeoutMs);
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      tail = (tail + text).slice(-3000);
      const match = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
      if (match && duration > 0 && typeof onProgress === 'function') {
        const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
        onProgress(Math.max(1, Math.min(99, Math.round((seconds / duration) * 100))));
      }
    });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg завершился с кодом ${code}: ${tail.split('\n').filter(Boolean).slice(-2).join(' ')}`));
    });
  });
}

/**
 * Готовит и выполняет монтаж. Возвращает { output, duration }.
 * Используется и фоновой задачей, и тестами напрямую.
 */
async function renderClip({
  input, output, start = 0, end = null, music = null, volume = 0.6,
  text = '', textPosition = 'bottom', textFrom = 0, textTo = null, onProgress,
}) {
  if (!ffmpegAvailable()) throw Object.assign(new Error('На сервере нет ffmpeg для монтажа.'), { status: 503 });
  const info = await probe(input);
  if (!info.hasVideo) throw Object.assign(new Error('В файле не найдено видео.'), { status: 400 });

  const begin = Math.max(0, Number(start) || 0);
  const total = info.duration || 0;
  const finish = end && Number(end) > begin ? Math.min(Number(end), total || Number(end)) : (total || begin + config.MAX_RENDER_SECONDS);
  const duration = Math.max(1, Math.min(config.MAX_RENDER_SECONDS, Number((finish - begin).toFixed(2))));
  const safeTextTo = textTo && Number(textTo) > 0 ? Math.min(Number(textTo), duration) : duration;

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vexo-render-'));
  const textFile = path.join(workDir, 'text.txt');
  let hasText = false;
  if (text) {
    fs.writeFileSync(textFile, String(text).slice(0, 400), 'utf8');
    hasText = true;
  }
  try {
    const args = buildArgs({
      input, output, start: begin, duration,
      music, volume, text: hasText ? text : '', textPosition,
      textFrom: Math.max(0, Number(textFrom) || 0), textTo: safeTextTo,
      font: fontFile(), textFile, inputHasAudio: info.hasAudio,
    });
    await runFfmpeg(args, { duration, onProgress });
    return { output, duration, start: begin, hasAudio: info.hasAudio || !!music };
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

/* ------------------------------- очередь задач ---------------------------- */

const queue = [];
let active = false;

function updateJob(id, patch) {
  const fields = Object.keys(patch);
  if (!fields.length) return;
  const sql = `UPDATE render_jobs SET ${fields.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE id = ?`;
  db.run(sql, [...fields.map((f) => patch[f]), Date.now(), id]);
}

async function processJob(job) {
  const input = localPath(job.videoUrl);
  if (!input || !fs.existsSync(input)) throw new Error('Исходный видеофайл не найден в хранилище.');
  const musicPath = job.musicUrl ? localPath(job.musicUrl) : null;
  if (job.musicUrl && (!musicPath || !fs.existsSync(musicPath))) throw new Error('Аудиофайл не найден в хранилище.');

  upload.ensureDirs();
  const name = `edited-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.mp4`;
  const output = path.join(upload.DIRS.video, name);
  updateJob(job.id, { status: 'rendering', progress: 2 });

  const result = await renderClip({
    input,
    output,
    start: job.start,
    end: job.end,
    music: musicPath,
    volume: job.musicVolume,
    text: job.text,
    textPosition: job.textPosition,
    textFrom: job.textFrom,
    textTo: job.textTo,
    onProgress: (percent) => updateJob(job.id, { progress: percent }),
  });

  const url = `/uploads/videos/${name}`;
  updateJob(job.id, {
    status: 'done', progress: 100, output_url: url,
    params: JSON.stringify({ ...job.params, duration: result.duration }),
  });
  return url;
}

async function pump() {
  if (active) return;
  const job = queue.shift();
  if (!job) return;
  active = true;
  try {
    await processJob(job);
  } catch (err) {
    updateJob(job.id, { status: 'failed', error: String(err.message || 'Ошибка монтажа').slice(0, 400) });
  } finally {
    active = false;
    setImmediate(pump);
  }
}

function createJob({
  userId, videoUrl, start = 0, end = null, text = '', textPosition = 'bottom',
  textFrom = 0, textTo = null, musicUrl = '', musicVolume = 0.6,
}) {
  const id = crypto.randomBytes(9).toString('hex');
  const now = Date.now();
  const params = { start, end, text, textPosition, textFrom, textTo, musicVolume };
  db.insert(
    `INSERT INTO render_jobs (id, user_id, status, progress, input_url, music_url, params, created_at, updated_at)
     VALUES (?, ?, 'queued', 0, ?, ?, ?, ?, ?)`,
    [id, userId, videoUrl, musicUrl || null, JSON.stringify(params), now, now],
  );
  queue.push({
    id, userId, videoUrl, start, end, text, textPosition, textFrom, textTo,
    musicUrl: musicUrl || null, musicVolume, params,
  });
  setImmediate(pump);
  return id;
}

function getJob(id) {
  return db.get('SELECT * FROM render_jobs WHERE id = ?', [String(id)]);
}

module.exports = {
  ffmpegAvailable, fontFile, localPath, probe, renderClip, createJob, getJob, buildArgs,
};
