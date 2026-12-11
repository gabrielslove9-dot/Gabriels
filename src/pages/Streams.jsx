import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Avatar, Empty, Icon, Spinner, fmtCount, fmtDate, useLoad } from '../components/ui';

export default function Streams() {
  const { user, toast } = useApp();
  const { data, loading, error, reload } = useLoad(() => api('/streams'), []);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (item) => {
      if (category && item.category !== category) return false;
      if (!q) return true;
      return `${item.title} ${item.description} ${(item.user && item.user.username) || ''}`.toLowerCase().includes(q);
    };
    return {
      live: ((data && data.streams) || []).filter(match),
      upcoming: ((data && data.upcoming) || []).filter(match),
    };
  }, [data, query, category]);

  const remind = async (id) => {
    try {
      const result = await api(`/streams/applications/${id}/remind`, { method: 'POST' });
      toast(result.reminder ? 'Напоминание включено — придёт уведомление перед эфиром.' : 'Напоминание отключено.', 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (loading) return <Spinner label="Загружаем трансляции…" />;
  if (error) return <Empty icon="video" title="Трансляции недоступны" text={error.message} action={<button className="btn btn-ghost" onClick={reload}>Повторить</button>} />;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>VEXO STREAMS</h1>
          <p className="dim small">Прямые эфиры авторов VEXO. Один одобренный эфир — одно разрешение владельца.</p>
        </div>
        <div className="row gap-8">
          {user ? <Link className="btn btn-ghost btn-sm" to="/my-streams"><Icon name="broadcast" size={16} /> Мои трансляции</Link> : null}
          {user ? <Link className="btn btn-primary btn-sm" to="/streams/apply"><Icon name="plus" size={16} /> Заявка на эфир</Link> : null}
        </div>
      </div>

      {!data.enabled ? (
        <div className="card card-pad notice-card"><strong>Трансляции временно отключены администрацией.</strong></div>
      ) : null}

      <div className="card card-pad mt-16">
        <div className="filters">
          <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по названию, описанию, автору" aria-label="Поиск трансляций" />
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Категория">
            <option value="">Все категории</option>
            {(data.categories || []).map((cat) => <option key={cat.key} value={cat.key}>{cat.label}</option>)}
          </select>
        </div>
        <div className="small dim mt-8">
          Сейчас в эфире: <strong>{data.streams.length}</strong> · зрителей: <strong>{fmtCount(data.total_viewers)}</strong>
        </div>
      </div>

      <div className="section-title"><h2>Активные трансляции</h2><span className="chip red">LIVE</span></div>
      {visible.live.length === 0 ? (
        <Empty icon="broadcast" title="Сейчас никто не в эфире" text="Посмотрите расписание запланированных трансляций ниже." />
      ) : (
        <div className="grid-cards">
          {visible.live.map((stream) => (
            <Link key={stream.id} to={`/streams/${stream.id}`} className="card stream-card">
              <div className="stream-cover" style={stream.cover_url ? { backgroundImage: `url(${stream.cover_url})` } : undefined}>
                <span className="chip red live-chip">● LIVE</span>
                <span className="chip gray viewers-chip">{fmtCount(stream.viewers)} смотрят</span>
              </div>
              <div className="card-pad">
                <div className="stream-title">{stream.title}</div>
                <div className="row gap-8 mt-8">
                  <Avatar user={stream.author} size={26} />
                  <span className="small dim">@{stream.author ? stream.author.username : 'vexo'}</span>
                  <span className="chip blue">{stream.category_label}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      <div className="section-title"><h2>Расписание эфиров</h2></div>
      {visible.upcoming.length === 0 ? (
        <Empty icon="calendar" title="Запланированных эфиров нет" text="Как только владелец одобрит эфир с датой, он появится здесь." />
      ) : (
        <div className="card list-card">
          {visible.upcoming.map((item) => (
            <div key={item.id} className="list-row">
              <span className="chip gold">{fmtDate(item.scheduled_at)}</span>
              <span className="grow">
                <div className="small">{item.title}</div>
                <div className="dim small">@{item.user ? item.user.username : 'vexo'} · {item.category_label} · {item.planned_duration} мин</div>
              </span>
              {user ? (
                <button className="btn btn-ghost btn-sm" onClick={() => remind(item.id)}>
                  <Icon name="bell" size={15} /> Напомнить
                </button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
