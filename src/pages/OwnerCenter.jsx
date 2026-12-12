import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Modal, Spinner, fmtCount, fmtDate, fmtDuration, timeAgo, useLoad } from '../components/ui';

const TABS = [
  { key: 'overview', label: 'Главная' },
  { key: 'applications', label: 'Заявки' },
  { key: 'permissions', label: 'Разрешения' },
  { key: 'active', label: 'Активные эфиры' },
  { key: 'control', label: 'Контроль стримов' },
  { key: 'completed', label: 'Завершённые' },
  { key: 'reports', label: 'Жалобы' },
  { key: 'moderation', label: 'Модерация' },
  { key: 'rules', label: 'Правила' },
  { key: 'journal', label: 'Журнал' },
  { key: 'pm', label: 'Личные сообщения' },
  { key: 'announcements', label: 'Объявления' },
];

const APP_STATUS = {
  draft: 'Черновик',
  submitted: 'Отправлена',
  in_review: 'На рассмотрении',
  needs_changes: 'Требуются исправления',
  approved: 'Одобрена',
  rejected: 'Отклонена',
  used: 'Использована',
  withdrawn: 'Отозвана',
};

function Card({ title, children, action }) {
  return (
    <div className="card card-pad">
      <div className="row gap-8" style={{ marginBottom: 12 }}>
        <h2 className="grow" style={{ fontSize: 16, margin: 0 }}>{title}</h2>
        {action}
      </div>
      {children}
    </div>
  );
}

/* ------------------------------- ПРАВИЛА --------------------------------- */

