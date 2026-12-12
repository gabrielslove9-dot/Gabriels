'use strict';

/**
 * Объявления платформы.
 * Владелец пишет текст, задаёт секунды показа и окно времени (начало/окончание).
 * Активное объявление показывается каждому посетителю заданное число секунд.
 */

const express = require('express');
const db = require('../db');
const perms = require('../lib/perms');

const router = express.Router();

const MIN_SECONDS = 3;
const MAX_SECONDS = 120;

function now() {
  return Date.now();
}

function toMs(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function clampSeconds(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 8;
  return Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.trunc(n)));
}

function text(value, max) {
  return String(value === null || value === undefined ? '' : value).trim().slice(0, max);
}

function publicItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title || '',
    text: row.text || '',
    seconds: clampSeconds(row.seconds),
    starts_at: row.starts_at || 0,
    ends_at: row.ends_at || 0,
  };
}

function adminItem(row) {
  if (!row) return null;
  const time = now();
  let status = 'draft';
  if (!row.is_active) status = 'off';
  else if (row.starts_at && row.starts_at > time) status = 'scheduled';
  else if (row.ends_at && row.ends_at < time) status = 'finished';
  else status = 'live';
  return {
    id: row.id,
    title: row.title || '',
    text: row.text || '',
    seconds: clampSeconds(row.seconds),
    starts_at: row.starts_at || 0,
    ends_at: row.ends_at || 0,
    is_active: Boolean(row.is_active),
    status,
    created_at: row.created_at,
  };
}

/** Публичное: текущее активное объявление (его видят все посетители). */
router.get('/announcements/active', (req, res) => {
  const time = now();
  const row = db.get(
    `SELECT * FROM announcements
      WHERE is_active = 1
        AND (starts_at = 0 OR starts_at <= ?)
        AND (ends_at = 0 OR ends_at >= ?)
      ORDER BY id DESC LIMIT 1`,
    [time, time],
  );
  if (!row || !row.text) return res.json({ item: null });
  res.json({ item: publicItem(row) });
});

/** Дальше — только владелец. */
router.use('/announcements/admin', perms.requireOwner);

router.get('/announcements/admin', (req, res) => {
  const rows = db.all('SELECT * FROM announcements ORDER BY id DESC LIMIT 100');
  res.json({ items: rows.map(adminItem), now: now() });
});

router.post('/announcements/admin', (req, res) => {
  const body = req.body || {};
  const id = Number(body.id) || 0;
  const title = text(body.title, 120);
  const content = text(body.text, 4000);
  if (!content) return res.status(400).json({ error: 'Введите текст объявления.' });
  const seconds = clampSeconds(body.seconds);
  const startsAt = toMs(body.starts_at);
  const endsAt = toMs(body.ends_at);
  if (startsAt && endsAt && endsAt <= startsAt) {
    return res.status(400).json({ error: 'Окончание показа должно быть позже начала.' });
  }
  const isActive = body.is_active === false || body.is_active === 0 ? 0 : 1;

  if (id) {
    const existing = db.get('SELECT * FROM announcements WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Объявление не найдено.' });
    db.run(
      `UPDATE announcements SET title = ?, text = ?, seconds = ?, starts_at = ?, ends_at = ?, is_active = ? WHERE id = ?`,
      [title, content, seconds, startsAt, endsAt, isActive, id],
    );
    perms.logAudit(req.user.id, 'announcement.update', 'announcement', id, { seconds, startsAt, endsAt }, req.ip);
    const row = db.get('SELECT * FROM announcements WHERE id = ?', [id]);
    return res.json({ ok: true, item: adminItem(row) });
  }

  const created = db.run(
    `INSERT INTO announcements (title, text, seconds, starts_at, ends_at, is_active, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [title, content, seconds, startsAt, endsAt, isActive, req.user.id, now()],
  );
  const newId = created && created.lastInsertRowid ? Number(created.lastInsertRowid) : null;
  perms.logAudit(req.user.id, 'announcement.create', 'announcement', newId, { seconds, startsAt, endsAt }, req.ip);
  const row = newId ? db.get('SELECT * FROM announcements WHERE id = ?', [newId]) : null;
  res.json({ ok: true, item: adminItem(row) });
});

router.post('/announcements/admin/:id/toggle', (req, res) => {
  const id = Number(req.params.id);
  const row = db.get('SELECT * FROM announcements WHERE id = ?', [id]);
  if (!row) return res.status(404).json({ error: 'Объявление не найдено.' });
  const next = row.is_active ? 0 : 1;
  db.run('UPDATE announcements SET is_active = ? WHERE id = ?', [next, id]);
  perms.logAudit(req.user.id, 'announcement.toggle', 'announcement', id, { is_active: next }, req.ip);
  res.json({ ok: true, item: adminItem(db.get('SELECT * FROM announcements WHERE id = ?', [id])) });
});

router.delete('/announcements/admin/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = db.get('SELECT * FROM announcements WHERE id = ?', [id]);
  if (!row) return res.status(404).json({ error: 'Объявление не найдено.' });
  db.run('DELETE FROM announcements WHERE id = ?', [id]);
  perms.logAudit(req.user.id, 'announcement.delete', 'announcement', id, null, req.ip);
  res.json({ ok: true });
});

module.exports = router;
