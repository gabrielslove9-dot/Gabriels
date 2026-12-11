import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Spinner, fmtCount, fmtDate, fmtDuration, useLoad } from '../components/ui';

const STATUS_CLS = {
  draft: 'gray',
  submitted: 'blue',
  in_review: 'gold',
  needs_changes: 'red',
  approved: 'green',
  rejected: 'red',
  pending: 'blue',
  used: 'gray',
  revoked: 'red',
  expired: 'gray',
};

export default function MyStreams() {
  const { user, toast } = useApp();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useLoad(() => api('/streams/mine'), []);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState('active');

  const act = async (path, body, message) => {
    setBusy(path);
    try {
      const result = await api(path, { method: 'POST', body: body || {} });
      if (message) toast(message, 'success');
      reload();
      return result;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    } finally {
      setBusy('');
    }
  };

  const startStream = async (permissionId) => {
    const result = await act('/streams/start', { permission_id: permissionId });
    if (result && result.stream) {
      toast('Эфир запущен. Разрешение использовано.', 'success');
      navigate(`/streams/${result.stream.id}/studio`);
    }
  };

  if (!user) return <Empty icon="lock" title="Нужен вход" text="Войдите, чтобы управлять трансляциями." />;
  if (loading) return <Spinner label="Загружаем ваши трансляции…" />;
  if (error) return <Empty icon="broadcast" title="Раздел недоступен" text={error.message} action={<button className="btn btn-ghost" onClick={reload}>Повторить</button>} />;

  const applications = data.applications || [];
  const permissions = data.permissions || [];
  const streams = data.streams || [];
  const active = data.active_stream;
  const readyPermissions = permissions.filter((perm) => perm.status === 'pending');

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Мои трансляции</h1>
          <p className="dim small">Заявки, одноразовые разрешения и аналитика эфиров.</p>
        </div>
        <Link className="btn btn-primary btn-sm" to="/streams/apply"><Icon name="plus" size={16} /> Новая заявка</Link>
      </div>

      {active ? (
        <div className="card card-pad active-stream-card">
          <div className="row gap-12 wrap">
            <span className="chip red">● В ЭФИРЕ</span>
            <strong className="grow">{active.title}</strong>
            <span className="chip gray">{fmtCount(active.viewers)} зрителей</span>
            <Link className="btn btn-primary btn-sm" to={`/streams/${active.id}/studio`}>Вернуться в студию</Link>
            <button className="btn btn-danger btn-sm" onClick={() => act(`/streams/${active.id}/end`, { reason: 'Автор завершил эфир' }, 'Эфир завершён.')} disabled={Boolean(busy)}>
              Завершить
            </button>
          </div>
        </div>
      ) : null}

      {readyPermissions.length ? (
        <div className="card card-pad mt-16">
          <div className="section-title" style={{ marginTop: 0 }}><h2>Одобренные эфиры</h2></div>
          {readyPermissions.map((perm) => (
            <div key={perm.id} className="list-row">
              <span className="chip green">Ожидает использования</span>
              <span className="grow">
                <div className="small">{perm.title || perm.application_title || 'Одобренный эфир'}</div>
                <div className="dim small">Разрешение {perm.id} · действует до {perm.expires_at ? fmtDate(perm.expires_at) : 'без ограничения'}</div>
              </span>
              <button className="btn btn-primary btn-sm" onClick={() => startStream(perm.id)} disabled={Boolean(busy)}>
                {busy === '/streams/start' ? 'Запускаем…' : 'Начать эфир'}
              </button>
            </div>
          ))}
          <div className="small dim mt-8">Одно разрешение = один запуск. Повторно использовать нельзя.</div>
        </div>
      ) : null}

      <div className="tabs mt-16">
        {[
          { key: 'active', label: `Заявки (${applications.length})` },
          { key: 'permissions', label: `Разрешения (${permissions.length})` },
          { key: 'history', label: `Эфиры (${streams.length})` },
        ].map((item) => (
          <button key={item.key} className={`tab ${tab === item.key ? 'active' : ''}`} onClick={() => setTab(item.key)}>{item.label}</button>
        ))}
      </div>

      {tab === 'active' ? (
        applications.length === 0 ? (
          <Empty icon="file" title="Заявок пока нет" text="Отправьте первую заявку — владелец рассмотрит её." action={<Link className="btn btn-primary btn-sm" to="/streams/apply">Подать заявку</Link>} />
        ) : (
          <div className="card list-card">
            {applications.map((app) => (
              <div key={app.id} className="list-row">
                <span className={`chip ${STATUS_CLS[app.status] || 'gray'}`}>{app.status_label}</span>
                <span className="grow">
                  <div className="small">{app.title}</div>
                  <div className="dim small">
                    #{app.id} · {app.category_label} · {app.is_scheduled ? fmtDate(app.scheduled_at) : 'без даты'} · {app.planned_duration} мин
                  </div>
                  {app.admin_comment ? <div className="small" style={{ color: '#fca5a5' }}>{app.admin_comment}</div> : null}
                </span>
                {['draft', 'needs_changes'].includes(app.status) ? (
                  <button className="btn btn-ghost btn-sm" onClick={() => act(`/streams/applications/${app.id}/submit`, { agreement: true }, 'Заявка отправлена владельцу.')} disabled={Boolean(busy)}>
                    Отправить
                  </button>
                ) : null}
                {['submitted', 'in_review', 'approved'].includes(app.status) ? (
                  <button className="btn btn-ghost btn-sm" onClick={() => act(`/streams/applications/${app.id}/withdraw`, {}, 'Заявка отозвана.')} disabled={Boolean(busy)}>
                    Отозвать
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )
      ) : null}

      {tab === 'permissions' ? (
        permissions.length === 0 ? (
          <Empty icon="key" title="Разрешений нет" text="Разрешение появляется после одобрения заявки владельцем." />
        ) : (
          <div className="card list-card">
            {permissions.map((perm) => (
              <div key={perm.id} className="list-row">
                <span className={`chip ${STATUS_CLS[perm.status] || 'gray'}`}>{perm.label}</span>
                <span className="grow">
                  <div className="small">{perm.title || 'Эфир'}</div>
                  <div className="dim small">
                    {perm.id} · одобрено {perm.approved_at ? fmtDate(perm.approved_at) : '—'}
                    {perm.used_at ? ` · использовано ${fmtDate(perm.used_at)}` : ''}
                  </div>
                </span>
                {perm.stream_id ? <Link className="btn btn-ghost btn-sm" to={`/streams/${perm.stream_id}`}>Эфир</Link> : null}
              </div>
            ))}
          </div>
        )
      ) : null}

      {tab === 'history' ? (
        streams.length === 0 ? (
          <Empty icon="broadcast" title="Эфиров ещё не было" text="После первого запуска здесь появится аналитика." />
        ) : (
          <div className="grid-cards">
            {streams.map((stream) => (
              <div key={stream.id} className="card card-pad">
                <div className="row gap-8 wrap">
                  <strong className="grow">{stream.title}</strong>
                  <span className={`chip ${stream.status === 'ended' ? 'gray' : 'red'}`}>{stream.status === 'ended' ? 'Завершён' : 'В эфире'}</span>
                </div>
                <div className="small dim mt-8">{fmtDate(stream.started_at)} · {fmtDuration(Math.round((stream.duration_ms || 0) / 1000))}</div>
                <div className="stat-row mt-16">
                  <div className="stat"><div className="stat-value">{fmtCount(stream.analytics.peak_viewers)}</div><div className="stat-label">Пик зрителей</div></div>
                  <div className="stat"><div className="stat-value">{fmtCount(stream.analytics.total_views)}</div><div className="stat-label">Просмотры</div></div>
                  <div className="stat"><div className="stat-value">{fmtCount(stream.analytics.chat_messages)}</div><div className="stat-label">Сообщений</div></div>
                </div>
                <div className="row gap-8 mt-16">
                  <Link className="btn btn-ghost btn-sm" to={`/streams/${stream.id}`}>Открыть</Link>
                  {stream.end_reason ? <span className="dim small">{stream.end_reason}</span> : null}
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}
