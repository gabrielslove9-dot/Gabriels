import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Avatar, Badges, Empty, Icon, Spinner, fmtCount, timeAgo } from '../components/ui';

export default function Rewards() {
  const { user, toast } = useApp();
  const [data, setData] = useState(null);
  const [board, setBoard] = useState(null);
  const [period, setPeriod] = useState('all');

  const loadBoard = useCallback(async (p) => {
    try {
      const payload = await api(`/leaderboard?period=${p}`);
      setBoard(payload);
    } catch (e) { toast(e.message, 'error'); }
  }, [toast]);

  useEffect(() => {
    loadBoard(period);
    if (!user) return;
    api('/gamification/me').then(setData).catch(() => {});
  }, [user, period, loadBoard]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Очки и достижения</h1>
          <p className="page-sub">Активность на VEXO приносит очки, уровни и награды</p>
        </div>
      </div>

      {user && data ? (
        <div className="card rewards-hero">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div className="small dim">Ваш уровень</div>
              <div className="level-big">{data.level}</div>
            </div>
            <div className="grow" style={{ minWidth: 200 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="small">{fmtCount(data.points)} очков</span>
                <span className="small dim">до {data.level + 1} уровня: {fmtCount(Math.max(0, data.next_level_at - data.points))}</span>
              </div>
              <div className="progress"><span style={{ width: `${data.progress}%` }} /></div>
            </div>
          </div>
          <div className="grid-cards" style={{ marginTop: 14 }}>
            {data.achievements.length ? data.achievements.map((a) => (
              <div key={a.slug} className="card achievement">
                <span className="achievement-icon"><Icon name={a.icon || 'trophy'} size={18} /></span>
                <div className="grow">
                  <b>{a.name}</b>
                  <div className="small dim">{a.description}</div>
                  <div className="small dim">{timeAgo(a.unlocked_at)}</div>
                </div>
              </div>
            )) : <p className="small dim">Пока нет достижений — публикуйте, комментируйте и подписывайтесь.</p>}
          </div>
        </div>
      ) : null}

      {user && data && data.all_achievements ? (
        <section className="card">
          <h2 className="section-title">Все достижения</h2>
          <div className="grid-cards">
            {data.all_achievements.map((a) => {
              const unlocked = data.achievements.some((x) => x.slug === a.slug);
              return (
                <div key={a.slug} className={`card achievement ${unlocked ? '' : 'locked'}`}>
                  <span className="achievement-icon"><Icon name={a.icon || 'trophy'} size={18} /></span>
                  <div className="grow">
                    <b>{a.name}</b>
                    <div className="small dim">{a.description}</div>
                    <div className="small dim">{unlocked ? 'Получено' : `Порог: ${a.threshold}`}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <h2 className="section-title" style={{ margin: 0 }}>Таблица лидеров</h2>
          <div className="tabs" style={{ margin: 0 }}>
            <button className={`tab ${period === 'all' ? 'active' : ''}`} onClick={() => setPeriod('all')}>За всё время</button>
            <button className={`tab ${period === 'week' ? 'active' : ''}`} onClick={() => setPeriod('week')}>За неделю</button>
          </div>
        </div>
        {!board ? <Spinner label="Загружаем рейтинг…" /> : null}
        {board ? (
          <div className="stack" style={{ marginTop: 12 }}>
            {board.items.map((row) => (
              <Link key={row.id} to={`/u/${row.username}`} className={`card leader-row ${row.rank <= 3 ? `top-${row.rank}` : ''}`}>
                <span className="rank">{row.rank}</span>
                <Avatar user={row} size={40} />
                <div className="grow">
                  <div className="row" style={{ gap: 6 }}><b>{row.username}</b><Badges badges={row.badges} size={12} /></div>
                  <div className="small dim">Уровень {row.level}</div>
                </div>
                <b className="score">{fmtCount(row.score)}</b>
              </Link>
            ))}
            {!board.items.length ? <Empty icon="trophy" title="Рейтинг пуст" text="Станьте первым в таблице лидеров." /> : null}
          </div>
        ) : null}
      </section>

      {user && data && data.history && data.history.length ? (
        <section className="card">
          <h2 className="section-title">История начислений</h2>
          <div className="stack">
            {data.history.map((h, i) => (
              <div key={`${h.created_at}-${i}`} className="row small" style={{ justifyContent: 'space-between' }}>
                <span className="dim">{timeAgo(h.created_at)} · {h.reason}</span>
                <b className={h.amount >= 0 ? 'pos' : 'neg'}>{h.amount > 0 ? '+' : ''}{h.amount}</b>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
