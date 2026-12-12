import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { AdCard, PostCard, VideoCard } from '../components/Content';
import { Empty, Icon, Spinner } from '../components/ui';
import AnnouncementBanner from '../components/AnnouncementBanner';

const TABS = [
  { id: 'home', label: 'Главная', icon: 'home' },
  { id: 'recommend', label: 'Рекомендации', icon: 'compass' },
  { id: 'popular', label: 'Популярное', icon: 'flame' },
  { id: 'following', label: 'Подписки', icon: 'users' },
  { id: 'news', label: 'Новости', icon: 'news' },
];

export default function Feed() {
  const { user } = useApp();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'home';
  const [items, setItems] = useState(null);
  const [official, setOfficial] = useState([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [requiresAuth, setRequiresAuth] = useState(false);

  const load = useCallback(async (nextOffset = 0, replace = true) => {
    setLoading(true);
    try {
      const data = await api(`/feed?tab=${encodeURIComponent(tab)}&limit=12&offset=${nextOffset}`);
      setItems((prev) => (replace || !prev ? data.items || [] : [...prev, ...(data.items || [])]));
      setOfficial(data.official || []);
      setHasMore(Boolean(data.hasMore));
      setRequiresAuth(Boolean(data.requiresAuth));
      setOffset(nextOffset);
    } catch (error) {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => { setItems(null); load(0, true); }, [load]);

  const setTab = (id) => {
    const next = new URLSearchParams(params);
    if (id === 'home') next.delete('tab'); else next.set('tab', id);
    setParams(next, { replace: true });
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Лента VEXO</h1>
          <p className="page-sub">Публикации, видео и новости в реальном времени</p>
        </div>
        {user ? <Link to="/studio" className="btn btn-primary btn-sm"><Icon name="plus" size={15} /> Создать</Link> : <Link to="/auth" className="btn btn-primary btn-sm">Войти</Link>}
      </div>

      <AnnouncementBanner />

      <div className="tabs tabs-scroll">
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} size={15} /> {t.label}
          </button>
        ))}
      </div>

      {official.length ? (
        <section className="official-strip">
          <div className="official-label"><Icon name="crown" size={14} /> Официально VEXO SOCIAL</div>
          <div className="official-list">
            {official.map((ad) => <AdCard key={ad.id} ad={ad} />)}
          </div>
        </section>
      ) : null}

      {requiresAuth ? (
        <Empty icon="lock" title="Подписки доступны после входа" text="Войдите, чтобы видеть публикации авторов, на которых вы подписаны.">
          <Link to="/auth" className="btn btn-primary btn-sm">Войти</Link>
        </Empty>
      ) : null}

      {items === null ? <Spinner label="Загружаем ленту…" /> : null}

      {items && items.length === 0 && !requiresAuth ? (
        <Empty icon="sparkle" title="Здесь пока пусто" text={tab === 'following' ? 'Подпишитесь на авторов и каналы, чтобы наполнить ленту.' : 'Опубликуйте первый материал — он появится здесь.'}>
          {user ? <Link to="/studio" className="btn btn-primary btn-sm">Создать публикацию</Link> : null}
        </Empty>
      ) : null}

      <div className="feed-grid">
        {items ? items.map((item) => (
          item.kind === 'video'
            ? <VideoCard key={`v-${item.id}`} video={item} />
            : <PostCard key={`p-${item.id}`} post={item} />
        )) : null}
      </div>

      {items && items.length > 0 ? (
        <div className="row" style={{ justifyContent: 'center', marginTop: 20 }}>
          {hasMore ? (
            <button className="btn btn-ghost" onClick={() => load(offset + 12, false)} disabled={loading}>
              {loading ? 'Загружаем…' : 'Показать ещё'}
            </button>
          ) : <span className="small dim">Вы посмотрели всё в этой вкладке</span>}
        </div>
      ) : null}
    </div>
  );
}
