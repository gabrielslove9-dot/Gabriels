'use strict';

/**
 * Редактор видео: монтаж (обрезка, текст, музыка) перед публикацией.
 * Публикация самого видео идёт через POST /api/videos после рендера.
 */

const express = require('express');
const fs = require('fs');
const config = require('../config');
const db = require('../db');
const perms = require('../lib/perms');
const render = require('../lib/render');

const router = express.Router();

const POSITIONS = ['top', 'center', 'bottom'];

router.get('/capabilities', (req, res) => {
  res.json({
    ffmpeg: render.ffmpegAvailable(),
    font: !!render.fontFile(),
    max_video_bytes: config.MAX_VIDEO_BYTES,
    max_audio_bytes: config.MAX_AUDIO_BYTES,
    max_render_seconds: config.MAX_RENDER_SECONDS,
    video_gb: Number((config.MAX_VIDEO_BYTES / (1024 * 1024 * 1024)).toFixed(2)),
  });
});

router.post('/render', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  if (!render.ffmpegAvailable()) {
    return res.status(503).json({ error: 'Монтаж на сервере сейчас недоступен. Опубликуйте без монтажа.' });
  }
  const videoUrl = String(req.body.video_url || '');
  const input = render.localPath(videoUrl);
  if (!input || !fs.existsSync(input)) {
    return res.status(400).json({ error: 'Сначала загрузите видеофайл в хранилище VEXO.' });
  }
  const musicUrl = req.body.music_url ? String(req.body.music_url) : '';
  if (musicUrl) {
    const musicPath = render.localPath(musicUrl);
    if (!musicPath || !fs.existsSync(musicPath)) {
      return res.status(400).json({ error: 'Аудиофайл не найден в хранилище.' });
    }
  }
  const text = req.body.text ? String(req.body.text).slice(0, 400) : '';
  const jobId = render.createJob({
    userId: req.user.id,
    videoUrl,
    start: Math.max(0, Number(req.body.start) || 0),
    end: req.body.end ? Math.max(0, Number(req.body.end)) : null,
    text,
    textPosition: POSITIONS.includes(req.body.text_position) ? req.body.text_position : 'bottom',
    textFrom: Math.max(0, Number(req.body.text_from) || 0),
    textTo: req.body.text_to ? Math.max(0, Number(req.body.text_to)) : null,
    musicUrl,
    musicVolume: Math.min(1, Math.max(0, Number(req.body.music_volume) || 0.6)),
  });
  perms.logAudit(req.user.id, 'editor.render', 'render_job', null, { jobId, videoUrl, musicUrl }, req.ip);
  res.status(202).json({ ok: true, job_id: jobId, status: 'queued' });
});

router.get('/jobs/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const job = render.getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'Задача монтажа не найдена.' });
  if (job.user_id !== req.user.id && !perms.isOwner(req.user.id)) {
    return res.status(403).json({ error: 'Нет доступа к этой задаче монтажа.' });
  }
  res.json({
    ok: true,
    job: {
      id: job.id,
      status: job.status,
      progress: job.progress,
      output_url: job.output_url || null,
      error: job.error || null,
    },
  });
});

router.get('/jobs', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const rows = db.all(
    'SELECT id, status, progress, output_url, error, created_at FROM render_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
    [req.user.id],
  );
  res.json({ items: rows });
});

module.exports = { router };
