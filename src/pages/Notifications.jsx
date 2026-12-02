import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Avatar, Badges, Empty, Icon, Spinner, timeAgo } from '../components/ui';

const ICONS = {
  follow: 'user', like: 'heart', reaction: 'heart', comment: 'comment', video: 'video',
  post: 'news', message: 'chat', ad: 'megaphone', system: 'shield', report: 'alert',
  role: 'trophy', badge: 'check', channel: 'channel', chat_invite: 'chat',
};

export default function Notifications() {
  const { user, toast, setNotifUnread } = useApp();
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    try {
      const payload = await api('/notifications');
      setData(payload);
      if (typeof setNotifUnread === 'function') setNotifUnread(payload.unread || 0);
    } catch (e) { toast(e.message, 'error'); }
  }, [setNotifUnread, toast]);

  useEffect(() => { if (user) load(); }, [user, load]);

  if (!user) return <Empty icon="bell" title="Требуется вход" text="Войдите, чтобы видеть уведомления." />;
  if (!data) return <Spinner label="Загружаем уведомления…" />;

  const markAll = async () => {
    try {
      await api('/notifications/read', { method: 'POST', body: { all: true } });
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const markOne = async (id) => {
    try {
      await api('/notifications/read', { method: 'POST', body: { ids: [id] } });
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const targetLink = (n) => {
    if (n.target_type === 'video') return `/watch/${n.target_id}`;
    if (n.target_type === 'post') return `/post/${n.target_id}`;
    if (n.target_type === 'chat') return '/chats';
    if (n.target_type === 'channel') return `/channels/${n.target_id}`;
    if (n.actor) return `/u/${n.actor.username}`;
    return '/';
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Уведомления</h1>
          <p className="page-sub">{data.unread ? `${data.unread} новых` : 'Все прочитано'}</p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={markAll} disabled={!data.unread}>Прочитать все</button>
      </div>

      {!data.items.length ? <Empty icon="bell" title="Пока тихо" text="Здесь появятся подписки, лайки, комментарии и сообщения." /> : null}

      <div className="stack">
        {data.items.map((n) => (
          <div key={n.id} className={`card notif-row ${n.is_read ? '' : 'unread'}`}>
            {n.actor ? <Avatar user={n.actor} size={40} /> : <span className="notif-icon"><Icon name={ICONS[n.type] || 'bell'} size={18} /></span>}
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {n.actor ? <Link to={`/u/${n.actor.username}`}><b>{n.actor.username}</b></Link> : null}
                <Badges badges={n.actor ? n.actor.badges : null} size={12} />
                <span className="small">{n.text}</span>
              </div>
              <div className="small dim">{timeAgo(n.created_at)}</div>
            </div>
            <Link to={targetLink(n)} className="btn btn-ghost btn-sm" onClick={() => { if (!n.is_read) markOne(n.id); }}>Открыть</Link>
            {!n.is_read ? <span className="dot" /> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
