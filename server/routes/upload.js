'use strict';

/** Потоковая загрузка файлов: видео, изображения, аватары, документы. */

const express = require('express');
const config = require('../config');
const auth = require('../lib/auth');
const perms = require('../lib/perms');
const upload = require('../lib/upload');

const router = express.Router();

const PROFILES = {
  video: { folder: 'video', maxBytes: config.MAX_VIDEO_BYTES, kinds: ['video/'] },
  image: { folder: 'image', maxBytes: config.MAX_IMAGE_BYTES, kinds: ['image/'] },
  avatar: { folder: 'avatar', maxBytes: config.MAX_IMAGE_BYTES, kinds: ['image/'] },
  file: { folder: 'file', maxBytes: config.MAX_FILE_BYTES, kinds: ['image/', 'video/', 'audio/', 'application/', 'text/'] },
  audio: { folder: 'audio', maxBytes: config.MAX_AUDIO_BYTES, kinds: ['audio/'] },
};

router.post('/', async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Требуется вход для загрузки файлов.' });
    const kind = String(req.query.kind || 'file');
    const profile = PROFILES[kind];
    if (!profile) return res.status(400).json({ error: 'Неизвестный тип загрузки.' });
    if (!req.is('application/octet-stream') && !req.is(profile.kinds[0]) && !req.headers['content-type']) {
      return res.status(400).json({ error: 'Не указан тип файла.' });
    }
    const saved = await upload.saveStream(req, profile);
    perms.logAudit(req.user.id, 'upload.create', 'file', null,
      { kind, size: saved.size, mime: saved.mime, url: saved.url }, req.ip);
    return res.status(201).json({
      ok: true, url: saved.url, size: saved.size, mime: saved.mime, kind,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/limits', (req, res) => {
  res.json({
    video_mb: Math.floor(config.MAX_VIDEO_BYTES / (1024 * 1024)),
    video_gb: Number((config.MAX_VIDEO_BYTES / (1024 * 1024 * 1024)).toFixed(2)),
    video_bytes: config.MAX_VIDEO_BYTES,
    audio_mb: Math.floor(config.MAX_AUDIO_BYTES / (1024 * 1024)),
    image_mb: Math.floor(config.MAX_IMAGE_BYTES / (1024 * 1024)),
    file_mb: Math.floor(config.MAX_FILE_BYTES / (1024 * 1024)),
    render_max_seconds: config.MAX_RENDER_SECONDS,
  });
});

module.exports = { router };
