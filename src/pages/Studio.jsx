import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, uploadFile } from '../api';
import { useApp } from '../store';
import { Avatar, Empty, Icon, Modal, Spinner, fmtCount, fmtDuration, timeAgo } from '../components/ui';
import { CreateModal } from '../components/Content';
import VideoEditor from '../components/VideoEditor';

export default function Studio() {
  const { user, toast } = useApp();
  const [data, setData] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [createKind, setCreateKind] = useState('post');
  const [music, setMusic] = useState([]);
  const [musicOpen, setMusicOpen] = useState(false);
  const [track, setTrack] = useState({ title: '', artist: '', url: '', license: 'free' });

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const payload = await api(`/users/${user.username}`);
      setData(payload);
    } catch (e) { toast(e.message, 'error'); }
  }, [user, toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { api('/music').then((d) => setMusic(d.items || [])).catch(() => {}); }, []);

  if (!user) return <Empty icon="video" title="Требуется вход" text="Войдите, чтобы открыть студию." />;
  if (!data) return <Spinner label="Открываем студию…" />;

  const removeVideo = async (id) => {
    if (!confirm('Удалить видео? Действие нельзя отменить.')) return;
    try {
      await api(`/videos/${id}`, { method: 'DELETE' });
      toast('Видео удалено.', 'success');
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const removePost = async (id) => {
    if (!confirm('Удалить публикацию?')) return;
    try {
      await api(`/posts/${id}`, { method: 'DELETE' });
      toast('Публикация удалена.', 'success');
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const addTrack = async () => {
    try {
      await api('/music', { method: 'POST', body: track });
      toast('Трек добавлен в библиотеку.', 'success');
      setMusicOpen(false);
      setTrack({ title: '', artist: '', url: '', license: 'free' });
      const d = await api('/music');
      setMusic(d.items || []);
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="page">
      <VideoEditor open={editorOpen} onClose={() => setEditorOpen(false)} onDone={() => { window.location.assign('/videos'); }} />
      <div className="page-head">
        <div>
          <h1 className="page-title">Студия VEXO</h1>
          <p className="page-sub">Загружайте видео, публикуйте новости и управляйте контентом</p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-sm" onClick={() => { setEditorOpen(true); }}>
            <Icon name="video" size={15} /> Загрузить видео
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => { setCreateKind('post'); setCreateOpen(true); }}>
            <Icon name="news" size={15} /> Публикация
          </button>
        </div>
      </div>

      <div className="grid-stats">
        <div className="card mini-stat"><span className="small dim">Видео</span><b>{fmtCount((data.videos || []).length)}</b></div>
        <div className="card mini-stat"><span className="small dim">Публикации</span><b>{fmtCount((data.posts || []).length)}</b></div>
        <div className="card mini-stat"><span className="small dim">Подписчики</span><b>{fmtCount((data.user.stats || {}).followers)}</b></div>
        <div className="card mini-stat"><span className="small dim">Очки</span><b>{fmtCount(user.points)}</b></div>
      </div>

      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 className="section-title" style={{ margin: 0 }}>Мои видео</h2>
          <button className="btn btn-ghost btn-sm" onClick={() => setMusicOpen(true)}><Icon name="music" size={15} /> Музыка</button>
        </div>
        {(data.videos || []).length ? (
          <div className="stack" style={{ marginTop: 12 }}>
            {data.videos.map((v) => (
              <div key={v.id} className="card row studio-row" style={{ gap: 12 }}>
                <div className="studio-thumb">
                  {v.thumb_url ? <img src={v.thumb_url} alt="" loading="lazy" /> : <video src={v.video_url} muted preload="metadata" />}
                  <span className="tag">{v.kind === 'short' ? 'Shorts' : fmtDuration(v.duration)}</span>
                </div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <b className="ellipsis">{v.title}</b>
                  <div className="small dim">{fmtCount(v.views)} просмотров · {fmtCount(v.like_count)} лайков · {timeAgo(v.created_at)}</div>
                </div>
                <Link to={`/watch/${v.id}`} className="btn btn-ghost btn-sm">Открыть</Link>
                <button className="btn btn-ghost btn-sm danger" onClick={() => removeVideo(v.id)}>Удалить</button>
              </div>
            ))}
          </div>
        ) : <Empty icon="video" title="Видео ещё нет" text="Загрузите первое видео — оно появится в ленте и Shorts." />}
      </section>

      <section className="card">
        <h2 className="section-title">Мои публикации</h2>
        {(data.posts || []).length ? (
          <div className="stack">
            {data.posts.map((p) => (
              <div key={p.id} className="card row" style={{ gap: 12 }}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <b className="ellipsis">{p.title || (p.body || '').slice(0, 60)}</b>
                  <div className="small dim">{p.type === 'news' ? 'Новость' : 'Публикация'} · {timeAgo(p.created_at)} · {fmtCount(p.like_count)} лайков</div>
                </div>
                <button className="btn btn-ghost btn-sm danger" onClick={() => removePost(p.id)}>Удалить</button>
              </div>
            ))}
          </div>
        ) : <Empty icon="news" title="Публикаций нет" text="Опубликуйте новость или пост в ленту." />}
      </section>

      <CreateModal open={createOpen} kind={createKind} onClose={() => setCreateOpen(false)} onCreated={load} />

      <Modal open={musicOpen} onClose={() => setMusicOpen(false)} title="Музыкальная библиотека">
        <div className="stack">
          <p className="small dim">Треки с разрешённой лицензией можно использовать в Shorts и видео.</p>
          <div className="stack" style={{ maxHeight: 240, overflow: 'auto' }}>
            {music.map((t) => (
              <div key={t.id} className="row small" style={{ justifyContent: 'space-between' }}>
                <span>{t.title} · <span className="dim">{t.artist}</span></span>
                {t.url ? <audio src={t.url} controls style={{ height: 28 }} /> : <span className="tag">{t.license}</span>}
              </div>
            ))}
            {!music.length ? <p className="small dim">Библиотека пуста.</p> : null}
          </div>
          <label className="field"><span>Название</span><input value={track.title} onChange={(e) => setTrack((t) => ({ ...t, title: e.target.value }))} /></label>
          <label className="field"><span>Исполнитель</span><input value={track.artist} onChange={(e) => setTrack((t) => ({ ...t, artist: e.target.value }))} /></label>
          <label className="field"><span>Лицензия</span>
            <select value={track.license} onChange={(e) => setTrack((t) => ({ ...t, license: e.target.value }))}>
              <option value="free">Свободная</option>
              <option value="cc">Creative Commons</option>
              <option value="platform">VEXO Platform</option>
            </select>
          </label>
          <label className="btn btn-ghost btn-sm">
            <Icon name="music" size={15} /> Загрузить трек
            <input type="file" accept="audio/*" hidden onChange={async (e) => {
              try {
                const res = await uploadFile(e.target.files[0], 'audio');
                setTrack((t) => ({ ...t, url: res.url }));
                toast('Аудио загружено.', 'success');
              } catch (error) { toast(error.message, 'error'); }
            }} />
          </label>
          <button className="btn btn-primary" onClick={addTrack} disabled={!track.title.trim()}>Добавить трек</button>
        </div>
      </Modal>
    </div>
  );
}
