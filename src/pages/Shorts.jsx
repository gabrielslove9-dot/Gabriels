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
  const [following, setFollowing] = useState(Boolean(video.author && video.author.is_following));
  const [views, setViews] = useState(video.views || 0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target;
        if (entry.isIntersecting) {
          el.play().then(() => setPaused(false)).catch(() => {});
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

  const togglePlay = (event) => {
    const node = event.currentTarget;
    if (node.paused) node.play().then(() => setPaused(false)).catch(() => {});
    else { node.pause(); setPaused(true); }
  };

  return (
    <section className="short-slide">
      <div className="short-stage">
        <video
          ref={ref}
          className="short-video"
          src={video.video_url}
          poster={video.thumb_url || undefined}
          loop
          muted={muted}
          playsInline
          onClick={togglePlay}
        />

        <button
          type="button"
          className="short-mute"
          onClick={() => setMuted((v) => !v)}
          aria-label={muted ? 'Включить звук' : 'Выключить звук'}
          title={muted ? 'Включить звук' : 'Выключить звук'}
        >
          <Icon name="music" size={16} />
          <span>{muted ? 'звук' : 'вкл'}</span>
        </button>

        {paused ? <button type="button" className="short-play" onClick={() => { const n = ref.current; if (n) n.play().then(() => setPaused(false)).catch(() => {}); }} aria-label="Воспроизвести"><Icon name="play" size={26} /></button> : null}

        <div className="short-info">
          <div className="short-author">
            <Link to={`/u/${video.author.username}`}>
              <Avatar user={video.author} size={40} ring />
            </Link>
            <div className="grow">
              <Link to={`/u/${video.author.username}`} className="row short-author-name" style={{ gap: 5 }}>
                @{video.author.username} <Badges badges={video.author.badges} size={13} />
              </Link>
              <div className="short-meta">{fmtCount(views)} просмотров · {video.duration ? fmtDuration(video.duration) : 'SHORT'}</div>
            </div>
            {user && video.author && user.id !== video.author.id ? (
              <button type="button" className={`btn btn-sm ${following ? 'btn-ghost' : 'btn-primary'}`} onClick={follow}>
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
          <button type="button" className={`rail-btn ${my ? 'active' : ''}`} onClick={like} aria-label="Нравится">
            <span className="rail-icon"><Icon name="heart" size={22} filled={Boolean(my)} /></span>
            <span>{fmtCount(total)}</span>
          </button>
          <button type="button" className="rail-btn" onClick={() => setOpenComments((v) => !v)} aria-label="Комментарии">
            <span className="rail-icon"><Icon name="message" size={22} /></span>
            <span>{fmtCount(video.comment_count || 0)}</span>
          </button>
          <Link to={`/watch/${video.id}`} className="rail-btn" aria-label="Открыть видео">
            <span className="rail-icon"><Icon name="share" size={21} /></span>
            <span>Открыть</span>
          </Link>
        </div>

        {openComments ? (
          <div className="short-sheet">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <b>Комментарии</b>
              <button type="button" className="icon-btn sm" onClick={() => setOpenComments(false)} aria-label="Закрыть комментарии"><Icon name="close" size={16} /></button>
            </div>
            <CommentsBlock targetType="video" targetId={video.id} count={video.comment_count} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ShortViewer({ items, startIndex, onClose }) {
  const scroller = useRef(null);

  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const target = node.children[startIndex];
    if (target) target.scrollIntoView({ block: 'start' });
  }, [startIndex]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event) => {
      if (event.key === 'Escape') { onClose(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const node = scroller.current;
      if (!node) return;
      event.preventDefault();
      node.scrollBy({ top: (event.key === 'ArrowDown' ? 1 : -1) * node.clientHeight, behavior: 'smooth' });
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  return (
    <div className="short-viewer" role="dialog" aria-modal="true" aria-label="Лента коротких видео">
      <div className="short-viewer-head">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Назад к сетке">
          <Icon name="back" size={18} />
        </button>
        <b>VEXO SHORTS</b>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть ленту">
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="short-scroll" ref={scroller}>
        {items.map((video) => <ShortSlide key={video.id} video={video} />)}
      </div>
    </div>
  );
}

export default function Shorts() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [openIndex, setOpenIndex] = useState(-1);

  const load = useCallback(async () => {
    try {
      const data = await api('/videos?kind=short&limit=40');
      setItems(data.items || []);
    } catch (e) { setError(e.message); setItems([]); }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="shorts-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">VEXO SHORTS</h1>
          <p className="page-sub">Нажмите на ролик — откроется лента с лайками и комментариями</p>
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

      {items && items.length > 0 ? (
        <div className="shorts-grid">
          {items.map((video, index) => (
            <button
              key={video.id}
              type="button"
              className="short-tile"
              onClick={() => setOpenIndex(index)}
              aria-label={`Смотреть ${video.title || 'short'}`}
            >
              {video.thumb_url ? (
                <img src={video.thumb_url} alt={video.title || 'Short'} loading="lazy" />
              ) : video.video_url ? (
                <video src={`${video.video_url}#t=0.1`} preload="metadata" muted playsInline />
              ) : (
                <span className="short-tile-fallback"><Icon name="shorts" size={26} /></span>
              )}
              <span className="short-tile-views"><Icon name="eye" size={11} /> {fmtCount(video.views || 0)}</span>
              {video.duration ? <span className="short-tile-time">{fmtDuration(video.duration)}</span> : null}
              <span className="short-tile-play"><Icon name="play" size={20} /></span>
            </button>
          ))}
        </div>
      ) : null}

      {openIndex >= 0 && items ? (
        <ShortViewer items={items} startIndex={openIndex} onClose={() => setOpenIndex(-1)} />
      ) : null}
    </div>
  );
}
