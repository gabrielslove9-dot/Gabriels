'use strict';

/**
 * Тесты монтажа видео: лимит файла, аргументы ffmpeg и настоящий рендер.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const config = require('../server/config');
const render = require('../server/lib/render');

test('лимит видео — до 1,35 ГБ', () => {
  const gb = config.MAX_VIDEO_BYTES / (1024 * 1024 * 1024);
  assert.ok(Math.abs(gb - 1.35) < 0.005, `лимит ${gb} ГБ`);
  assert.ok(config.MAX_AUDIO_BYTES > 0);
});

test('аргументы монтажа содержат обрезку, текст и музыку', () => {
  const args = render.buildArgs({
    input: '/tmp/in.mp4',
    output: '/tmp/out.mp4',
    start: 2,
    duration: 5,
    music: '/tmp/song.mp3',
    volume: 0.5,
    text: 'Привет VEXO',
    textPosition: 'bottom',
    textFrom: 0,
    textTo: 5,
    font: '/tmp/font.ttf',
    textFile: '/tmp/text.txt',
    inputHasAudio: true,
  });
  const line = args.join(' ');
  assert.ok(line.includes('-ss 2'), 'нет обрезки начала');
  assert.ok(line.includes('-t 5'), 'нет длительности');
  assert.ok(line.includes('drawtext'), 'нет текста поверх видео');
  assert.ok(line.includes('amix'), 'нет смешивания музыки');
});

test('монтаж реально рендерит видео с музыкой и текстом', async () => {
  assert.ok(render.ffmpegAvailable(), 'в образе нет ffmpeg — монтаж не работает');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vexo-render-test-'));
  try {
    const input = path.join(dir, 'in.mp4');
    const music = path.join(dir, 'song.mp3');
    const output = path.join(dir, 'out.mp4');

    const src = spawnSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15:duration=4',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-shortest',
      '-pix_fmt', 'yuv420p', input,
    ], { encoding: 'utf8' });
    assert.equal(src.status, 0, `не создал тестовое видео: ${(src.stderr || '').slice(-400)}`);

    const snd = spawnSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', music,
    ], { encoding: 'utf8' });
    assert.equal(snd.status, 0, `не создал тестовую песню: ${(snd.stderr || '').slice(-400)}`);

    const result = await render.renderClip({
      input,
      output,
      start: 0.5,
      end: 2.5,
      music,
      volume: 0.5,
      text: 'VEXO TEST',
      textPosition: 'bottom',
      textFrom: 0,
      textTo: 2,
    });

    assert.ok(fs.existsSync(output), 'файл после монтажа не создан');
    assert.ok(fs.statSync(output).size > 2000, 'файл после монтажа пустой');
    assert.ok(result.duration >= 1.5 && result.duration <= 2.6, `длительность ${result.duration}`);
    assert.equal(result.hasAudio, true, 'звук потерян');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('файл без видео отклоняется с понятной ошибкой', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vexo-render-test-'));
  try {
    const input = path.join(dir, 'note.txt');
    fs.writeFileSync(input, 'это не видео');
    await assert.rejects(
      () => render.renderClip({ input, output: path.join(dir, 'out.mp4') }),
      (err) => Boolean(err && err.message),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('видео с телефона без типа загружается по имени файла', async () => {
  const { Readable } = require('node:stream');
  const { saveStream } = require('../server/lib/upload');
  const req = Readable.from([Buffer.from('fake-mp4-bytes-for-test')]);
  req.headers = {
    'content-type': 'application/octet-stream',
    'x-file-name': encodeURIComponent('clip from phone.mp4'),
  };
  const saved = await saveStream(req, { folder: 'video', kinds: ['video/'] });
  try {
    assert.equal(saved.mime, 'video/mp4');
    assert.ok(saved.url.endsWith('.mp4'), saved.url);
    assert.ok(fs.existsSync(saved.path));
  } finally {
    fs.rmSync(saved.path, { force: true });
  }
});

test('файл без типа и без имени файла по-прежнему отклоняется', async () => {
  const { Readable } = require('node:stream');
  const { saveStream } = require('../server/lib/upload');
  const req = Readable.from([Buffer.from('x')]);
  req.headers = { 'content-type': 'application/octet-stream' };
  await assert.rejects(
    () => saveStream(req, { folder: 'video', kinds: ['video/'] }),
    (err) => err && err.status === 415,
  );
});
