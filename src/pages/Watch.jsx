import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Badges, Empty, Icon, Spinner, fmtCount, timeAgo } from '../components/ui';
import { CommentsBlock, FollowButton, VideoCard, UserChip } from '../components/Content';

export default function Watch() {
  const { id } = useParams();
  const { user, toast } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reactions, setReactions] = useState({});
  const [my, setMy] = useState(null);
  const [saved, setSaved] = useState(false);
  const [related, setRelated] = useState([]);
  const videoRef = useRef(null);
  const counted = useRef(false);

  const load = useCallback(async () => {
    try {
      const payload = await api(`/videos/${id}`);
      const video = payload.video || payload.item || payload;
      setData(video);
      setReactions(video.reactions || {});
      setMy(video.my_reaction || null);
      setSaved(Boolean(video.saved));
      const list = await api(`/videos?kind=${video.kind === 'short' ? 'short' : 'long'}&limit=8`);
      setRelated((list.items || []).filter((v) => String(v.id) !== String(video.id)).slice(0, 6));
    } catch (e) { setError(e.message); }
  }, [id]);

  useEffect(() => { setData(null); counted.current = false; load(); }, [load]);

  const countView = async () => {
    if (counted.current) return;
    counted.current = true;
    try {
      const res = await api(`/videos/${id}/view`, { method: 'POST' });
      if (res.views) setData((v) => (v ? { ...v, views: res.views } : v));
    } catch { /* ignore */ }
  };

  const react = async () => {
    if (!user) { toast('Войдите, чтобы реагировать.', 'error'); return; }
    try {
      const res = await api('/reactions', { method: 'POST', body: { targetType: 'video', targetId: Number(id), type: my || 'like' } });
      setReactions(res.reactions || {});
      setMy(res.my_reaction || null);
    } catch (e) { toast(e.message, 'error'); }
  };

  const save = async () => {
    if (!user) { toast('Войдите, чтобы сохранять.', 'error'); return; }
    try {
      const res = await api('/saves', { method: 'POST', body: { targetType: 'video', targetId: Number(id) } });
      setSaved(Boolean(res.saved));
      toast(res.saved ? 'Сохранено.' : 'Удалено из сохранённых.', 'success');
    } catch (e) { toast(e.message, 'error'); }
  };

  if (error) return <Empty icon="alert" title="Видео недоступно" text={error}><Link to="/videos" className="btn btn-ghost btn-sm">К видео</Link></Empty>;
  if (!data) return <Spinner label="Загружаем видео…" />;

  const total = Object.values(reactions || {}).reduce((a, b) => a + Number(b || 0), 0);
  const trimStart = Number(data.trim_start) || 0;
  const trimEnd = Number(data.trim_end) || 0;

  return (
    <div className="page watch-page">
      <div className="watch-main">
        <div className="watch-player">
          <video
            ref={videoRef}
            src={data.video_url}
            poster={data.thumb_url || undefined}
            controls
            playsInline
            preload="metadata"
            onPlay={countView}
            onLoadedMetadata={(e) => { if (trimStart) e.currentTarget.currentTime = trimStart; }}
            onTimeUpdate={(e) => {
              if (trimEnd && e.currentTarget.currentTime >= trimEnd) {
                e.currentTarget.currentTime = trimStart;
                e.currentTarget.pause();
              }
            }}
          />
        </div>

        <h1 className="watch-title">{data.title || 'Без названия'}</h1>
        <div className="row small dim" style={{ gap: 12 }}>
          <span>{fmtCount(data.views || 0)} просмотров</span>
          <span>{timeAgo(data.created_at)}</span>
          {data.kind === 'short' ? <span className="tag">SHORT</span> : null}
          {data.channel_name ? <span className="tag">{data.channel_name}</span> : null}
        </div>

        <div className="watch-bar card">
          <UserChip user={data.author} sub={data.author.bio || `@${data.author.username}`} />
          <div className="row" style={{ gap: 8 }}>
            <FollowButton user={data.author} />
            <button className={`btn btn-sm ${my ? 'btn-primary' : 'btn-ghost'}`} onClick={react}>
              <Icon name={my ? 'heart-filled' : 'heart'} size={15} /> {fmtCount(total)}
            </button>
            <button className={`btn btn-sm ${saved ? 'btn-primary' : 'btn-ghost'}`} onClick={save}>
              <Icon name={saved ? 'bookmark-filled' : 'bookmark'} size={15} />
            </button>
          </div>
        </div>

        {data.description ? <p className="watch-desc">{data.description}</p> : null}
        {data.music ? (
          <div className="music-line card">
            <Icon name="music" size={16} />
            <div className="grow">
              <b>{data.music.title}</b>
              <div className="small dim">{data.music.artist} · лицензия {data.music.license || 'VEXO'}</div>
            </div>
            <audio src={data.music.url} controls preload="none" style={{ maxWidth: 220 }} />
          </div>
        ) : null}

        <section className="card comments-card">
          <h3 className="section-title">Комментарии</h3>
          <CommentsBlock targetType="video" targetId={data.id} count={data.comment_count} />
        </section>
      </div>

      <aside className="watch-side">
        <h3 className="section-title">Смотрите также</h3>
        <div className="stack">
          {related.map((video) => <VideoCard key={video.id} video={video} compact />)}
        </div>
        {related.length === 0 ? <p className="small dim">Похожих видео пока нет.</p> : null}
      </aside>
    </div>
  );
}
