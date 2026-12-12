import React, { useEffect, useRef, useState } from 'react';
import { api, uploadFile } from '../api';
import { useApp } from '../store';
import { Icon } from './ui';

const MAX_BYTES = Math.round(1.35 * 1024 * 1024 * 1024);

const fmtTime = (sec) => {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

const fmtBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
  return `${(n / (1024 * 1024)).toFixed(1)} МБ`;
};

/**
 * Редактор видео VEXO: запись камерой или выбор файла (до 1,35 ГБ),
 * обрезка моментов, текст поверх кадра, музыка из библиотеки или с телефона,
 * предпросмотр результата и публикация.
 */
export default function VideoEditor({ open, onClose, onDone, defaultKind = 'long' }) {
  const { user, toast } = useApp();
  const [caps, setCaps] = useState(null);
  const [source, setSource] = useState(null);
  const [duration, setDuration] = useState(0);
  const [trim, setTrim] = useState({ start: 0, end: 0 });
  const [overlay, setOverlay] = useState({ value: '', position: 'bottom', from: 0, to: 5 });
  const [musicQuery, setMusicQuery] = useState('');
  const [tracks, setTracks] = useState([]);
  const [track, setTrack] = useState(null);
  const [musicFile, setMusicFile] = useState(null);
  const [musicUrl, setMusicUrl] = useState('');
  const [volume, setVolume] = useState(0.6);
  const [form, setForm] = useState({ title: '', description: '', kind: 'long' });
  const [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState(false);
  const [clock, setClock] = useState(0);
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState(0);

  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const metaRef = useRef('');

  useEffect(() => {
    if (!open) return;
    api('/editor/capabilities').then(setCaps).catch(() => setCaps({ ffmpeg: false }));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setForm((f) => ({ ...f, kind: defaultKind === 'short' ? 'short' : 'long' }));
  }, [open, defaultKind]);

  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => {
      api(`/music?q=${encodeURIComponent(musicQuery)}`)
        .then((data) => setTracks(data.items || []))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [open, musicQuery]);

  useEffect(() => () => {
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
  }, []);

  if (!open || !user) return null;

  const pickFile = (file) => {
    if (!file) return;
    if (!String(file.type || '').startsWith('video/')) {
      toast('Выберите видеофайл.', 'error');
      return;
    }
    if (file.size > MAX_BYTES) {
      toast(`Файл ${fmtBytes(file.size)} больше лимита 1,35 ГБ.`, 'error');
      return;
    }
    if (source && source.url) URL.revokeObjectURL(source.url);
    const url = URL.createObjectURL(file);
    metaRef.current = '';
    setSource({ file, url, name: file.name, size: file.size });
    setDuration(0);
    setTrim({ start: 0, end: 0 });
    setOverlay((o) => ({ ...o, from: 0, to: 5 }));
    setPreview(false);
  };

  const startRecord = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: true });
      streamRef.current = stream;
      const node = videoRef.current;
      if (node) {
        node.srcObject = stream;
        node.muted = true;
        node.play().catch(() => {});
      }
      const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
        .find((type) => window.MediaRecorder && window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(type)) || '';
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data && event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const type = recorder.mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        setRecording(false);
        if (blob.size < 1200) {
          toast('Запись пустая — попробуйте ещё раз.', 'error');
          return;
        }
        const file = new File([blob], `vexo-record-${Date.now()}.webm`, { type });
        pickFile(file);
        toast('Запись готова — можно монтировать.', 'success');
      };
      recorder.start(1000);
      recorderRef.current = recorder;
      setSource(null);
      setPreview(false);
      setRecording(true);
    } catch (err) {
      toast(`Камера недоступна: ${err.message}`, 'error');
    }
  };

  const stopRecord = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
  };

  const onMeta = () => {
    const node = videoRef.current;
    if (!node || !source) return;
    const total = node.duration;
    if (!Number.isFinite(total) || total <= 0) return;
    if (metaRef.current === source.url) return;
    metaRef.current = source.url;
    setDuration(total);
    setTrim({ start: 0, end: total });
    setOverlay((o) => ({ ...o, from: 0, to: Math.min(total, 5) }));
  };

  const startPreview = () => {
    const node = videoRef.current;
    if (!node) return;
    setPreview(true);
    node.currentTime = trim.start || 0;
    node.muted = false;
    node.volume = 1;
    node.play().catch(() => {});
    const audio = audioRef.current;
    if (audio && (track || musicUrl)) {
      audio.currentTime = 0;
      audio.volume = volume;
      audio.play().catch(() => {});
    }
  };

  const stopPreview = () => {
    const node = videoRef.current;
    if (node) node.pause();
    if (audioRef.current) audioRef.current.pause();
    setPreview(false);
  };

  const onTimeUpdate = () => {
    const node = videoRef.current;
    if (!node) return;
    setClock(node.currentTime);
    if (preview && trim.end && node.currentTime >= trim.end) {
      node.currentTime = trim.start || 0;
      const audio = audioRef.current;
      if (audio && !audio.paused) audio.currentTime = 0;
    }
  };

  const pickMusicFile = (file) => {
    if (!file) return;
    if (!String(file.type || '').startsWith('audio/')) {
      toast('Выберите аудиофайл (mp3, m4a, wav).', 'error');
      return;
    }
    if (file.size > 64 * 1024 * 1024) {
      toast('Песня больше 64 МБ.', 'error');
      return;
    }
    if (musicUrl) URL.revokeObjectURL(musicUrl);
    setMusicFile(file);
    setMusicUrl(URL.createObjectURL(file));
    setTrack(null);
    toast('Песня добавлена из вашего устройства.', 'success');
  };

  const waitJob = (id) => new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const data = await api(`/editor/jobs/${id}`);
        setProgress(data.job.progress || 0);
        if (data.job.status === 'done') { resolve(data.job.output_url); return; }
        if (data.job.status === 'failed') { reject(new Error(data.job.error || 'Ошибка монтажа.')); return; }
        setTimeout(tick, 1500);
      } catch (err) { reject(err); }
    };
    tick();
  });

  const publish = async () => {
    if (!source) {
      toast('Сначала запишите видео или выберите файл.', 'error');
      return;
    }
    const start = Math.max(0, Number(trim.start) || 0);
    const end = Number(trim.end) || duration;
    const finalDuration = Math.max(1, Math.round((end - start) * 10) / 10);
    if (form.kind === 'short' && finalDuration > 180) {
      toast('SHORTS — до 180 секунд. Выберите «Длинное видео».', 'error');
      return;
    }
    setBusy('upload');
    setProgress(0);
    try {
      const uploaded = await uploadFile(source.file, 'video', setProgress);
      let soundUrl = '';
      if (musicFile) {
        const audio = await uploadFile(musicFile, 'audio', setProgress);
        soundUrl = audio.url;
      } else if (track) {
        soundUrl = track.url;
      }
      const hasText = !!overlay.value.trim();
      const needsRender = start > 0.05 || (duration > 0 && end < duration - 0.05) || hasText || !!soundUrl;
      let finalUrl = uploaded.url;
      if (needsRender && caps && caps.ffmpeg === false) {
        toast('Монтаж на сервере недоступен — публикую оригинал без монтажа.', 'error');
      } else if (needsRender) {
        setBusy('render');
        setProgress(0);
        const created = await api('/editor/render', {
          method: 'POST',
          body: {
            video_url: uploaded.url,
            start,
            end,
            text: overlay.value.trim(),
            text_position: overlay.position,
            text_from: Math.max(0, Number(overlay.from) || 0),
            text_to: Number(overlay.to) || finalDuration,
            music_url: soundUrl,
            music_volume: volume,
          },
        });
        finalUrl = await waitJob(created.job_id);
      }
      setBusy('publish');
      await api('/videos', {
        method: 'POST',
        body: {
          video_url: finalUrl,
          title: form.title.trim() || 'Без названия',
          description: form.description,
          kind: form.kind,
          duration: finalDuration,
          music_id: track ? track.id : null,
          trim_start: start,
          trim_end: end,
        },
      });
      toast('Видео опубликовано!', 'success');
      setSource(null);
      setPreview(false);
      setForm({ title: '', description: '', kind: 'long' });
      setOverlay({ value: '', position: 'bottom', from: 0, to: 5 });
      setTrack(null);
      setMusicFile(null);
      setMusicUrl('');
      if (onDone) onDone();
      if (onClose) onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
      setProgress(0);
    }
  };

  const soundLabel = musicFile ? `С телефона: ${musicFile.name}` : track ? `${track.artist} — ${track.title}` : 'Без музыки';
  const textVisible = preview && overlay.value.trim()
    && clock >= (Number(overlay.from) || 0) && clock <= (Number(overlay.to) || duration || 0);

  return (
    <div className="ve-overlay" role="dialog" aria-modal="true">
      <div className="ve-card">
        <div className="ve-head">
          <div>
            <h2 className="section-title" style={{ margin: 0 }}>Редактор видео</h2>
            <p className="small dim" style={{ margin: '4px 0 0' }}>
              Запись или файл до 1,35 ГБ · музыка · текст · предпросмотр перед публикацией
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={!!busy}>×</button>
        </div>

        <div className="ve-body">
          <section className="ve-block">
            <h3 className="ve-step">1. Видео</h3>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {!recording ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={startRecord} disabled={!!busy}>
                  <Icon name="video" size={15} /> Записать с камеры
                </button>
              ) : (
                <button type="button" className="btn btn-danger btn-sm" onClick={stopRecord}>■ Остановить запись</button>
              )}
              <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                <Icon name="upload" size={15} /> Выбрать файл
                <input type="file" accept="video/*" hidden onChange={(e) => pickFile(e.target.files && e.target.files[0])} />
              </label>
              {source ? <span className="small dim ellipsis">{source.name} · {fmtBytes(source.size)}</span> : null}
            </div>
            {caps && caps.ffmpeg === false ? (
              <p className="small" style={{ color: '#fca5a5', marginTop: 8 }}>
                Монтаж на сервере недоступен — публикация пойдёт без обрезки и музыки.
              </p>
            ) : null}
          </section>

          {(source || recording) ? (
            <section className="ve-block">
              <div className="ve-stage">
                <video
                  ref={videoRef}
                  src={source ? source.url : undefined}
                  className="ve-video"
                  playsInline
                  onLoadedMetadata={onMeta}
                  onTimeUpdate={onTimeUpdate}
                  controls={!recording}
                />
                {textVisible ? (
                  <div className={`ve-text ve-text-${overlay.position}`}>{overlay.value}</div>
                ) : null}
              </div>
              <audio ref={audioRef} src={track ? track.url : (musicUrl || undefined)} loop />

              <h3 className="ve-step">2. Обрезка</h3>
              <div className="ve-trim">
                <label>Начало: <b>{fmtTime(trim.start)}</b>
                  <input type="range" min="0" max={Math.max(1, duration)} step="0.1" value={trim.start}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      setTrim((t) => ({ start: Math.min(value, Math.max(0, (t.end || duration) - 1)), end: t.end || duration }));
                    }} />
                </label>
                <label>Конец: <b>{fmtTime(trim.end)}</b>
                  <input type="range" min="0" max={Math.max(1, duration)} step="0.1" value={trim.end}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      setTrim((t) => ({ start: t.start, end: Math.max(value, t.start + 1) }));
                    }} />
                </label>
                <div className="small dim">Итог: {fmtTime(Math.max(0, (trim.end || 0) - (trim.start || 0)))} из {fmtTime(duration)}</div>
              </div>

              <h3 className="ve-step">3. Текст на видео</h3>
              <div className="ve-grid">
                <input className="input" placeholder="Например: Смотри до конца!" maxLength={200}
                  value={overlay.value} onChange={(e) => setOverlay((o) => ({ ...o, value: e.target.value }))} />
                <select className="select" value={overlay.position}
                  onChange={(e) => setOverlay((o) => ({ ...o, position: e.target.value }))}>
                  <option value="top">Сверху</option>
                  <option value="center">По центру</option>
                  <option value="bottom">Снизу</option>
                </select>
                <label className="small">С <b>{fmtTime(overlay.from)}</b>
                  <input type="range" min="0" max={Math.max(1, duration)} step="0.5" value={overlay.from}
                    onChange={(e) => setOverlay((o) => ({ ...o, from: Number(e.target.value) }))} />
                </label>
                <label className="small">До <b>{fmtTime(overlay.to)}</b>
                  <input type="range" min="0" max={Math.max(1, duration)} step="0.5" value={overlay.to}
                    onChange={(e) => setOverlay((o) => ({ ...o, to: Number(e.target.value) }))} />
                </label>
              </div>

              <h3 className="ve-step">4. Музыка</h3>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <input className="input" style={{ maxWidth: 280 }} placeholder="Название песни или исполнитель"
                  value={musicQuery} onChange={(e) => setMusicQuery(e.target.value)} />
                <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                  <Icon name="music" size={15} /> Своя песня с телефона
                  <input type="file" accept="audio/*" hidden onChange={(e) => pickMusicFile(e.target.files && e.target.files[0])} />
                </label>
                {track || musicFile ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setTrack(null); setMusicFile(null); setMusicUrl(''); }}>
                    Убрать музыку
                  </button>
                ) : null}
              </div>
              <div className="ve-tracks">
                {tracks.slice(0, 8).map((item) => (
                  <button key={item.id} type="button"
                    className={`ve-track ${track && track.id === item.id ? 'active' : ''}`}
                    onClick={() => { setTrack(item); setMusicFile(null); if (musicUrl) { URL.revokeObjectURL(musicUrl); setMusicUrl(''); } }}>
                    <span className="ellipsis">{item.title} — {item.artist}</span>
                    <span className="small dim">{fmtTime(item.duration)}</span>
                  </button>
                ))}
                {!tracks.length ? <span className="small dim">Песни не найдены — попробуйте другое название.</span> : null}
              </div>
              <label className="small" style={{ display: 'block', marginTop: 8 }}>
                Громкость музыки: {Math.round(volume * 100)}%
                <input type="range" min="0" max="1" step="0.05" value={volume} onChange={(e) => setVolume(Number(e.target.value))} />
              </label>
              <p className="small dim" style={{ marginTop: 6 }}>Выбрано: {soundLabel}</p>

              <h3 className="ve-step">5. Посмотреть результат целиком</h3>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {!preview ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={startPreview} disabled={!source || recording}>
                    <Icon name="play" size={15} /> Смотреть результат с песней
                  </button>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={stopPreview}>■ Остановить</button>
                )}
                <span className="small dim">{fmtTime(clock)} / {fmtTime(trim.end || duration)}</span>
              </div>

              <div style={{
                marginTop: 10, padding: 12, borderRadius: 12,
                border: '1px solid rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.05)',
              }}>
                <div className="small" style={{ fontWeight: 700, marginBottom: 8 }}>Итог перед публикацией</div>
                <div className="ve-summary">
                  <div className="ve-summary-row"><span>Файл</span><b className="ellipsis">{source ? `${source.name} · ${fmtBytes(source.size)}` : 'не выбран'}</b></div>
                  <div className="ve-summary-row"><span>Длительность</span><b>{fmtTime(Math.max(0, (trim.end || 0) - (trim.start || 0)))} из {fmtTime(duration)}</b></div>
                  <div className="ve-summary-row"><span>Текст на видео</span><b className="ellipsis">{overlay.value.trim() ? `«${overlay.value.trim()}»` : 'без текста'}</b></div>
                  <div className="ve-summary-row"><span>Песня</span><b className="ellipsis">{soundLabel}</b></div>
                  <div className="ve-summary-row"><span>Формат</span><b>{form.kind === 'short' ? 'SHORT (до 180 сек)' : 'Длинное видео'}</b></div>
                </div>
                <p className="small dim" style={{ margin: '8px 0 0' }}>
                  Нажмите «Смотреть результат с песней» — плеер выше проиграет выбранный кусок вместе с музыкой и текстом, как увидят зрители.
                </p>
              </div>
            </section>
          ) : null}

          <section className="ve-block">
            <h3 className="ve-step">6. Публикация</h3>
            <div className="ve-grid">
              <input className="input" placeholder="Название видео" maxLength={160}
                value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
              <select className="select" value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}>
                <option value="long">Длинное видео</option>
                <option value="short">SHORT (до 180 секунд)</option>
              </select>
            </div>
            <textarea className="textarea" rows={2} placeholder="Описание и хештеги" maxLength={4000}
              value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            {busy ? (
              <div className="ve-progress">
                <div className="ve-progress-bar" style={{ width: `${progress}%` }} />
                <span className="small">
                  {busy === 'upload' ? `Загрузка ${progress}%` : busy === 'render' ? `Монтаж ${progress}%` : 'Публикация…'}
                </span>
              </div>
            ) : null}
            <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" onClick={publish} disabled={!!busy || !source}>
                Опубликовать
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={!!busy}>Отмена</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
