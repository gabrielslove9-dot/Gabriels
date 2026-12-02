import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { VideoCard } from '../components/Content';
import { Empty, Icon, Spinner } from '../components/ui';

const SORTS = [
  { id: 'new', label: 'Новые', icon: 'clock' },
  { id: 'popular', label: 'Популярные', icon: 'flame' },
  { id: 'liked', label: 'По лайкам', icon: 'heart' },
];

export default function Videos() {
  const [sort, setSort] = useState('new');
  const [items, setItems] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (offset = 0, replace = true) => {
    setLoading(true);
    setError('');
    try {
      const data = await api(`/videos?kind=long&sort=${sort}&limit=18&offset=${offset}`);
      const list = data.items || [];
      setItems((prev) => (replace ? list : [...(prev || []), ...list]));
      setHasMore(Boolean(data.hasMore));
    } catch (e) {
      setError(e.message);
      if (replace) setItems([]);
    } finally {
      setLoading(false);
    }
  }, [sort]);

  useEffect(() => { setItems(null); load(0, true); }, [load]);

  return (
    <div className="videos-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Видео</h1>
          <p className="page-sub">Длинные видео авторов и каналов. Короткие ролики живут в разделе SHORTS.</p>
        </div>
        <Link to="/studio" className="btn btn-primary btn-sm"><Icon name="plus" size={15} /> Загрузить видео</Link>
      </div>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        {SORTS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`btn btn-sm ${sort === item.id ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setSort(item.id)}
          >
            <Icon name={item.icon} size={14} /> {item.label}
          </button>
        ))}
      </div>

      {items === null ? <Spinner label="Загружаем видео…" /> : null}
      {error ? <p className="small danger">{error}</p> : null}
      {items && items.length === 0 && !loading ? (
        <Empty icon="video" title="Пока нет длинных видео" text="Загрузите первое видео в студии — оно появится здесь и в ленте подписчиков.">
          <Link to="/studio" className="btn btn-primary btn-sm">Загрузить видео</Link>
        </Empty>
      ) : null}

      <div className="video-grid">
        {items ? items.map((video) => <VideoCard key={video.id} video={video} />) : null}
      </div>

      {items && items.length > 0 && hasMore ? (
        <div className="row" style={{ justifyContent: 'center', marginTop: 18 }}>
          <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => load(items.length, false)}>
            {loading ? 'Загружаем…' : 'Показать ещё'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
