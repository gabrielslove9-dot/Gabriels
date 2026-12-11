'use strict';

/** Публичный раздел «Правила»: только опубликованные пункты, порядок и уведомления. */

const express = require('express');
const db = require('../db');
const perms = require('../lib/perms');

const router = express.Router();

function buildRules() {
  const closed = db.setting('rules_closed', false) === true;
  const notice = db.setting('rules_notice', '');
  const sections = db.all('SELECT * FROM rule_sections ORDER BY position ASC, key ASC');
  const items = db.all("SELECT * FROM rules WHERE status = 'published' ORDER BY position ASC, id ASC");
  const grouped = sections
    .map((section) => ({
      key: section.key,
      name: section.name,
      closed: Boolean(section.closed),
      notice: section.notice || '',
      items: items
        .filter((item) => item.section === section.key)
        .map((item) => ({ id: item.id, title: item.title, body: item.body, version: item.version, updated_at: item.updated_at })),
    }))
    .filter((section) => section.items.length || section.closed);
  return {
    closed,
    notice,
    updated_at: items.reduce((max, item) => Math.max(max, Number(item.updated_at) || 0), 0),
    sections: grouped,
    total: items.length,
  };
}

router.get('/', (req, res) => {
  res.json(buildRules());
});

router.get('/:id', (req, res) => {
  const rule = db.get("SELECT * FROM rules WHERE id = ? AND status = 'published'", [req.params.id]);
  if (!rule) return res.status(404).json({ error: 'Пункт правил не найден.' });
  const section = db.get('SELECT * FROM rule_sections WHERE key = ?', [rule.section]);
  res.json({
    ...rule,
    section_name: section ? section.name : rule.section,
    versions: db.all('SELECT version, created_at FROM rule_versions WHERE rule_id = ? ORDER BY version DESC LIMIT 10', [rule.id]),
  });
});

router.post('/:id/read', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход.' });
  const rule = db.get("SELECT * FROM rules WHERE id = ? AND status = 'published'", [req.params.id]);
  if (!rule) return res.status(404).json({ error: 'Пункт правил не найден.' });
  db.run('UPDATE users SET rules_seen_at = ? WHERE id = ?', [Date.now(), req.user.id]).id;
  res.json({ ok: true });
});

router.get('/meta/status', (req, res) => {
  const seen = req.user ? db.get('SELECT rules_seen_at FROM users WHERE id = ?', [req.user.id]) : null;
  const latest = db.get("SELECT MAX(updated_at) AS at FROM rules WHERE status = 'published'");
  res.json({
    updated_at: latest ? latest.at : 0,
    seen_at: seen ? seen.rules_seen_at : 0,
    unread: Boolean(latest && latest.at && (!seen || Number(seen.rules_seen_at || 0) < Number(latest.at))),
    closed: db.setting('rules_closed', false) === true,
  });
});

module.exports = { router, buildRules };
