import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Avatar, Badges, Empty, Icon, Spinner, fmtCount, timeAgo } from '../components/ui';
import { PostCard, VideoCard } from '../components/Content';

export default function Search() {
  const [params, setParams] = useSearchParams();
  const { toast } = useApp();
  const initial = params.get('q') || '';
  const [q, setQ] = useState(initial);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState('all');

  const run = async (query) => {
    if (!query.trim()) { setData(null); return; }
    setLoading(true);
    try {
      const payload = await api(`/search?q=${encodeURIComponent(query.trim())}`);
      setData(payload);
      setParams({ q: query.trim() }, { replace: true });
    } catch (e) { toast(e.message, 'error'); } finally { setLoading(false); }
  };

  useEffect(() => { if (initial) run(initial); /* eslint-disable-next-line */ }, [initial]);

  const submit = (e) => { e.preventDefault(); run(q); };

  const counts = data ? {
    all: (data.users?.length || 0) + (data.videos?.length || 0) + (data.posts?.length || 0) + (data.channels?.length || 0),
    users: data.users?.length || 0,
    videos: data.videos?.length || 0,
    posts: data.posts?.length || 0,
    channels: data.channels?.length || 0,
  } : {};

  return (
    <div className="page">
      <form className="search-page-form" onSubmit={submit}>
        <Icon name="search" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Люди, видео, публикации, каналы, хештеги…" autoFocus />
        <button className="btn btn-primary btn-sm" type="submit">Найти</button>
      </form>

      {data && data.hashtags && data.hashtags.length ? (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {data.hashtags.map((tag) => <Link key={tag} to={`/tag/${tag}`} className="tag tag-link">#{tag}</Link>)}
        </div>
      ) : null}

      {loading ? <Spinner label="Ищем…" /> : null}

      {!data && !loading ? (
        <Empty icon="search" title="Поиск по VEXO" text="Найдите людей по никнейму, видео, новости и каналы. Подсказка: ищите по хештегу, например #vexo." />
      ) : null}

      {data && counts.all === 0 ? <Empty icon="search" title="Ничего не найдено" text="Попробуйте другой запрос или проверьте написание." /> : null}

      {data && counts.all > 0 ? (
        <>
          <div className="tabs tabs-scroll">
            {[['all', `Всё · ${counts.all}`], ['users', `Люди · ${counts.users}`], ['videos', `Видео · ${counts.videos}`], ['posts', `Публикации · ${counts.posts}`], ['channels', `Каналы · ${counts.channels}`]].map(([id, label]) => (
              <button key={id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>

          {(tab === 'all' || tab === 'users') && data.users && data.users.length ? (
            <section className="stack">
              {tab === 'all' ? <h2 className="section-title">Люди</h2> : null}
              {data.users.map((u) => (
                <Link key={u.id} to={`/u/${u.username}`} className="card row" style={{ gap: 12 }}>
                  <Avatar user={u} size={48} ring />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}><b>{u.username}</b><Badges badges={u.badges} size={13} /></div>
                    <div className="small dim ellipsis">{u.bio || 'Пользователь VEXO'}</div>
                  </div>
                  <span className="small dim">{fmtCount(u.points || 0)} очков</span>
                </Link>
              ))}
            </section>
          ) : null}

          {(tab === 'all' || tab === 'channels') && data.channels && data.channels.length ? (
            <section className="stack">
              {tab === 'all' ? <h2 className="section-title">Каналы</h2> : null}
              {data.channels.map((c) => (
                <Link key={c.id} to={`/channels/${c.id}`} className="card row" style={{ gap: 12 }}>
                  <Avatar user={{ username: c.name, avatar_url: c.avatar_url }} size={44} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <b>{c.name}</b>
                    <div className="small dim ellipsis">{c.description || 'Канал VEXO'}</div>
                  </div>
                </Link>
              ))}
            </section>
          ) : null}

          {(tab === 'all' || tab === 'videos') && data.videos && data.videos.length ? (
            <section>
              {tab === 'all' ? <h2 className="section-title">Видео</h2> : null}
              <div className="feed-grid">
                {data.videos.map((v) => <VideoCard key={v.id} video={v} />)}
              </div>
            </section>
          ) : null}

          {(tab === 'all' || tab === 'posts') && data.posts && data.posts.length ? (
            <section className="stack">
              {tab === 'all' ? <h2 className="section-title">Публикации</h2> : null}
              {data.posts.map((p) => <PostCard key={p.id} post={p} />)}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
