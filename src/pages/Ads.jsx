import React, { useCallback, useEffect, useState } from 'react';
import { api, uploadFile } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Spinner, timeAgo } from '../components/ui';

const TYPES = [
  ['post', 'Рекламная публикация'],
  ['video', 'Рекламное видео'],
  ['channel', 'Продвижение канала'],
  ['blogger', 'Продвижение блогера'],
];

export default function Ads() {
  const { user, toast } = useApp();
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ type: 'post', title: '', body: '', media_url: '', target_url: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const payload = await api('/ads/mine');
      setData(payload);
    } catch (e) { toast(e.message, 'error'); }
  }, [toast]);

  useEffect(() => { if (user) load(); }, [user, load]);

  if (!user) return <Empty icon="megaphone" title="Требуется вход" text="Войдите, чтобы размещать рекламу." />;
  if (!data) return <Spinner label="Загружаем кабинет…" />;

  const create = async () => {
    setBusy(true);
    try {
      const res = await api('/ads', { method: 'POST', body: form });
      toast(res.message || 'Реклама создана.', 'success');
      setForm({ type: 'post', title: '', body: '', media_url: '', target_url: '' });
      await load();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const toggle = async (ad) => {
    try {
      await api(`/ads/${ad.id}`, { method: 'PATCH', body: { status: ad.status === 'active' ? 'paused' : 'active' } });
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Реклама</h1>
          <p className="page-sub">Бесплатные размещения по правилам платформы · {data.limits.used_today} из {data.limits.free_ads_per_day} за сутки</p>
        </div>
      </div>

      <div className="card ad-notice">
        <Icon name="megaphone" size={18} />
        <p className="small" style={{ margin: 0 }}>
          Все рекламные материалы помечаются знаком «Реклама». Частоту показа можно уменьшить в настройках профиля.
          Официальные материалы VEXO SOCIAL размещаются в отдельном блоке ленты.
        </p>
      </div>

      <div className="card stack">
        <h2 className="section-title" style={{ margin: 0 }}>Новое размещение</h2>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {TYPES.map(([id, label]) => (
            <button key={id} className={`chip ${form.type === id ? 'active' : ''}`} onClick={() => setForm((f) => ({ ...f, type: id }))}>{label}</button>
          ))}
        </div>
        <label className="field"><span>Заголовок</span><input value={form.title} maxLength={160} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} /></label>
        <label className="field"><span>Текст</span><textarea rows={3} maxLength={500} value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} /></label>
        <label className="field"><span>Ссылка (http(s):// или /)</span><input value={form.target_url} onChange={(e) => setForm((f) => ({ ...f, target_url: e.target.value }))} placeholder="/channels/1" /></label>
        <label className="btn btn-ghost btn-sm">
          <Icon name="image" size={15} /> Медиа (изображение или видео)
          <input type="file" accept="image/*,video/*" hidden onChange={async (e) => {
            try {
              const res = await uploadFile(e.target.files[0], /^video\//.test(e.target.files[0].type) ? 'video' : 'image');
              setForm((f) => ({ ...f, media_url: res.url }));
              toast('Медиа загружено.', 'success');
            } catch (error) { toast(error.message, 'error'); }
          }} />
        </label>
        {form.media_url ? <div className="small dim">Прикреплено: {form.media_url}</div> : null}
        <button className="btn btn-primary" onClick={create} disabled={busy || !form.title.trim()}>{busy ? 'Отправляем…' : 'Разместить'}</button>
      </div>

      <section className="card">
        <h2 className="section-title">Мои размещения</h2>
        {!data.items.length ? <Empty icon="megaphone" title="Пока нет рекламы" text="Создайте первое размещение — бесплатный слот активируется сразу." /> : null}
        <div className="stack">
          {data.items.map((ad) => (
            <div key={ad.id} className="card row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <span className={`tag ${ad.status === 'active' ? 'tag-ok' : ''}`}>{ad.status === 'active' ? 'Активна' : ad.status === 'pending' ? 'На проверке' : ad.status}</span>
              <div className="grow" style={{ minWidth: 0 }}>
                <b className="ellipsis">{ad.title}</b>
                <div className="small dim">{ad.type} · {ad.impressions} показов · {ad.clicks} переходов · {timeAgo(ad.created_at)}</div>
              </div>
              {ad.free_slot ? <span className="tag">бесплатно</span> : null}
              <button className="btn btn-ghost btn-sm" onClick={() => toggle(ad)}>{ad.status === 'active' ? 'Пауза' : 'Включить'}</button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
