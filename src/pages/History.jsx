import React from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Spinner, timeAgo, useLoad } from '../components/ui';

const TYPE_LABEL = {
  video: 'Видео',
  stream: 'Трансляция',
  channel: 'Канал',
  post: 'Публикация',
  user: 'Профиль',
};

export default function History() {
  const { toast } = useApp();
  const { data, loading, error, reload } = useLoad(() => api('/me/history'), []);

  const clear = async () => {
    try {
      await api('/me/history', { method: 'DELETE', body: {} });
      toast('История просмотров очищена.', 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (loading) return <Spinner label="Загружаем историю…" />;
  if (error) return <Empty icon="clock" title="История недоступна" text={error.message} />;

  const items = data.items || [];
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>История просмотров</h1>
          <p className="dim small">Только вы видите эту историю. Её можно очистить в любой момент.</p>
        </div>
        {items.length ? <button className="btn btn-ghost btn-sm" onClick={clear}><Icon name="trash" size={16} /> Очистить</button> : null}
      </div>

      {items.length === 0 ? (
        <Empty icon="clock" title="История пуста" text="Открывайте видео, каналы и трансляции — они появятся здесь." action={<Link className="btn btn-primary btn-sm" to="/">На главную</Link>} />
      ) : (
        <div className="card list-card">
          {items.map((item) => (
            <Link key={item.id} to={item.href} className="list-row">
              <span className="chip gray">{TYPE_LABEL[item.target_type] || item.target_type}</span>
              <span className="grow ellipsis">{item.title || `#${item.target_id}`}</span>
              <span className="dim small">{timeAgo(item.created_at)}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
