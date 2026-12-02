import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Avatar, Badges, Empty, Icon, Spinner, fmtCount, fmtDuration } from '../components/ui';
import { CommentsBlock } from '../components/Content';

function ShortSlide({ video }) {
  const { user, toast } = useApp();
  const ref = useRef(null);
  const [muted, setMuted] = useState(true);
  const [reactions, setReactions] = useState(video.reactions || {});
  const [my, setMy] = useState(video.my_reaction || null);
  const [openComments, setOpenComments] = useState(false);
  const [following, setFollowing] = useState(Boolean(video.author.is_following));
  const [views, setViews] = useState(video.views || 0);

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target;
        if (entry.isIntersecting) {
          el.play().catch(() => {});
          if (!el.dataset.counted) {
            el.dataset.counted = '1';
            api(`/videos/${video.id}/view`, { method: 'POST' }).then((d) => { if (d.views) setViews(d.views); }).catch(() => {});
          }
        } else {
          el.pause();
        }
      }
    }, { threshold: 0.6 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [video.id]);

  const total = Object.values(reactions || {}).reduce((a, b) => a + Number(b || 0), 0);

  const like = async () => {
    if (!user) { toast('Войдите, чтобы реагировать.', 'error'); return; }
    try {
      const data = await api('/reactions', { method: 'POST', body: { targetType: 'video', targetId: video.id, type: my ? my : 'like' } });
      setReactions(data.reactions || {});
      setMy(data.my_reaction || null);
    } catch (error) { toast(error.message, 'error'); }
  };

  const follow = async () => {
    if (!user) { toast('Войдите, чтобы подписаться.', 'error'); return; }
    try {
      const data = await api(`/users/${video.author.id}/follow`, { method: following ? 'DELETE' : 'POST' });
      setFollowing(Boolean(data.following));
    } catch (error) { toast(error.message, 'error'); }
  };

  return (
    <section className="short-slide">
      <video
        ref={ref}
        className="short-video"
        src={video.video_url}
        poster={video.thumb_url || undefined}
        loop
        muted={muted}
        playsInline
        onClick={(e) => { if (e.currentTarget.paused) e.currentTarget.play().catch(() => {}); else e.currentTarget.pause(); }}
      />
      <button className="short-mute" onClick={() => setMuted((v) => !v)} title={muted ? 'Включить звук' : 'Выключить звук'}>
        <Icon name={muted ? 'volume-off' : 'volume'} size={17} />
      </button>

      <div className="short-overlay">
        <div className="short-author">
          <Link to={`/u/${video.author.username}`}>
            <Avatar user={video.author} size={42} ring />
          </Link>
          <div className="grow">
            <Link to={`/u/${video.author.username}`} className="row" style={{ gap: 5, fontWeight: 800 }}>
              @{video.author.username} <Badges badges={video.author.badges} size={13} />
            </Link>
            <div className="small dim">{fmtCount(views)} просмотров · {video.kind === 'short' ? 'SHORT' : fmtDuration(video.duration)}</div>
          </div>
          {user && user.id !== video.author.id ? (
            <button className={`btn btn-sm ${following ? 'btn-ghost' : 'btn-primary'}`} onClick={follow}>
              {following ? 'Вы подписаны' : 'Подписаться'}
            </button>
          ) : null}
        </div>
        {video.title ? <h3 className="short-title">{video.title}</h3> : null}
        {video.description ? <p className="short-desc">{video.description}</p> : null}
        {video.music ? (
          <div className="short-music"><Icon name="music" size={13} /> {video.music.artist} — {video.music.title}</div>
        ) : null}
      </div>

      <div className="short-rail">
        <button className={`rail-btn ${my ? 'active' : ''}`} onClick={like}>
          <span className="rail-icon"><Icon name={my ? 'heart-filled' : 'heart'} size={23} /></span>
          <span>{fmtCount(total)}</span>
        </button>
        <button className="rail-btn" onClick={() => setOpenComments((v) => !v)}>
          <span className="rail-icon"><Icon name="comment" size={22} /></span>
          <span>{fmtCount(video.comment_count || 0)}</span>
        </button>
        <Link to={`/watch/${video.id}`} className="rail-btn">
          <span className="rail-icon"><Icon name="share" size={22} /></span>
          <span>Открыть</span>
        </Link>
      </div>

      {openComments ? (
        <div className="short-comments card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b>Комментарии</b>
            <button className="icon-btn sm" onClick={() => setOpenComments(false)}><Icon name="x" size={16} /></button>
          </div>
          <CommentsBlock targetType="video" targetId={video.id} count={video.comment_count} />
        </div>
      ) : null}
    </section>
  );
}

export default function Shorts() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api('/videos?kind=short&limit=20');
      setItems(data.items || []);
    } catch (e) { setError(e.message); setItems([]); }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="shorts-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">VEXO SHORTS</h1>
          <p className="page-sub">Короткие видео с музыкой из разрешённой библиотеки</p>
        </div>
        <Link to="/studio" className="btn btn-primary btn-sm"><Icon name="plus" size={15} /> Загрузить Short</Link>
      </div>

      {items === null ? <Spinner label="Загружаем shorts…" /> : null}
      {error ? <p className="small danger">{error}</p> : null}
      {items && items.length === 0 ? (
        <Empty icon="shorts" title="Пока нет коротких видео" text="Загрузите первый VEXO Short — вертикальное видео до 60 секунд.">
          <Link to="/studio" className="btn btn-primary btn-sm">Загрузить видео</Link>
        </Empty>
      ) : null}

      <div className="shorts-feed">
        {items ? items.map((video) => <ShortSlide key={video.id} video={video} />) : null}
      </div>
    </div>
  );
}
