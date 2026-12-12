'use strict';

/**
 * Конфигурация VEXO SOCIAL.
 * Владелец платформы задаётся ТОЛЬКО серверной конфигурацией (env), не вводом пользователя.
 */

const OWNER_EMAIL = (process.env.OWNER_EMAIL || 'gabrielslove9@gmail.com').trim().toLowerCase();

module.exports = {
  PORT: Number(process.env.PORT || 3000),
  HOST: '0.0.0.0',
  OWNER_EMAIL,
  // Дополнительный секрет для процедуры назначения OWNER уже существующего аккаунта.
  OWNER_SETUP_SECRET: process.env.OWNER_SETUP_SECRET || '',
  SESSION_SECRET: process.env.SESSION_SECRET || 'vexo-local-session-secret',
  SESSION_TTL_MS: 1000 * 60 * 60 * 24 * 30,
  MAIL_FROM: process.env.MAIL_FROM || 'VEXO SOCIAL <no-reply@vexo.social>',
  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  UPLOAD_DIR: process.env.UPLOAD_DIR || 'uploads',
  DATA_DIR: process.env.DATA_DIR || 'data',
  // Видео и шортсы: до 1,35 ГБ (1.35 * 1024^3 байт).
  MAX_VIDEO_BYTES: Number(process.env.MAX_VIDEO_BYTES || Math.round(1.35 * 1024 * 1024 * 1024)),
  MAX_AUDIO_BYTES: Number(process.env.MAX_AUDIO_BYTES || 64 * 1024 * 1024),
  // Максимальная длительность одного рендера монтажа (секунды).
  MAX_RENDER_SECONDS: Number(process.env.MAX_RENDER_SECONDS || 900),
  MAX_IMAGE_BYTES: Number(process.env.MAX_IMAGE_BYTES || 12 * 1024 * 1024),
  MAX_FILE_BYTES: Number(process.env.MAX_FILE_BYTES || 64 * 1024 * 1024),
  PUBLIC_URL: process.env.PUBLIC_URL || '',
  isOwnerEmail(email) {
    return String(email || '').trim().toLowerCase() === OWNER_EMAIL;
  },
};