function RulesAdmin({ toast }) {
  const { data, loading, reload } = useLoad(() => api('/owner/rules'), []);
  const [form, setForm] = useState({ section: 'general', title: '', body: '', status: 'published' });
  const [busy, setBusy] = useState(false);

  const call = async (path, options, message) => {
    setBusy(true);
    try {
      await api(path, options);
      if (message) toast(message, 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Spinner />;
  if (!data) return <Empty icon="file" title="Правила недоступны" />;

  return (
    <div className="stack">
      <Card title="Настройки раздела">
        <div className="row gap-8 wrap">
          <button
            className={`btn btn-sm ${data.closed ? 'btn-danger' : 'btn-ghost'}`}
            onClick={() => call('/owner/rules/settings', { method: 'POST', body: { closed: !data.closed } }, data.closed ? 'Раздел открыт.' : 'Раздел закрыт.')}
            disabled={busy}
          >
            {data.closed ? 'Открыть раздел' : 'Закрыть раздел'}
          </button>
          <input
            className="input grow"
            defaultValue={data.notice || ''}
            placeholder="Уведомление об изменениях для пользователей"
            onBlur={(e) => call('/owner/rules/settings', { method: 'POST', body: { notice: e.target.value } }, 'Уведомление сохранено.')}
          />
        </div>
        <div className="small dim mt-8">Всего пунктов: {data.total}. Черновики видны только в панели.</div>
      </Card>

      <Card title="Добавить пункт">
        <div className="grid-2">
          <div className="field">
            <label htmlFor="r-section">Раздел</label>
            <select id="r-section" className="select" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })}>
              {(data.sections || []).map((section) => <option key={section.key} value={section.key}>{section.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="r-status">Статус</label>
            <select id="r-status" className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="published">Опубликовано</option>
              <option value="draft">Черновик</option>
              <option value="hidden">Скрыто</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="r-title">Заголовок</label>
          <input id="r-title" className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="r-body">Текст</label>
          <textarea id="r-body" className="textarea" rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        </div>
        <button
          className="btn btn-primary btn-sm"
          disabled={busy || form.title.trim().length < 3}
          onClick={async () => {
            await call('/owner/rules/items', { method: 'POST', body: form }, 'Пункт создан.');
            setForm({ section: form.section, title: '', body: '', status: 'published' });
          }}
        >
          <Icon name="plus" size={15} /> Создать пункт
        </button>
      </Card>

      {(data.items || []).map((item) => (
        <div key={item.id} className="card card-pad">
          <div className="row gap-8 wrap">
            <span className={`chip ${item.status === 'published' ? 'green' : item.status === 'draft' ? 'gold' : 'gray'}`}>
              {item.status === 'published' ? 'Опубликовано' : item.status === 'draft' ? 'Черновик' : 'Скрыто'}
            </span>
            <span className="dim small">#{item.id} · {item.section} · v{item.version} · {fmtDate(item.updated_at)}</span>
          </div>
          <input
            className="input mt-8"
            defaultValue={item.title}
            onBlur={(e) => e.target.value !== item.title && call(`/owner/rules/items/${item.id}`, { method: 'PATCH', body: { title: e.target.value } }, 'Заголовок обновлён.')}
          />
          <textarea
            className="textarea mt-8"
            rows={3}
            defaultValue={item.body}
            onBlur={(e) => e.target.value !== item.body && call(`/owner/rules/items/${item.id}`, { method: 'PATCH', body: { body: e.target.value } }, 'Текст обновлён.')}
          />
          <div className="row gap-8 wrap mt-8">
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => call(`/owner/rules/items/${item.id}`, { method: 'PATCH', body: { status: item.status === 'published' ? 'hidden' : 'published' } }, 'Статус обновлён.')}>
              {item.status === 'published' ? 'Скрыть' : 'Опубликовать'}
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => call(`/owner/rules/items/${item.id}/notify`, { method: 'POST', body: {} }, 'Уведомления отправлены.')}>
              Отправить пользователям
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => call(`/owner/rules/items/${item.id}`, { method: 'DELETE', body: {} }, 'Пункт удалён.')}>
              Удалить
            </button>
            <span className="grow" />
            <input
              className="input"
              style={{ maxWidth: 90 }}
              type="number"
              defaultValue={item.position}
              aria-label="Порядок"
              onBlur={(e) => Number(e.target.value) !== item.position && call(`/owner/rules/items/${item.id}`, { method: 'PATCH', body: { position: Number(e.target.value) } }, 'Порядок обновлён.')}
            />
            <Link className="btn btn-ghost btn-sm" to="/rules">Открыть раздел</Link>
          </div>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------- СТРИМЫ --------------------------------- */

function StreamsAdmin({ toast }) {
  const [sub, setSub] = useState('applications');
  const [status, setStatus] = useState('');
  const [decision, setDecision] = useState(null);
  const [comment, setComment] = useState('');
  const [hours, setHours] = useState(48);
  const [busy, setBusy] = useState(false);

  const { data, loading, reload } = useLoad(() => {
    if (sub === 'applications') return api(`/owner/streams/applications${status ? `?status=${status}` : ''}`);
    if (sub === 'permissions') return api('/owner/streams/permissions');
    if (sub === 'active') return api('/owner/streams/active');
    if (sub === 'completed') return api('/owner/streams/completed');
    return api('/owner/streams/overview');
  }, [sub, status]);

  const call = async (path, body, message) => {
    setBusy(true);
    try {
      await api(path, { method: 'POST', body: body || {} });
      if (message) toast(message, 'success');
      reload();
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const decide = async (action) => {
    if (!decision) return;
    const ok = await call(`/owner/streams/applications/${decision.id}/decision`, {
      action,
      comment,
      expires_in_hours: hours,
    }, action === 'approve' ? 'Заявка одобрена, создано одноразовое разрешение.' : 'Решение сохранено.');
    if (ok) { setDecision(null); setComment(''); }
  };

  return (
    <div className="stack">
      <div className="row gap-8 wrap">
        {[
          { key: 'applications', label: 'Заявки' },
          { key: 'permissions', label: 'Разрешения' },
          { key: 'active', label: 'Активные' },
          { key: 'completed', label: 'Завершённые' },
          { key: 'settings', label: 'Настройки' },
        ].map((item) => (
          <button key={item.key} className={`chip ${sub === item.key ? 'active' : 'gray'}`} onClick={() => setSub(item.key)}>{item.label}</button>
        ))}
      </div>

      {loading ? <Spinner /> : null}

      {!loading && sub === 'applications' ? (
        <Card title="Заявки на трансляцию" action={(
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Фильтр статуса">
            <option value="">Все статусы</option>
            {Object.entries(APP_STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        )}>
          {(data.items || []).length === 0 ? <div className="dim small">Заявок нет.</div> : data.items.map((app) => (
            <div key={app.id} className="list-row">
              <span className="chip gray">{app.status_label || APP_STATUS[app.status] || app.status}</span>
              <span className="grow">
                <div className="small"><strong>{app.title}</strong> · @{app.author ? app.author.username : '—'}</div>
                <div className="dim small">#{app.id} · {app.category_label} · {app.is_scheduled ? fmtDate(app.scheduled_at) : 'без даты'} · {app.planned_duration} мин</div>
              </span>
              <Link className="btn btn-ghost btn-sm" to={`/streams/${app.stream_id || ''}`} style={{ display: app.stream_id ? '' : 'none' }}>Эфир</Link>
              <button className="btn btn-primary btn-sm" onClick={() => { setDecision(app); setComment(''); }} disabled={busy}>Рассмотреть</button>
            </div>
          ))}
        </Card>
      ) : null}

      {!loading && sub === 'permissions' ? (
        <Card title="Одноразовые разрешения">
          {(data.items || []).length === 0 ? <div className="dim small">Разрешений нет.</div> : data.items.map((perm) => (
            <div key={perm.id} className="list-row">
              <span className={`chip ${perm.status === 'pending' ? 'green' : perm.status === 'used' ? 'gray' : 'red'}`}>{perm.label}</span>
              <span className="grow">
                <div className="small">{perm.id} · @{perm.username || '—'}</div>
                <div className="dim small">{perm.title || 'Эфир'} · до {perm.expires_at ? fmtDate(perm.expires_at) : '—'}{perm.used_at ? ` · использовано ${fmtDate(perm.used_at)}` : ''}</div>
              </span>
              {perm.status === 'pending' ? (
                <button className="btn btn-danger btn-sm" onClick={() => call(`/owner/streams/permissions/${perm.id}/revoke`, {}, 'Разрешение отозвано.')} disabled={busy}>Отозвать</button>
              ) : null}
            </div>
          ))}
        </Card>
      ) : null}

      {!loading && sub === 'active' ? (
        <Card title="Активные трансляции">
          {(data.items || []).length === 0 ? <div className="dim small">Сейчас никто не в эфире.</div> : data.items.map((stream) => (
            <div key={stream.id} className="list-row">
              <span className="chip red">● LIVE</span>
              <span className="grow">
                <div className="small"><strong>{stream.title}</strong> · @{stream.author ? stream.author.username : '—'}</div>
                <div className="dim small">{stream.category_label} · {fmtCount(stream.viewers_now)} зрителей · начат {timeAgo(stream.started_at)}</div>
              </span>
              <Link className="btn btn-ghost btn-sm" to={`/streams/${stream.id}`}>Открыть</Link>
              {stream.status === 'live' ? (
                <button className="btn btn-ghost btn-sm" onClick={() => call(`/owner/streams/${stream.id}/action`, { action: 'pause', reason: 'Пауза администрации' }, 'Эфир приостановлен.')} disabled={busy}>Пауза</button>
              ) : (
                <button className="btn btn-ghost btn-sm" onClick={() => call(`/owner/streams/${stream.id}/action`, { action: 'resume' }, 'Эфир возобновлён.')} disabled={busy}>Продолжить</button>
              )}
              <button className="btn btn-danger btn-sm" onClick={() => call(`/owner/streams/${stream.id}/action`, { action: 'end', reason: 'Нарушение правил' }, 'Эфир завершён.')} disabled={busy}>Завершить</button>
            </div>
          ))}
        </Card>
      ) : null}

      {!loading && sub === 'completed' ? (
        <Card title="Завершённые трансляции">
          {(data.items || []).length === 0 ? <div className="dim small">Пока нет.</div> : data.items.map((stream) => (
            <div key={stream.id} className="list-row">
              <span className="chip gray">Завершён</span>
              <span className="grow">
                <div className="small">{stream.title} · @{stream.author ? stream.author.username : '—'}</div>
                <div className="dim small">{fmtDate(stream.started_at)} · {fmtDuration(Math.round((stream.duration_ms || 0) / 1000))} · {fmtCount(stream.analytics ? stream.analytics.total_views : 0)} просмотров</div>
              </span>
              <span className="dim small">{stream.end_reason || '—'}</span>
            </div>
          ))}
        </Card>
      ) : null}

      {!loading && sub === 'settings' && data && data.settings ? (
        <Card title="Настройки стриминга">
          <div className="row gap-8 wrap">
            <button
              className={`btn btn-sm ${data.settings.enabled ? 'btn-ghost' : 'btn-danger'}`}
              onClick={() => call('/owner/streams/settings', { enabled: !data.settings.enabled }, data.settings.enabled ? 'Стримы отключены.' : 'Стримы включены.')}
              disabled={busy}
            >
              {data.settings.enabled ? 'Система включена' : 'Система отключена'}
            </button>
            <button
              className={`btn btn-sm ${data.settings.chat_default ? 'btn-ghost' : 'btn-danger'}`}
              onClick={() => call('/owner/streams/settings', { chat_default: !data.settings.chat_default }, 'Настройки чата обновлены.')}
              disabled={busy}
            >
              Чат по умолчанию: {data.settings.chat_default ? 'вкл' : 'выкл'}
            </button>
            <button
              className={`btn btn-sm ${data.settings.require_agreement ? 'btn-ghost' : 'btn-danger'}`}
              onClick={() => call('/owner/streams/settings', { require_agreement: !data.settings.require_agreement }, 'Настройки обновлены.')}
              disabled={busy}
            >
              Согласие с правилами: {data.settings.require_agreement ? 'обязательно' : 'не требуется'}
            </button>
          </div>
          <div className="small dim mt-8">Категории: {(data.settings.categories || []).map((c) => c.label).join(', ')}</div>
        </Card>
      ) : null}

      {!loading && sub === 'settings' && data && data.counts ? (
        <div className="grid-cards">
          {Object.entries(data.counts).map(([key, value]) => (
            <div key={key} className="card card-pad stat">
              <div className="stat-value">{fmtCount(value)}</div>
              <div className="stat-label">{key}</div>
            </div>
          ))}
        </div>
      ) : null}

      <Modal
        open={Boolean(decision)}
        title={decision ? `Заявка #${decision.id}: ${decision.title}` : ''}
        onClose={() => setDecision(null)}
        footer={(
          <div className="row gap-8 wrap">
            <button className="btn btn-ghost" onClick={() => setDecision(null)}>Отмена</button>
            <button className="btn btn-ghost" onClick={() => decide('needs_changes')} disabled={busy}>Нужны исправления</button>
            <button className="btn btn-danger" onClick={() => decide('reject')} disabled={busy}>Отклонить</button>
            <button className="btn btn-primary" onClick={() => decide('approve')} disabled={busy}>Одобрить один эфир</button>
          </div>
        )}
      >
        {decision ? (
          <div className="stack">
            <div className="small dim">
              @{decision.author ? decision.author.username : '—'} · {decision.category_label} · {decision.is_scheduled ? fmtDate(decision.scheduled_at) : 'без даты'} · {decision.planned_duration} мин
            </div>
            <p className="small">{decision.description}</p>
            <div className="small dim">Сценарий: {decision.scenario || '—'}</div>
            <div className="small dim">Цель: {decision.goal || '—'}</div>
            <div className="small dim">Теги: {(decision.tags || []).join(', ') || '—'}</div>
            <div className="small dim">Настройки: чат {decision.settings && decision.settings.chat ? 'да' : 'нет'}, запись {decision.settings && decision.settings.record ? 'да' : 'нет'}, доступ {decision.access || 'public'}</div>
            <div className="field">
              <label htmlFor="dec-comment">Комментарий пользователю</label>
              <textarea id="dec-comment" className="textarea" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="dec-hours">Срок действия разрешения, часов</label>
              <input id="dec-hours" className="input" type="number" min="1" max="720" value={hours} onChange={(e) => setHours(Number(e.target.value))} />
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

/* -------------------------------- ЖАЛОБЫ -------------------------------- */

function ReportsAdmin({ toast }) {
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useLoad(() => api(`/owner/reports${filter ? `?status=${filter}` : ''}`), [filter]);

  const act = async (id, action) => {
    setBusy(true);
    try {
      await api(`/owner/reports/${id}/action`, { method: 'POST', body: { action, resolution: 'Решение администрации' } });
      toast('Жалоба обработана.', 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Spinner />;
  return (
    <Card title="Центр жалоб" action={(
      <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Фильтр жалоб">
        <option value="">Все</option>
        <option value="open">Открытые</option>
        <option value="in_review">На рассмотрении</option>
        <option value="resolved">Решённые</option>
        <option value="rejected">Отклонённые</option>
      </select>
    )}>
      {(data.items || []).length === 0 ? <div className="dim small">Жалоб нет.</div> : data.items.map((report) => (
        <div key={report.id} className="list-row">
          <span className={`chip ${report.status === 'open' ? 'red' : report.status === 'resolved' ? 'green' : 'gray'}`}>{report.status}</span>
          <span className="grow">
            <div className="small">#{report.id} · {report.target_type} #{report.target_id} · от @{report.reporter || '—'}</div>
            <div className="dim small">{report.reason} · {timeAgo(report.created_at)}</div>
          </span>
          <button className="btn btn-ghost btn-sm" onClick={() => act(report.id, 'accept')} disabled={busy}>Принять</button>
          <button className="btn btn-ghost btn-sm" onClick={() => act(report.id, 'request_info')} disabled={busy}>Уточнить</button>
          <button className="btn btn-ghost btn-sm" onClick={() => act(report.id, 'reject')} disabled={busy}>Отклонить</button>
        </div>
      ))}
    </Card>
  );
}

/* ------------------------------ МОДЕРАЦИЯ ------------------------------- */

function ModerationAdmin({ toast }) {
  const [type, setType] = useState('users');
  const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useLoad(() => api(`/owner/moderation/${type}`), [type]);

  const act = async (id, action, reason) => {
    setBusy(true);
    try {
      await api(`/owner/moderation/${type}/${id}/action`, { method: 'POST', body: { action, reason: reason || 'Решение модерации', days: action === 'limit' ? 7 : 0 } });
      toast('Действие применено.', 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const items = (data && data.items) || [];

  return (
    <div className="stack">
      <div className="row gap-8 wrap">
        {[
          { key: 'users', label: 'Пользователи' },
          { key: 'channels', label: 'Каналы' },
          { key: 'videos', label: 'Видео' },
          { key: 'comments', label: 'Комментарии' },
        ].map((item) => (
          <button key={item.key} className={`chip ${type === item.key ? 'active' : 'gray'}`} onClick={() => setType(item.key)}>{item.label}</button>
        ))}
      </div>
      {loading ? <Spinner /> : (
        <Card title="Модерация">
          {items.length === 0 ? <div className="dim small">Нет данных.</div> : items.map((row) => (
            <div key={row.id} className="list-row">
              <span className="chip gray">#{row.id}</span>
              <span className="grow">
                <div className="small">{row.username || row.name || row.title || row.body || '—'}</div>
                <div className="dim small">{row.status || ''} {row.created_at ? `· ${fmtDate(row.created_at)}` : ''}</div>
              </span>
              {type === 'users' ? (
                <>
                  <button className="btn btn-ghost btn-sm" onClick={() => act(row.id, 'warn', 'Предупреждение')} disabled={busy}>Предупредить</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => act(row.id, 'limit', 'Временное ограничение')} disabled={busy}>Ограничить</button>
                  <button className="btn btn-danger btn-sm" onClick={() => act(row.id, row.status === 'banned' ? 'unblock' : 'block', 'Нарушение правил')} disabled={busy}>
                    {row.status === 'banned' ? 'Разблокировать' : 'Блокировать'}
                  </button>
                </>
              ) : null}
              {type === 'channels' ? (
                <>
                  <button className="btn btn-ghost btn-sm" onClick={() => act(row.id, 'limit', 'Ограничение канала')} disabled={busy}>Ограничить</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => act(row.id, 'restore', 'Восстановление доступа')} disabled={busy}>Восстановить</button>
                </>
              ) : null}
              {type === 'videos' || type === 'comments' ? (
                <>
                  <button className="btn btn-ghost btn-sm" onClick={() => act(row.id, 'hide', 'Скрыто по правилам')} disabled={busy}>Скрыть</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => act(row.id, 'restore', 'Восстановлено')} disabled={busy}>Вернуть</button>
                </>
              ) : null}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

/* ---------------------------- ЛИЧНЫЕ СООБЩЕНИЯ --------------------------- */

function PmAdmin({ toast }) {
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [reason, setReason] = useState('');
  const [activeReport, setActiveReport] = useState(null);
  const [context, setContext] = useState(null);
  const [logs, setLogs] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { data, loading, reload } = useLoad(async () => {
    if (!token) return null;
    return api('/pm-admin/reports', { headers: { 'x-pm-token': token } });
  }, [token]);

  const reauth = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/pm-admin/reauth', { method: 'POST', body: { password } });
      setToken(result.token);
      setPassword('');
      toast('Доступ подтверждён. Журнал просмотров активен.', 'success');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openContext = async (report) => {
    if (reason.trim().length < 10) { setError('Опишите причину просмотра (не менее 10 символов).'); return; }
    setBusy(true);
    setError('');
    try {
      const result = await api(`/pm-admin/reports/${report.id}/access`, { method: 'POST', headers: { 'x-pm-token': token }, body: { reason } });
      setContext(result);
      setActiveReport(report);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const decide = async (action) => {
    setBusy(true);
    try {
      await api(`/pm-admin/reports/${activeReport.id}/action`, { method: 'POST', headers: { 'x-pm-token': token }, body: { action, resolution: reason || 'Решение по жалобе' } });
      toast('Решение сохранено.', 'success');
      setContext(null);
      setActiveReport(null);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const loadLogs = async () => {
    setBusy(true);
    try {
      const result = await api('/pm-admin/logs', { headers: { 'x-pm-token': token } });
      setLogs(result.items || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <Card title="Private Messages Administration">
        <p className="small dim">
          Раздел доступен только OWNER и DEVELOPER. Перед просмотром подтвердите пароль — каждое действие попадёт в неизменяемый журнал.
        </p>
        <form onSubmit={reauth} className="row gap-8 wrap mt-8">
          <input className="input grow" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Ваш пароль" aria-label="Пароль" />
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy || password.length < 4}>Подтвердить</button>
        </form>
        {error ? <div className="small" style={{ color: '#fca5a5' }}>{error}</div> : null}
      </Card>
    );
  }

  return (
    <div className="stack">
      <Card title="Жалобы на переписки" action={<button className="btn btn-ghost btn-sm" onClick={loadLogs} disabled={busy}>История доступа</button>}>
        <div className="field">
          <label htmlFor="pm-reason">Причина просмотра (обязательно, попадёт в журнал)</label>
          <input id="pm-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Например: рассмотрение жалобы на угрозы в переписке" />
        </div>
        {error ? <div className="small" style={{ color: '#fca5a5' }}>{error}</div> : null}
        {loading ? <Spinner /> : null}
        {data && (data.items || []).length === 0 ? <div className="dim small">Жалоб на переписки нет.</div> : null}
        {data ? (data.items || []).map((report) => (
          <div key={report.id} className="list-row">
            <span className={`chip ${report.status === 'open' ? 'red' : 'gray'}`}>{report.status}</span>
            <span className="grow">
              <div className="small">#{report.id} · {report.conversation_title} · участники: {(report.participants || []).join(', ')}</div>
              <div className="dim small">{report.reason} · от @{report.reporter || '—'}</div>
            </span>
            <button className="btn btn-ghost btn-sm" onClick={() => openContext(report)} disabled={busy}>Контекст</button>
          </div>
        )) : null}
      </Card>

      {context ? (
        <Card title={`Контекст жалобы #${context.report.id}`}>
          <div className="small dim">{context.notice}</div>
          <div className="small dim mt-8">Участники: {(context.members || []).map((m) => `@${m.username}`).join(', ')}</div>
          <div className="chat-body mt-8" style={{ maxHeight: 320 }}>
            {(context.messages || []).map((m) => (
              <div key={m.id} className="chat-line">
                <div className="grow">
                  <div className="chat-meta"><strong className="small">@{m.username || '—'}</strong><span className="dim small"> · {timeAgo(m.created_at)}</span></div>
                  <div className="small">{m.body}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="row gap-8 wrap mt-8">
            <button className="btn btn-ghost btn-sm" onClick={() => decide('accept')} disabled={busy}>Подтвердить нарушение</button>
            <button className="btn btn-ghost btn-sm" onClick={() => decide('request_info')} disabled={busy}>Запросить сведения</button>
            <button className="btn btn-ghost btn-sm" onClick={() => decide('reject')} disabled={busy}>Отклонить</button>
            <button className="btn btn-ghost btn-sm" onClick={() => { setContext(null); setActiveReport(null); }}>Закрыть</button>
          </div>
        </Card>
      ) : null}

      {logs ? (
        <Card title="История доступа">
          {logs.length === 0 ? <div className="dim small">Записей нет.</div> : logs.map((log) => (
            <div key={log.id} className="list-row">
              <span className="chip gray">{log.action}</span>
              <span className="grow">
                <div className="small">@{log.username || '—'} · жалоба #{log.report_id || '—'}</div>
                <div className="dim small">{log.reason || '—'} · {fmtDate(log.created_at)}</div>
              </span>
            </div>
          ))}
        </Card>
      ) : null}
    </div>
  );
}

function StreamControl({ toast }) {
  const [items, setItems] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [openId, setOpenId] = useState(null);
  const [bTitle, setBTitle] = useState('');
  const [bText, setBText] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [active, perms] = await Promise.all([
        api('/owner/streams/active'),
        api('/owner/streams/permissions'),
      ]);
      setItems((active && active.items) || []);
      setPermissions(((perms && perms.items) || []).filter((perm) => perm.status === 'pending'));
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const control = async (stream, patch) => {
    setBusy(true);
    try {
      await api(`/owner/streams/${stream.id}/control`, { method: 'POST', body: patch });
      toast(patch.camera === false ? 'Камера отключена' : patch.camera === true ? 'Камера включена'
        : patch.microphone === false ? 'Микрофон отключён' : 'Микрофон включён', 'ok');
      await load();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const action = async (stream, name, label) => {
    setBusy(true);
    try {
      await api(`/owner/streams/${stream.id}/action`, { method: 'POST', body: { action: name, reason: 'Решение владельца' } });
      toast(label, 'ok');
      await load();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const removeStream = async (stream) => {
    if (!window.confirm(`Удалить трансляцию «${stream.title}» навсегда? Эфир, чат и зрители будут удалены.`)) return;
    setBusy(true);
    try {
      await api(`/owner/streams/${stream.id}`, { method: 'DELETE' });
      toast('Трансляция удалена', 'ok');
      await load();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const sendBroadcast = async () => {
    if (!bTitle.trim()) { toast('Введите заголовок рассылки', 'error'); return; }
    setBusy(true);
    try {
      const data = await api('/owner/broadcast', { method: 'POST', body: { title: bTitle.trim(), text: bText.trim() } });
      toast(`Рассылка отправлена: ${data.sent || 0} получателей`, 'ok');
      setBTitle('');
      setBText('');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const sendMessage = async (stream) => {
    const body = message.trim();
    if (!body) return;
    setBusy(true);
    try {
      await api(`/owner/streams/${stream.id}/message`, { method: 'POST', body: { body } });
      setMessage('');
      toast('Сообщение отправлено в чат эфира', 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const revoke = async (perm) => {
    setBusy(true);
    try {
      await api(`/owner/streams/permissions/${perm.id}/revoke`, { method: 'POST', body: { reason: 'Отозвано владельцем' } });
      toast('Разрешение отозвано', 'ok');
      await load();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  if (loading) return <div className="small dim">Загружаем активные эфиры…</div>;

  return (
    <div className="stack">
      <div className="card card-pad">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <b>Контроль стримов</b>
          <button className="btn btn-ghost btn-sm" onClick={load} disabled={busy}>Обновить</button>
        </div>
        <p className="small dim" style={{ margin: '6px 0 0' }}>
          Управление идёт по подтверждённым заявкам: одобряйте, отклоняйте, запрашивайте исправления,
          а у активного эфира можно отключить камеру или микрофон, ограничить чат и завершить трансляцию.
        </p>
        <div className="row gap-8" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <Link className="btn btn-ghost btn-sm" to="/owner-center?tab=applications">Заявки: одобрить / отклонить / исправления</Link>
          <Link className="btn btn-ghost btn-sm" to="/owner-center?tab=permissions">Разрешения</Link>
          <Link className="btn btn-ghost btn-sm" to="/streams">Все трансляции</Link>
        </div>
      </div>

      <div className="card card-pad">
        <b>Рассылка уведомлений</b>
        <p className="small dim" style={{ margin: '6px 0 10px' }}>
          Сообщение получат все активные пользователи VEXO и оно появится в их уведомлениях.
        </p>
        <div className="stack" style={{ gap: 8 }}>
          <label className="field"><span>Заголовок</span>
            <input value={bTitle} onChange={(e) => setBTitle(e.target.value)} placeholder="Например: Новые правила VEXO" maxLength={140} />
          </label>
          <label className="field"><span>Текст (необязательно)</span>
            <textarea value={bText} onChange={(e) => setBText(e.target.value)} rows={3} maxLength={1200} placeholder="Подробности для пользователей" />
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={sendBroadcast}>Отправить всем</button>
        </div>
      </div>

      {items.length === 0 ? <div className="card card-pad small dim">Сейчас нет активных эфиров.</div> : null}

      {items.map((stream) => (
        <div key={stream.id} className="card card-pad">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <div>
              <div className="strong">{stream.title}</div>
              <div className="small dim">
                @{stream.username || stream.user?.username || 'автор'} · {stream.status === 'paused' ? 'пауза' : 'в эфире'}
                {' · '}зрителей: {stream.viewers_now}
                {stream.chat_restricted ? ' · чат ограничен' : ''}
                {stream.camera_enabled === false ? ' · камера off' : ''}
                {stream.microphone_enabled === false ? ' · микрофон off' : ''}
              </div>
            </div>
            <Link className="btn btn-ghost btn-sm" to={`/streams/${stream.id}`}>Открыть эфир</Link>
          </div>

          <div className="row gap-8" style={{ marginTop: 12, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost btn-sm" style={{ color: '#f87171' }} disabled={busy} onClick={() => removeStream(stream)}>
              Удалить эфир
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => control(stream, { camera: stream.camera_enabled === false })}>
              {stream.camera_enabled === false ? 'Включить камеру' : 'Выключить камеру'}
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => control(stream, { microphone: stream.microphone_enabled === false })}>
              {stream.microphone_enabled === false ? 'Включить микрофон' : 'Выключить микрофон'}
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => action(stream, stream.chat_restricted ? 'unrestrict_chat' : 'restrict_chat', stream.chat_restricted ? 'Чат разрешён' : 'Чат ограничен')}>
              {stream.chat_restricted ? 'Разрешить чат' : 'Ограничить чат'}
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => action(stream, stream.status === 'paused' ? 'resume' : 'pause', stream.status === 'paused' ? 'Эфир возобновлён' : 'Эфир приостановлен')}>
              {stream.status === 'paused' ? 'Возобновить' : 'Пауза'}
            </button>
            <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => { if (window.confirm('Завершить эфир сейчас?')) action(stream, 'end', 'Эфир завершён'); }}>
              Завершить эфир
            </button>
            {openId === stream.id ? (
              <button className="btn btn-ghost btn-sm" onClick={() => setOpenId(null)}>Скрыть чат-сообщение</button>
            ) : (
              <button className="btn btn-ghost btn-sm" onClick={() => setOpenId(stream.id)}>Написать в чат</button>
            )}
          </div>

          {openId === stream.id ? (
            <div className="row gap-8" style={{ marginTop: 10 }}>
              <input
                className="input grow"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Сообщение от администрации в чат эфира"
              />
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => sendMessage(stream)}>Отправить</button>
            </div>
          ) : null}

          {permissions.filter((perm) => String(perm.user_id) === String(stream.user_id)).map((perm) => (
            <div key={perm.id} className="row gap-8" style={{ marginTop: 10, flexWrap: 'wrap' }}>
              <span className="small dim">Ожидает использования: разрешение #{perm.id}</span>
              <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => revoke(perm)}>Отобрать разрешение</button>
            </div>
          ))}
        </div>
      ))}

      {permissions.length ? (
        <div className="card card-pad">
          <b className="small">Неиспользованные разрешения</b>
          <div className="stack" style={{ marginTop: 8 }}>
            {permissions.map((perm) => (
              <div key={perm.id} className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                <span className="small">#{perm.id} · @{perm.username} · {perm.title}</span>
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => revoke(perm)}>Отозвать</button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------- ЭКРАН --------------------------------- */

function toLocalInput(ms) {
  if (!ms) return '';
  const d = new Date(Number(ms));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const ANNOUNCE_STATUS = {
  live: 'Показывается',
  scheduled: 'Запланировано',
  finished: 'Завершено',
  off: 'Выключено',
  draft: 'Черновик',
};

const EMPTY_ANNOUNCEMENT = { id: 0, title: '', text: '', seconds: 8, starts_at: '', ends_at: '' };

/** Объявления: текст, секунды показа и окно времени — их видят все посетители. */
function AnnouncementsAdmin() {
  const { data, loading, reload } = useLoad(() => api('/announcements/admin'), []);
  const [form, setForm] = useState(EMPTY_ANNOUNCEMENT);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const items = (data && data.items) || [];
  const set = (patch) => setForm((value) => ({ ...value, ...patch }));

  const save = async () => {
    if (!form.text.trim()) {
      setMsg('Введите текст объявления.');
      return;
    }
    setBusy(true);
    try {
      await api('/announcements/admin', {
        method: 'POST',
        body: {
          id: form.id || undefined,
          title: form.title,
          text: form.text,
          seconds: Number(form.seconds) || 8,
          starts_at: form.starts_at ? new Date(form.starts_at).getTime() : 0,
          ends_at: form.ends_at ? new Date(form.ends_at).getTime() : 0,
          is_active: true,
        },
      });
      setMsg(form.id ? 'Объявление обновлено.' : 'Объявление опубликовано.');
      setForm(EMPTY_ANNOUNCEMENT);
      reload();
    } catch (error) {
      setMsg(error.message || 'Не удалось сохранить объявление.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (item) => {
    try {
      await api(`/announcements/admin/${item.id}/toggle`, { method: 'POST', body: {} });
      setMsg(item.is_active ? 'Объявление выключено.' : 'Объявление включено.');
      reload();
    } catch (error) {
      setMsg(error.message || 'Не удалось изменить объявление.');
    }
  };

  const remove = async (item) => {
    if (!window.confirm('Удалить объявление?')) return;
    try {
      await api(`/announcements/admin/${item.id}`, { method: 'DELETE' });
      setMsg('Объявление удалено.');
      reload();
    } catch (error) {
      setMsg(error.message || 'Не удалось удалить объявление.');
    }
  };

  return (
    <div className="stack">
      <Card title={form.id ? 'Изменить объявление' : 'Новое объявление'}>
        <div className="stack">
          <input className="input" placeholder="Заголовок (необязательно)" value={form.title} onChange={(event) => set({ title: event.target.value })} />
          <textarea className="input" rows={4} placeholder="Текст — его увидят все посетители" value={form.text} onChange={(event) => set({ text: event.target.value })} />
          <div className="row gap wrap">
            <label className="small dim">
              Секунд показа
              <input className="input" type="number" min="3" max="120" value={form.seconds} onChange={(event) => set({ seconds: event.target.value })} />
            </label>
            <label className="small dim">
              Показывать с
              <input className="input" type="datetime-local" value={form.starts_at} onChange={(event) => set({ starts_at: event.target.value })} />
            </label>
            <label className="small dim">
              Показывать до
              <input className="input" type="datetime-local" value={form.ends_at} onChange={(event) => set({ ends_at: event.target.value })} />
            </label>
          </div>
          <div className="row gap">
            <button className="btn btn-primary" onClick={save} disabled={busy}>{form.id ? 'Сохранить изменения' : 'Опубликовать'}</button>
            {form.id ? <button className="btn btn-ghost" onClick={() => setForm(EMPTY_ANNOUNCEMENT)}>Отмена</button> : null}
          </div>
          {msg ? <div className="small dim">{msg}</div> : null}
        </div>
      </Card>

      <Card title="Все объявления" action={<button className="btn btn-ghost btn-sm" onClick={reload}>Обновить</button>}>
        {loading ? <Spinner /> : items.length ? items.map((item) => (
          <div key={item.id} className="list-row">
            <span className={`chip ${item.status === 'live' ? 'green' : ''}`}>{ANNOUNCE_STATUS[item.status] || item.status}</span>
            <span className="grow small">{item.title ? `${item.title} — ` : ''}{item.text}</span>
            <span className="dim small">{item.seconds} с</span>
            <button className="btn btn-ghost btn-sm" onClick={() => toggle(item)}>{item.is_active ? 'Выключить' : 'Включить'}</button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setForm({
                id: item.id,
                title: item.title || '',
                text: item.text || '',
                seconds: item.seconds || 8,
                starts_at: toLocalInput(item.starts_at),
                ends_at: toLocalInput(item.ends_at),
              })}
            >Изменить</button>
            <button className="btn btn-ghost btn-sm" onClick={() => remove(item)}>Удалить</button>
          </div>
        )) : <div className="dim small">Объявлений пока нет.</div>}
      </Card>
    </div>
  );
}

export default function OwnerCenter() {
  const { toast } = useApp();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || 'overview');
  const { data, loading, reload } = useLoad(() => api('/owner/streams/overview'), []);
  const { data: journal } = useLoad(() => (tab === 'journal' ? api('/owner/journal') : Promise.resolve(null)), [tab]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>OWNER CONTROL CENTER</h1>
          <p className="dim small">Стримы, правила, жалобы, модерация и защищённый доступ к перепискам.</p>
        </div>
        <Link className="btn btn-ghost btn-sm" to="/settings">← Настройки</Link>
      </div>

      <div className="tabs">
        {TABS.map((item) => (
          <button key={item.key} className={`tab ${tab === item.key ? 'active' : ''}`} onClick={() => setTab(item.key)}>{item.label}</button>
        ))}
      </div>

      {tab === 'announcements' ? <AnnouncementsAdmin /> : null}

      {tab === 'overview' ? (
        loading ? <Spinner /> : (
          <div className="stack">
            <div className="grid-cards">
              {data ? Object.entries(data.counts).map(([key, value]) => (
                <div key={key} className="card card-pad stat">
                  <div className="stat-value">{fmtCount(value)}</div>
                  <div className="stat-label">{key}</div>
                </div>
              )) : null}
            </div>
            <Card title="Активные эфиры" action={<button className="btn btn-ghost btn-sm" onClick={reload}>Обновить</button>}>
              {data && (data.active || []).length ? data.active.map((stream) => (
                <div key={stream.id} className="list-row">
                  <span className="chip red">● LIVE</span>
                  <span className="grow small">{stream.title} · @{stream.author ? stream.author.username : '—'}</span>
                  <Link className="btn btn-ghost btn-sm" to={`/streams/${stream.id}`}>Открыть</Link>
                </div>
              )) : <div className="dim small">Сейчас эфиров нет.</div>}
            </Card>
          </div>
        )
      ) : null}

      {tab === 'control' ? <StreamControl toast={toast} /> : null}
      {tab === 'applications' || tab === 'permissions' || tab === 'active' || tab === 'completed' ? <StreamsAdmin toast={toast} /> : null}
      {tab === 'reports' ? <ReportsAdmin toast={toast} /> : null}
      {tab === 'moderation' ? <ModerationAdmin toast={toast} /> : null}
      {tab === 'rules' ? <RulesAdmin toast={toast} /> : null}
      {tab === 'pm' ? <PmAdmin toast={toast} /> : null}
      {tab === 'journal' ? (
        <Card title="Журнал действий">
          {!journal ? <Spinner /> : (journal.items || []).length === 0 ? <div className="dim small">Записей нет.</div> : journal.items.map((row) => (
            <div key={row.id} className="list-row">
              <span className="chip gray">{row.action}</span>
              <span className="grow">
                <div className="small">@{row.username || 'система'} · {row.target_type} #{row.target_id || '—'}</div>
                <div className="dim small">{fmtDate(row.created_at)}</div>
              </span>
            </div>
          ))}
        </Card>
      ) : null}
    </div>
  );
}
