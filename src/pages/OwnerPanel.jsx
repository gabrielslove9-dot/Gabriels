import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, uploadBackup } from '../api';
import { useApp } from '../store';
import { Avatar, Badges, Empty, Icon, Spinner, fmtCount, timeAgo } from '../components/ui';

const ownerApi = (path, options) => api(`/owner${path}`, options);
const STATUS_LABEL = { active: 'Активен', banned: 'Заблокирован', deleted: 'Удалён' };
const SORT_LABEL = { created_at: 'Дата регистрации', username: 'Никнейм', points: 'Очки', last_login_at: 'Последний вход' };

function SectionHead({ title, sub, children }) {
  return (
    <div className="page-head">
      <div>
        <h1 className="page-title">{title}</h1>
        {sub ? <p className="page-sub">{sub}</p> : null}
      </div>
      {children}
    </div>
  );
}

function Pager({ page, total, limit, onPage }) {
  const pages = Math.max(1, Math.ceil((total || 0) / (limit || 25)));
  if (pages <= 1) return <div className="small dim">Всего: {fmtCount(total)}</div>;
  return (
    <div className="row pager">
      <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Назад</button>
      <span className="small dim">{page} / {pages} · всего {fmtCount(total)}</span>
      <button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Далее</button>
    </div>
  );
}

/* -------------------------------- объявления ------------------------------ */

const ANNOUNCE_STATUS_LABEL = {
  live: 'Показывается', scheduled: 'Запланировано', finished: 'Завершено', off: 'Выключено', draft: 'Черновик',
};

const EMPTY_ANNOUNCE = { id: 0, title: '', text: '', seconds: 8, starts_at: '', ends_at: '' };

function toLocalInput(ms) {
  if (!ms) return '';
  const d = new Date(Number(ms));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Объявление: текст, секунды показа и окно времени. Видят все посетители. */
function AnnouncementsSection() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(EMPTY_ANNOUNCE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api('/announcements/admin');
      setItems(data.items || []);
    } catch (error) {
      setNote(error.message || 'Не удалось загрузить объявления.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const set = (patch) => setForm((value) => ({ ...value, ...patch }));

  const save = async () => {
    if (!form.text.trim()) {
      setNote('Введите текст объявления.');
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
      setNote(form.id ? 'Объявление обновлено.' : 'Объявление опубликовано — его сразу видят все посетители.');
      setForm(EMPTY_ANNOUNCE);
      load();
    } catch (error) {
      setNote(error.message || 'Не удалось сохранить объявление.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (item) => {
    try {
      await api(`/announcements/admin/${item.id}/toggle`, { method: 'POST', body: {} });
      load();
    } catch (error) {
      setNote(error.message || 'Не удалось изменить объявление.');
    }
  };

  const remove = async (item) => {
    if (!window.confirm('Удалить объявление?')) return;
    try {
      await api(`/announcements/admin/${item.id}`, { method: 'DELETE' });
      setNote('Объявление удалено.');
      load();
    } catch (error) {
      setNote(error.message || 'Не удалось удалить объявление.');
    }
  };

  return (
    <>
      <SectionHead title="Объявления" sub="Текст, который видят все посетители заданное число секунд">
        <button className="btn btn-ghost btn-sm" onClick={load}>Обновить</button>
      </SectionHead>

      <div className="card card-pad stack">
        <b>{form.id ? 'Изменить объявление' : 'Новое объявление'}</b>
        <input className="input" placeholder="Заголовок (необязательно)" value={form.title} onChange={(event) => set({ title: event.target.value })} />
        <textarea className="input" rows={4} placeholder="Текст объявления — его увидят все посетители" value={form.text} onChange={(event) => set({ text: event.target.value })} />
        <div className="row gap wrap">
          <label className="field">
            <span>Секунд показа</span>
            <input className="input" type="number" min="3" max="120" value={form.seconds} onChange={(event) => set({ seconds: event.target.value })} />
          </label>
          <label className="field">
            <span>Показывать с</span>
            <input className="input" type="datetime-local" value={form.starts_at} onChange={(event) => set({ starts_at: event.target.value })} />
          </label>
          <label className="field">
            <span>Показывать до</span>
            <input className="input" type="datetime-local" value={form.ends_at} onChange={(event) => set({ ends_at: event.target.value })} />
          </label>
        </div>
        <div className="row gap">
          <button className="btn btn-primary" onClick={save} disabled={busy}>{form.id ? 'Сохранить изменения' : 'Опубликовать'}</button>
          {form.id ? <button className="btn btn-ghost" onClick={() => setForm(EMPTY_ANNOUNCE)}>Отмена</button> : null}
        </div>
        {note ? <div className="small dim">{note}</div> : null}
      </div>

      <h2 className="section-title">Все объявления</h2>
      {loading ? <Spinner /> : items.length ? (
        <div className="stack">
          {items.map((item) => (
            <div key={item.id} className="card card-pad row gap wrap">
              <span className={`chip ${item.status === 'live' ? 'green' : ''}`}>{ANNOUNCE_STATUS_LABEL[item.status] || item.status}</span>
              <span className="grow small">{item.title ? `${item.title} — ` : ''}{item.text}</span>
              <span className="small dim">{item.seconds} с</span>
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
          ))}
        </div>
      ) : <Empty icon="news" title="Объявлений нет" text="Создайте первое объявление — оно появится у всех посетителей." />}
    </>
  );
}

/* ------------------------------- статистика ------------------------------- */

function StatsSection({ overview, onGo }) {
  const stats = overview.stats || {};
  const cards = [
    ['Пользователи', stats.users, 'user'], ['Подтверждённые', stats.verified_users, 'check'],
    ['Новые за 24ч', stats.new_users_24h, 'trend'], ['Видео', stats.videos, 'video'],
    ['Shorts', stats.shorts, 'play'], ['Публикации', stats.posts, 'news'],
    ['Комментарии', stats.comments, 'comment'], ['Каналы', stats.channels, 'channels'],
    ['Новости', stats.news, 'news'], ['Активная реклама', stats.ads_active, 'mega'],
    ['Жалобы', stats.open_reports, 'flag'], ['Сообщения', stats.messages, 'chat'],
    ['Сессии', stats.sessions, 'lock'], ['Просмотры', stats.total_views, 'eye'],
    ['Очки платформы', stats.points, 'trophy'], ['Треки', stats.tracks, 'music'],
    ['События журнала', stats.audit_events, 'list'], ['Роли', stats.roles, 'shield'],
    ['OWNER', stats.owners, 'star'], ['Каталог операций', overview.catalog_size, 'grid'],
  ];
  return (
    <>
      <SectionHead title="Главная статистика" sub="Реальные показатели платформы VEXO SOCIAL" />
      <div className="grid-stats">
        {cards.map(([label, value, icon]) => (
          <div className="card mini-stat" key={label}>
            <Icon name={icon} size={16} />
            <span className="small dim">{label}</span>
            <b>{fmtCount(value)}</b>
          </div>
        ))}
      </div>
      <h2 className="section-title">Разделы панели</h2>
      <div className="grid-sections">
        {(overview.sections || []).map((section) => (
          section.path ? (
            <Link key={section.key} className="card section-card" to={section.path}>
              <span className="section-emoji">{section.icon}</span>
              <b>{section.title}</b>
              <span className="small dim">{section.count != null ? `${fmtCount(section.count)} записей` : 'Открыть раздел'}</span>
            </Link>
          ) : (
            <button key={section.key} className="card section-card" onClick={() => onGo(section.key)}>
              <span className="section-emoji">{section.icon}</span>
              <b>{section.title}</b>
              <span className="small dim">{section.count != null ? `${fmtCount(section.count)} записей` : '—'}</span>
            </button>
          )
        ))}
      </div>
    </>
  );
}

/* ------------------------------- пользователи ----------------------------- */

function UsersSection({ preset = {}, title, sub, onGo }) {
  const { toast } = useApp();
  const [filters, setFilters] = useState({
    q: '', role: preset.role || '', badge: preset.badge || '', status: preset.status || '',
    sort: 'created_at', dir: 'desc', page: 1,
  });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [permList, setPermList] = useState(null);
  const [bulk, setBulk] = useState({ action: 'grant_role', value: 'verified' });
  const [draft, setDraft] = useState({ role: 'verified', badge: 'blue', permission: 'settings.access', amount: 100, reason: '', expires: '' });
  const [reloadKey, setReloadKey] = useState(0);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value !== '' && value != null) params.set(key, String(value)); });
    return params.toString();
  }, [filters]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    ownerApi(`/users?${query}`)
      .then((res) => { if (alive) setData(res); })
      .catch((error) => { if (alive) toast(error.message, 'error'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [query, reloadKey, toast]);

  const reload = () => setReloadKey((key) => key + 1);

  const act = async (id, path, body, message) => {
    try {
      await ownerApi(`/users/${id}/${path}`, { method: 'POST', body });
      toast(message, 'success');
      reload();
    } catch (error) { toast(error.message, 'error'); }
  };

  const toggle = (id) => setSelected((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  const runBulk = async () => {
    if (!selected.length) return toast('Выберите пользователей.', 'error');
    try {
      const res = await ownerApi('/users/bulk', { method: 'POST', body: { user_ids: selected, action: bulk.action, value: bulk.value } });
      toast(`Выполнено операций: ${res.done}`, 'success');
      setSelected([]);
      reload();
    } catch (error) { toast(error.message, 'error'); }
  };

  const openUser = async (id) => {
    setOpenId(openId === id ? null : id);
    if (!permList) {
      try {
        const res = await ownerApi('/roles');
        setPermList(res.permissions || []);
      } catch { setPermList([]); }
    }
  };

  const users = data ? data.users : [];
  const roles = data ? data.roles || [] : [];
  const badgeTypes = data ? data.badge_types || {} : {};
  const roleName = (slug) => (roles.find((role) => role.slug === slug) || {}).name || slug;

  return (
    <>
      <SectionHead title={title} sub={sub}>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={reload}>Обновить</button>
          <button className="btn btn-ghost btn-sm" onClick={() => onGo('roles')}>Роли</button>
        </div>
      </SectionHead>

      <div className="card filters">
        <input className="input" placeholder="Поиск по никнейму или email" value={filters.q}
          onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value, page: 1 }))} />
        <select className="input" value={filters.role} onChange={(e) => setFilters((f) => ({ ...f, role: e.target.value, page: 1 }))}>
          <option value="">Все роли</option>
          {roles.map((role) => <option key={role.slug} value={role.slug}>{role.name}</option>)}
        </select>
        <select className="input" value={filters.badge} onChange={(e) => setFilters((f) => ({ ...f, badge: e.target.value, page: 1 }))}>
          <option value="">Все значки</option>
          {Object.entries(badgeTypes).filter(([key]) => key !== 'none').map(([key, info]) => (
            <option key={key} value={key}>{info.label || key}</option>
          ))}
        </select>
        <select className="input" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value, page: 1 }))}>
          <option value="">Любой статус</option>
          <option value="active">Активные</option>
          <option value="banned">Заблокированные</option>
        </select>
        <select className="input" value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value, page: 1 }))}>
          {Object.entries(SORT_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className="input" value={filters.dir} onChange={(e) => setFilters((f) => ({ ...f, dir: e.target.value, page: 1 }))}>
          <option value="desc">По убыванию</option>
          <option value="asc">По возрастанию</option>
        </select>
      </div>

      <div className="card bulk-bar">
        <span className="small">Выбрано: <b>{selected.length}</b></span>
        <select className="input input-sm" value={bulk.action} onChange={(e) => setBulk((b) => ({ ...b, action: e.target.value }))}>
          <option value="grant_role">Выдать роль</option>
          <option value="revoke_role">Снять роль</option>
          <option value="grant_badge">Выдать значок</option>
          <option value="revoke_badge">Снять значок</option>
        </select>
        <input className="input input-sm" style={{ maxWidth: 160 }} value={bulk.value} onChange={(e) => setBulk((b) => ({ ...b, value: e.target.value }))} placeholder="код роли/значка" />
        <button className="btn btn-primary btn-sm" onClick={runBulk}>Применить</button>
        {selected.length ? <button className="btn btn-ghost btn-sm" onClick={() => setSelected([])}>Сбросить</button> : null}
      </div>

      {loading && !data ? <Spinner label="Загружаем пользователей…" /> : null}

      <div className="card table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th />
              <th>Пользователь</th>
              <th>Роли</th>
              <th>Значки</th>
              <th>Очки</th>
              <th>Статус</th>
              <th>Регистрация</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((item) => (
              <React.Fragment key={item.id}>
                <tr className={openId === item.id ? 'row-open' : ''}>
                  <td><input type="checkbox" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} /></td>
                  <td>
                    <div className="row" style={{ gap: 8 }}>
                      <Avatar user={item} size={34} />
                      <div>
                        <Link to={`/u/${item.username}`} className="strong">{item.username}</Link>
                        <div className="small dim">{item.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="small">{(item.roles || []).map((role) => (typeof role === 'string' ? roleName(role) : role.name)).join(', ') || '—'}</td>
                  <td><Badges badges={item.badges} size={14} /></td>
                  <td>{fmtCount(item.points)}</td>
                  <td><span className={`pill pill-${item.status === 'active' ? 'ok' : 'bad'}`}>{STATUS_LABEL[item.status] || item.status}</span></td>
                  <td className="small dim">{timeAgo(item.created_at)}</td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => openUser(item.id)}>{openId === item.id ? 'Скрыть' : 'Управление'}</button></td>
                </tr>
                {openId === item.id ? (
                  <tr className="row-panel">
                    <td colSpan={8}>
                      <div className="owner-actions">
                        <div className="action-group">
                          <label className="small dim">Роль</label>
                          <select className="input input-sm" value={draft.role} onChange={(e) => setDraft((d) => ({ ...d, role: e.target.value }))}>
                            {roles.map((role) => <option key={role.slug} value={role.slug}>{role.name}</option>)}
                          </select>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-primary btn-sm" onClick={() => act(item.id, 'roles', { role: draft.role, action: 'grant', expires_at: draft.expires ? Number(draft.expires) : null }, 'Роль выдана.')}>Выдать</button>
                            <button className="btn btn-ghost btn-sm" onClick={() => act(item.id, 'roles', { role: draft.role, action: 'revoke' }, 'Роль снята.')}>Снять</button>
                          </div>
                        </div>
                        <div className="action-group">
                          <label className="small dim">Значок</label>
                          <select className="input input-sm" value={draft.badge} onChange={(e) => setDraft((d) => ({ ...d, badge: e.target.value }))}>
                            {Object.entries(badgeTypes).filter(([key]) => key !== 'none').map(([key, info]) => (
                              <option key={key} value={key}>{info.label || key}</option>
                            ))}
                          </select>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-primary btn-sm" onClick={() => act(item.id, 'badges', { badge: draft.badge, action: 'grant', expires_at: draft.expires ? Number(draft.expires) : null }, 'Значок выдан.')}>Выдать</button>
                            <button className="btn btn-ghost btn-sm" onClick={() => act(item.id, 'badges', { badge: draft.badge, action: 'revoke' }, 'Значок снят.')}>Снять</button>
                          </div>
                        </div>
                        <div className="action-group">
                          <label className="small dim">Дополнительное право</label>
                          <select className="input input-sm" value={draft.permission} onChange={(e) => setDraft((d) => ({ ...d, permission: e.target.value }))}>
                            {(permList || []).map((permission) => (
                              <option key={permission.key} value={permission.key}>{permission.label || permission.key}</option>
                            ))}
                          </select>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-primary btn-sm" onClick={() => act(item.id, 'permissions', { permission: draft.permission, action: 'grant' }, 'Право выдано.')}>Выдать</button>
                            <button className="btn btn-ghost btn-sm" onClick={() => act(item.id, 'permissions', { permission: draft.permission, action: 'revoke' }, 'Право снято.')}>Снять</button>
                          </div>
                          <div className="small dim">Дополнительно: {(item.extra_permissions || []).join(', ') || 'нет'}</div>
                        </div>
                        <div className="action-group">
                          <label className="small dim">Статус аккаунта</label>
                          <input className="input input-sm" placeholder="Причина" value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} />
                          <div className="row wrap" style={{ gap: 6 }}>
                            <button className="btn btn-ghost btn-sm danger" onClick={() => act(item.id, 'status', { action: 'ban', reason: draft.reason }, 'Аккаунт заблокирован.')}>Блок</button>
                            <button className="btn btn-ghost btn-sm" onClick={() => act(item.id, 'status', { action: 'unban' }, 'Блокировка снята.')}>Разблокировать</button>
                            <button className="btn btn-ghost btn-sm" onClick={() => act(item.id, 'status', { action: 'verify' }, 'Почта подтверждена.')}>Подтвердить</button>
                            <button className="btn btn-ghost btn-sm" onClick={() => act(item.id, 'status', { action: 'logout_all' }, 'Сессии завершены.')}>Выйти везде</button>
                            <button className="btn btn-ghost btn-sm danger" onClick={() => act(item.id, 'status', { action: 'delete' }, 'Аккаунт удалён.')}>Удалить</button>
                          </div>
                        </div>
                        <div className="action-group">
                          <label className="small dim">Очки</label>
                          <input className="input input-sm" type="number" value={draft.amount} onChange={(e) => setDraft((d) => ({ ...d, amount: Number(e.target.value) }))} />
                          <button className="btn btn-primary btn-sm" onClick={() => act(item.id, 'points', { amount: draft.amount }, 'Очки начислены.')}>Начислить</button>
                          <div className="small dim">Уровень {item.level} · {fmtCount(item.points)} очков</div>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : null}
              </React.Fragment>
            ))}
          </tbody>
        </table>
        {!loading && data && !users.length ? <Empty icon="users" title="Пользователи не найдены" text="Измените фильтры или поисковый запрос." /> : null}
      </div>

      {data ? <Pager page={data.page} total={data.total} limit={data.limit} onPage={(page) => setFilters((f) => ({ ...f, page }))} /> : null}
    </>
  );
}

/* ---------------------------------- роли ---------------------------------- */

function RolesSection({ onGo }) {
  const { toast } = useApp();
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ slug: '', name: '', color: '#8b5cf6', badge: 'none', icon: '🎭', priority: 10, permissions: [] });
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    ownerApi('/roles').then(setData).catch((error) => toast(error.message, 'error'));
  }, [toast]);

  useEffect(load, [load]);

  const create = async () => {
    setBusy(true);
    try {
      await ownerApi('/roles', { method: 'POST', body: form });
      toast('Роль создана.', 'success');
      setForm({ slug: '', name: '', color: '#8b5cf6', badge: 'none', icon: '🎭', priority: 10, permissions: [] });
      load();
    } catch (error) { toast(error.message, 'error'); } finally { setBusy(false); }
  };

  const save = async (role) => {
    try {
      await ownerApi(`/roles/${role.slug}`, { method: 'PATCH', body: role });
      toast('Роль обновлена.', 'success');
      setEditing(null);
      load();
    } catch (error) { toast(error.message, 'error'); }
  };

  const remove = async (role) => {
    try {
      await ownerApi(`/roles/${role.slug}`, { method: 'DELETE' });
      toast('Роль удалена.', 'info');
      load();
    } catch (error) { toast(error.message, 'error'); }
  };

  if (!data) return <Spinner label="Загружаем роли…" />;
  const badgeTypes = data.badge_types || {};
  const permissionKeys = (data.permissions || []).filter((permission) => permission.key !== '*');

  return (
    <>
      <SectionHead title="Роли" sub="Системные и пользовательские роли платформы">
        <button className="btn btn-ghost btn-sm" onClick={() => onGo('users')}>К пользователям</button>
      </SectionHead>

      <div className="grid-roles">
        {data.roles.map((role) => (
          <div className="card role-card" key={role.slug}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="row" style={{ gap: 8 }}>
                <span className="role-emoji">{role.icon}</span>
                <div>
                  <b style={{ color: role.color }}>{role.name}</b>
                  <div className="small dim">{role.slug} · приоритет {role.priority}</div>
                </div>
              </div>
              <span className="pill">{fmtCount(role.users)} чел.</span>
            </div>
            <div className="small dim">Значок: {role.badge === 'none' ? 'нет' : (badgeTypes[role.badge] || {}).label || role.badge}</div>
            <div className="chips">
              {(Array.isArray(role.permissions) ? role.permissions : []).slice(0, 8).map((permission) => (
                <span className="chip" key={permission}>{permission}</span>
              ))}
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setEditing(editing && editing.slug === role.slug ? null : { ...role })}>Изменить</button>
              {!role.is_system ? <button className="btn btn-ghost btn-sm danger" onClick={() => remove(role)}>Удалить</button> : null}
            </div>
            {editing && editing.slug === role.slug ? (
              <div className="stack" style={{ marginTop: 8 }}>
                <label className="field"><span>Название</span>
                  <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></label>
                <div className="row" style={{ gap: 8 }}>
                  <label className="field grow"><span>Цвет</span>
                    <input type="color" value={editing.color} onChange={(e) => setEditing({ ...editing, color: e.target.value })} /></label>
                  <label className="field grow"><span>Значок</span>
                    <select value={editing.badge} onChange={(e) => setEditing({ ...editing, badge: e.target.value })}>
                      <option value="none">Без значка</option>
                      {Object.entries(badgeTypes).filter(([key]) => key !== 'none').map(([key, info]) => (
                        <option key={key} value={key}>{info.label || key}</option>
                      ))}
                    </select></label>
                </div>
                <label className="field"><span>Эмодзи</span>
                  <input value={editing.icon} maxLength={4} onChange={(e) => setEditing({ ...editing, icon: e.target.value })} /></label>
                <div className="chips">
                  {permissionKeys.map((permission) => {
                    const list = Array.isArray(editing.permissions) ? editing.permissions : [];
                    const on = list.includes(permission.key);
                    return (
                      <button key={permission.key} className={`chip chip-btn ${on ? 'on' : ''}`}
                        onClick={() => setEditing({ ...editing, permissions: on ? list.filter((p) => p !== permission.key) : [...list, permission.key] })}>
                        {permission.label || permission.key}
                      </button>
                    );
                  })}
                </div>
                <button className="btn btn-primary btn-sm" onClick={() => save(editing)}>Сохранить</button>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <h2 className="section-title">Новая пользовательская роль</h2>
      <div className="card stack">
        <div className="row wrap" style={{ gap: 8 }}>
          <label className="field grow"><span>Код (латиница)</span>
            <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="partner_ru" /></label>
          <label className="field grow"><span>Название</span>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Партнёр РФ" /></label>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <label className="field grow"><span>Цвет</span>
            <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} /></label>
          <label className="field grow"><span>Значок</span>
            <select value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value })}>
              <option value="none">Без значка</option>
              {Object.entries(badgeTypes).filter(([key]) => key !== 'none').map(([key, info]) => (
                <option key={key} value={key}>{info.label || key}</option>
              ))}
            </select></label>
          <label className="field grow"><span>Приоритет</span>
            <input type="number" value={form.priority} onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })} /></label>
        </div>
        <div className="chips">
          {permissionKeys.map((permission) => {
            const on = form.permissions.includes(permission.key);
            return (
              <button key={permission.key} className={`chip chip-btn ${on ? 'on' : ''}`}
                onClick={() => setForm({ ...form, permissions: on ? form.permissions.filter((p) => p !== permission.key) : [...form.permissions, permission.key] })}>
                {permission.label || permission.key}
              </button>
            );
          })}
        </div>
        <button className="btn btn-primary" disabled={busy || !form.slug || !form.name} onClick={create}>Создать роль</button>
      </div>
    </>
  );
}

/* ------------------------------ контент, реклама -------------------------- */

function ContentSection({ type, title, sub }) {
  const { toast } = useApp();
  const [state, setState] = useState({ q: '', status: '', page: 1 });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.status) params.set('status', state.status);
    params.set('page', String(state.page));
    ownerApi(`/content/${type}?${params.toString()}`)
      .then((res) => { if (alive) setData(res); })
      .catch((error) => { if (alive) toast(error.message, 'error'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [type, state, reloadKey, toast]);

  const act = async (id, action) => {
    try {
      await ownerApi(`/content/${type}/${id}/action`, { method: 'POST', body: { action } });
      toast('Действие выполнено.', 'success');
      setReloadKey((key) => key + 1);
    } catch (error) { toast(error.message, 'error'); }
  };

  const columns = ['ID', 'Материал', 'Автор', 'Статус', 'Дата', ''];

  return (
    <>
      <SectionHead title={title} sub={sub || 'Модерация и управление материалами'} />
      <div className="card filters">
        <input className="input" placeholder="Поиск" value={state.q} onChange={(e) => setState((s) => ({ ...s, q: e.target.value, page: 1 }))} />
        <select className="input" value={state.status} onChange={(e) => setState((s) => ({ ...s, status: e.target.value, page: 1 }))}>
          <option value="">Все статусы</option>
          <option value="published">Опубликовано</option>
          <option value="removed">Скрыто</option>
        </select>
        <button className="btn btn-ghost btn-sm" onClick={() => setReloadKey((k) => k + 1)}>Обновить</button>
      </div>
      {loading && !data ? <Spinner /> : null}
      <div className="card table-wrap">
        <table className="table">
          <thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
          <tbody>
            {(data ? data.items : []).map((row) => (
              <tr key={row.id}>
                <td className="small dim">{row.id}</td>
                <td>
                  <div className="strong">{row.title || row.name || row.body || '—'}</div>
                  <div className="small dim">{String(row.description || row.body || '').slice(0, 90)}</div>
                </td>
                <td className="small dim">{row.author_id || row.owner_id || '—'}</td>
                <td><span className={`pill pill-${row.status === 'published' ? 'ok' : 'bad'}`}>{row.status}</span></td>
                <td className="small dim">{timeAgo(row.created_at)}</td>
                <td>
                  <div className="row" style={{ gap: 6 }}>
                    {row.status !== 'removed' ? <button className="btn btn-ghost btn-sm danger" onClick={() => act(row.id, 'delete')}>Скрыть</button> : null}
                    {row.status === 'removed' ? <button className="btn btn-ghost btn-sm" onClick={() => act(row.id, 'restore')}>Вернуть</button> : null}
                    {type === 'posts' ? <button className="btn btn-ghost btn-sm" onClick={() => act(row.id, row.pinned ? 'unpin' : 'pin')}>{row.pinned ? 'Открепить' : 'Закрепить'}</button> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && data && !data.items.length ? <Empty icon="box" title="Материалов нет" text="Попробуйте изменить фильтры." /> : null}
      </div>
      {data ? <Pager page={data.page} total={data.total} limit={data.limit} onPage={(page) => setState((s) => ({ ...s, page }))} /> : null}
    </>
  );
}

function AdsSection() {
  const { toast } = useApp();
  const [status, setStatus] = useState('');
  const [data, setData] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const params = status ? `?status=${status}` : '';
    ownerApi(`/ads${params}`).then(setData).catch((error) => toast(error.message, 'error'));
  }, [status, reloadKey, toast]);

  const act = async (id, action) => {
    try {
      await ownerApi(`/ads/${id}/action`, { method: 'POST', body: { action } });
      toast('Статус рекламы обновлён.', 'success');
      setReloadKey((k) => k + 1);
    } catch (error) { toast(error.message, 'error'); }
  };

  return (
    <>
      <SectionHead title="Реклама" sub="Проверка и управление рекламными размещениями" />
      <div className="card filters">
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Все</option>
          <option value="pending">На проверке</option>
          <option value="active">Активные</option>
          <option value="paused">Приостановленные</option>
          <option value="rejected">Отклонённые</option>
        </select>
        <button className="btn btn-ghost btn-sm" onClick={() => setReloadKey((k) => k + 1)}>Обновить</button>
      </div>
      {!data ? <Spinner /> : null}
      <div className="grid-cards">
        {(data ? data.items : []).map((ad) => (
          <div className="card stack" key={ad.id}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b>{ad.title}</b>
              <span className={`pill pill-${ad.status === 'active' ? 'ok' : 'warn'}`}>{ad.status}</span>
            </div>
            <div className="small dim">{ad.body || ad.target_type} · {timeAgo(ad.created_at)}</div>
            <div className="row" style={{ gap: 12 }}>
              <span className="small dim">Показы: {fmtCount(ad.impressions)}</span>
              <span className="small dim">Клики: {fmtCount(ad.clicks)}</span>
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn btn-primary btn-sm" onClick={() => act(ad.id, 'approve')}>Одобрить</button>
              <button className="btn btn-ghost btn-sm" onClick={() => act(ad.id, 'pause')}>Пауза</button>
              <button className="btn btn-ghost btn-sm danger" onClick={() => act(ad.id, 'reject')}>Отклонить</button>
            </div>
          </div>
        ))}
      </div>
      {data && !data.items.length ? <Empty icon="mega" title="Рекламы нет" text="Новые заявки появятся здесь." /> : null}
    </>
  );
}

function ReportsSection({ mode }) {
  const { toast } = useApp();
  const [status, setStatus] = useState(mode === 'moderation' ? 'all' : 'open');
  const [data, setData] = useState(null);
  const [note, setNote] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams({ status });
    if (mode === 'support') params.set('type', 'support');
    ownerApi(`/reports?${params.toString()}`).then(setData).catch((error) => toast(error.message, 'error'));
  }, [status, mode, reloadKey, toast]);

  const resolve = async (id, resolution) => {
    try {
      await ownerApi(`/reports/${id}/resolve`, { method: 'POST', body: { resolution, note, remove_content: resolution === 'resolved' } });
      toast('Жалоба обработана.', 'success');
      setNote('');
      setReloadKey((k) => k + 1);
    } catch (error) { toast(error.message, 'error'); }
  };

  const title = mode === 'support' ? 'Поддержка' : mode === 'moderation' ? 'Модерация' : 'Жалобы';

  return (
    <>
      <SectionHead title={title} sub="Обоснованные жалобы и обращения пользователей" />
      <div className="card filters">
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">Открытые</option>
          <option value="resolved">Решённые</option>
          <option value="rejected">Отклонённые</option>
          <option value="all">Все</option>
        </select>
        <input className="input" placeholder="Комментарий модератора" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn btn-ghost btn-sm" onClick={() => setReloadKey((k) => k + 1)}>Обновить</button>
      </div>
      {!data ? <Spinner /> : null}
      <div className="stack">
        {(data ? data.items : []).map((report) => (
          <div className="card stack" key={report.id}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <b>{report.target_type} #{report.target_id}</b>
              <span className={`pill pill-${report.status === 'open' ? 'warn' : 'ok'}`}>{report.status}</span>
            </div>
            <div className="small">Причина: {report.reason || '—'}</div>
            <div className="small dim">От: {report.reporter_username || report.reporter_id} · {timeAgo(report.created_at)}</div>
            {report.resolution ? <div className="small dim">Решение: {report.resolution}</div> : null}
            {report.status === 'open' ? (
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn btn-primary btn-sm" onClick={() => resolve(report.id, 'resolved')}>Решить и скрыть</button>
                <button className="btn btn-ghost btn-sm" onClick={() => resolve(report.id, 'reject')}>Отклонить</button>
              </div>
            ) : null}
          </div>
        ))}
        {data && !data.items.length ? <Empty icon="flag" title="Обращений нет" text="Новые жалобы появятся здесь." /> : null}
      </div>
    </>
  );
}

/* ----------------------------- безопасность и др. -------------------------- */

function SecuritySection() {
  const { toast } = useApp();
  const [data, setData] = useState(null);
  useEffect(() => { ownerApi('/security').then(setData).catch((error) => toast(error.message, 'error')); }, [toast]);
  if (!data) return <Spinner />;
  return (
    <>
      <SectionHead title="Безопасность" sub="Сессии, 2FA и отказы в доступе" />
      <div className="grid-stats">
        {[['Активные сессии', data.sessions], ['С 2FA', data.twofa_users], ['OWNER', data.owners],
          ['Заблокированные', data.blocked_users], ['Открытые жалобы', data.open_reports]].map(([label, value]) => (
          <div className="card mini-stat" key={label}><span className="small dim">{label}</span><b>{fmtCount(value)}</b></div>
        ))}
      </div>
      <div className="card stack">
        <h2 className="section-title" style={{ margin: 0 }}>Почта и владелец</h2>
        <div className="small">Режим отправки писем: <b>{data.mail_mode}</b></div>
        <div className="small dim">Настроенный владелец: {data.owner_email}</div>
        <div className="small dim">Личные сообщения недоступны для чтения владельцем — только модерация по жалобам.</div>
      </div>
      <h2 className="section-title">Отказы в доступе</h2>
      <div className="card table-wrap">
        <table className="table">
          <thead><tr><th>Действие</th><th>Пользователь</th><th>IP</th><th>Время</th></tr></thead>
          <tbody>
            {(data.denied || []).map((row) => (
              <tr key={row.id}>
                <td className="small">{row.action}</td>
                <td className="small">{row.actor_username || row.actor_id || '—'}</td>
                <td className="small dim">{row.ip || '—'}</td>
                <td className="small dim">{timeAgo(row.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="section-title">Последние сессии</h2>
      <div className="card table-wrap">
        <table className="table">
          <thead><tr><th>Пользователь</th><th>IP</th><th>Создана</th><th>Истекает</th></tr></thead>
          <tbody>
            {(data.recent_sessions || []).map((row) => (
              <tr key={row.id}>
                <td className="small">{row.username || row.user_id}</td>
                <td className="small dim">{row.ip || '—'}</td>
                <td className="small dim">{timeAgo(row.created_at)}</td>
                <td className="small dim">{timeAgo(row.expires_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function AuditSection() {
  const { toast } = useApp();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page) });
    if (q) params.set('q', q);
    ownerApi(`/audit?${params.toString()}`).then(setData).catch((error) => toast(error.message, 'error'));
  }, [q, page, toast]);
  return (
    <>
      <SectionHead title="Журнал действий" sub="Все административные операции фиксируются на сервере" />
      <div className="card filters">
        <input className="input" placeholder="Действие, объект или никнейм" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>
      {!data ? <Spinner /> : null}
      <div className="card table-wrap">
        <table className="table">
          <thead><tr><th>Действие</th><th>Объект</th><th>Автор</th><th>Детали</th><th>Время</th></tr></thead>
          <tbody>
            {(data ? data.items : []).map((row) => (
              <tr key={row.id}>
                <td className="small strong">{row.action}</td>
                <td className="small dim">{row.target_type || '—'} {row.target_id || ''}</td>
                <td className="small">{row.actor_username || row.actor_id || 'система'}</td>
                <td className="small dim" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.meta || '—'}</td>
                <td className="small dim">{timeAgo(row.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data ? <Pager page={data.page} total={data.total} limit={data.limit} onPage={setPage} /> : null}
    </>
  );
}

function SystemSection() {
  const { toast } = useApp();
  const [data, setData] = useState(null);
  const [values, setValues] = useState({});
  useEffect(() => {
    ownerApi('/system').then((res) => {
      setData(res);
      const map = {};
      (res.settings || []).forEach((row) => { map[row.key] = row.value; });
      setValues(map);
    }).catch((error) => toast(error.message, 'error'));
  }, [toast]);

  const save = async (key) => {
    try {
      await ownerApi('/system', { method: 'POST', body: { key, value: values[key] } });
      toast('Параметр сохранён.', 'success');
    } catch (error) { toast(error.message, 'error'); }
  };

  if (!data) return <Spinner />;
  return (
    <>
      <SectionHead title="Настройки системы" sub="Только разрешённые сервером параметры" />
      <div className="card stack">
        {(data.whitelist || []).map((key) => (
          <div className="row" key={key} style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <b>{key}</b>
              <div className="small dim">Текущее: {String(values[key] ?? '—')}</div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <input className="input input-sm" style={{ maxWidth: 200 }} value={values[key] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />
              <button className="btn btn-primary btn-sm" onClick={() => save(key)}>Сохранить</button>
            </div>
          </div>
        ))}
      </div>
      <div className="card small dim">
        SMTP: {data.env.smtp} · Node {data.env.node} · Владелец: {data.owner_email}
      </div>
    </>
  );
}

function BackupsSection() {
  const { toast } = useApp();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const load = useCallback(() => { ownerApi('/backups').then(setData).catch((error) => toast(error.message, 'error')); }, [toast]);
  useEffect(load, [load]);

  const create = async () => {
    setBusy(true);
    try {
      const res = await ownerApi('/backups', { method: 'POST' });
      setData({ backups: res.backups });
      toast('Резервная копия создана.', 'success');
    } catch (error) { toast(error.message, 'error'); } finally { setBusy(false); }
  };

  const restore = async (name) => {
    if (!window.confirm(`Восстановить базу из ${name}? Текущее состояние будет заменено.`)) return;
    try {
      await ownerApi(`/backups/${encodeURIComponent(name)}/restore`, { method: 'POST' });
      toast('База восстановлена.', 'success');
      load();
    } catch (error) { toast(error.message, 'error'); }
  };

  const onUpload = async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (!window.confirm(`Восстановить базу из файла ${file.name}? Текущие данные будут заменены.`)) return;
    setUploading(true);
    try {
      const res = await uploadBackup(file);
      setData({ backups: res.backups });
      toast('База восстановлена из файла.', 'success');
    } catch (error) { toast(error.message, 'error'); } finally { setUploading(false); }
  };

  return (
    <>
      <SectionHead title="Резервные копии" sub="Сохранение и восстановление базы данных">
        <a className="btn btn-ghost btn-sm" href="/api/owner/backups/current/download" download>
          <Icon name="disk" size={14} /> Скачать базу
        </a>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={create}>Создать копию</button>
      </SectionHead>
      {!data ? <Spinner /> : null}
      <div className="stack">
        {(data ? data.backups : []).map((backup) => (
          <div className="card row" key={backup.name} style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <b>{backup.name}</b>
              <div className="small dim">{(backup.size / 1024).toFixed(0)} КБ · {timeAgo(backup.created_at)}</div>
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <a className="btn btn-ghost btn-sm" href={`/api/owner/backups/${encodeURIComponent(backup.name)}/download`} download>Скачать</a>
              <button className="btn btn-ghost btn-sm" onClick={() => restore(backup.name)}>Восстановить</button>
            </div>
          </div>
        ))}
        <div className="card">
          <b>Восстановить из файла</b>
          <p className="small dim" style={{ margin: '4px 0 10px' }}>
            Загрузите ранее скачанную копию .sqlite — база вернётся к состоянию на момент копии. Перед этим сделайте свежую копию.
          </p>
          <label className="btn btn-ghost btn-sm" style={{ display: 'inline-flex', cursor: uploading ? 'default' : 'pointer', opacity: uploading ? 0.6 : 1 }}>
            {uploading ? 'Загружаем…' : 'Выбрать файл .sqlite'}
            <input type="file" accept=".sqlite,application/octet-stream" style={{ display: 'none' }} onChange={onUpload} disabled={uploading} />
          </label>
        </div>
        {data && !data.backups.length ? <Empty icon="disk" title="Копий пока нет" text="Создайте первую резервную копию базы." /> : null}
      </div>
    </>
  );
}

function AnalyticsSection() {
  const { toast } = useApp();
  const [data, setData] = useState(null);
  useEffect(() => { ownerApi('/analytics').then(setData).catch((error) => toast(error.message, 'error')); }, [toast]);
  if (!data) return <Spinner />;
  const max = Math.max(1, ...data.series.map((row) => Math.max(row.users, row.videos, row.posts, row.messages)));
  return (
    <>
      <SectionHead title="Статистика платформы" sub="14 дней активности" />
      <div className="card chart">
        {data.series.map((row) => (
          <div className="chart-col" key={row.date} title={`${row.date}: +${row.users} польз., ${row.videos} видео, ${row.posts} постов, ${row.messages} сообщ.`}>
            <div className="bars">
              <span className="bar bar-users" style={{ height: `${(row.users / max) * 100}%` }} />
              <span className="bar bar-videos" style={{ height: `${(row.videos / max) * 100}%` }} />
              <span className="bar bar-posts" style={{ height: `${(row.posts / max) * 100}%` }} />
            </div>
            <span className="chart-label">{row.date.slice(5)}</span>
          </div>
        ))}
      </div>
      <div className="row small dim" style={{ gap: 14 }}>
        <span><i className="dot dot-users" /> пользователи</span>
        <span><i className="dot dot-videos" /> видео</span>
        <span><i className="dot dot-posts" /> публикации</span>
      </div>
      <h2 className="section-title">Топ авторов</h2>
      <div className="card table-wrap">
        <table className="table">
          <thead><tr><th>Автор</th><th>Подписчики</th><th>Видео</th><th>Очки</th></tr></thead>
          <tbody>
            {data.topCreators.map((row) => (
              <tr key={row.id}>
                <td><Link to={`/u/${row.username}`}>{row.username}</Link></td>
                <td>{fmtCount(row.followers)}</td>
                <td>{fmtCount(row.videos)}</td>
                <td>{fmtCount(row.points)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="section-title">Реклама</h2>
      <div className="card table-wrap">
        <table className="table">
          <thead><tr><th>Кампания</th><th>Статус</th><th>Показы</th><th>Клики</th></tr></thead>
          <tbody>
            {data.ads.map((row) => (
              <tr key={row.id}>
                <td>{row.title}</td>
                <td className="small dim">{row.status}</td>
                <td>{fmtCount(row.impressions)}</td>
                <td>{fmtCount(row.clicks)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function CatalogSection() {
  const { toast } = useApp();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page) });
    if (q) params.set('q', q);
    if (category) params.set('category', category);
    ownerApi(`/catalog?${params.toString()}`).then(setData).catch((error) => toast(error.message, 'error'));
  }, [q, category, page, toast]);

  const execute = async (op) => {
    try {
      await ownerApi(`/operations/${encodeURIComponent(op.id)}/execute`, { method: 'POST' });
      toast(`Операция выполнена: ${op.title}`, 'success');
    } catch (error) { toast(error.message, 'error'); }
  };

  return (
    <>
      <SectionHead title="Каталог операций" sub={data ? `${fmtCount(data.all_total)} реальных операций по категориям` : 'Загрузка…'} />
      <div className="card filters">
        <input className="input" placeholder="Поиск операции" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="input" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
          <option value="">Все категории</option>
          {Object.keys(data ? data.categories : {}).map((key) => <option key={key} value={key}>{key}</option>)}
        </select>
      </div>
      {!data ? <Spinner /> : null}
      <div className="grid-cards">
        {(data ? data.items : []).map((op) => (
          <div className="card op-card" key={op.id}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b>{op.title}</b>
              <span className="chip">{op.category}</span>
            </div>
            <div className="small dim">{op.id}</div>
            <button className="btn btn-ghost btn-sm" onClick={() => execute(op)}>Выполнить</button>
          </div>
        ))}
      </div>
      {data ? <Pager page={data.page} total={data.total} limit={data.limit} onPage={setPage} /> : null}
    </>
  );
}

function PointsSection({ onGo }) {
  return <UsersSection title="Очки и достижения" sub="Сортировка по очкам и начисление вручную" preset={{}} onGo={onGo} />;
}

/* --------------------------------- панель --------------------------------- */

export default function OwnerPanel() {
  const { user, canPanel, loading } = useApp();
  const [params, setParams] = useSearchParams();
  const section = params.get('section') || 'stats';
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(null);

  const go = useCallback((key) => {
    const next = new URLSearchParams(params);
    next.set('section', key);
    setParams(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [params, setParams]);

  useEffect(() => {
    if (!canPanel) return;
    api('/owner/overview').then(setOverview).catch((err) => setError(err.message));
  }, [canPanel]);

  if (loading) return <Spinner label="Проверяем права владельца…" />;

  if (!user || !canPanel) {
    return (
      <Empty icon="lock" title="OWNER PANEL закрыта" text="Доступ к панели проверяется на сервере и доступен только владельцу платформы.">
        <Link to="/" className="btn btn-ghost btn-sm">На главную</Link>
      </Empty>
    );
  }

  const sections = overview ? overview.sections || [] : [];
  const active = sections.find((item) => item.key === section);

  const content = () => {
    switch (section) {
      case 'stats': return overview ? <StatsSection overview={overview} onGo={go} /> : <Spinner />;
      case 'users': return <UsersSection title="Пользователи" sub="Поиск, роли, значки и массовые действия" onGo={go} />;
      case 'accounts': return <UsersSection title="Аккаунты" sub="Статусы, подтверждение почты и блокировки" onGo={go} />;
      case 'bloggers': return <UsersSection title="Блогеры" sub="Управление ролью блогера" preset={{ role: 'blogger' }} onGo={go} />;
      case 'popular': return <UsersSection title="Популярные блогеры" sub="Фиолетовая галочка и статус" preset={{ role: 'popular_blogger' }} onGo={go} />;
      case 'badges': return <UsersSection title="Галочки" sub="Выдача и снятие значков" onGo={go} />;
      case 'roles': return <RolesSection onGo={go} />;
      case 'videos': return <ContentSection type="videos" title="Видео" />;
      case 'shorts': return <ContentSection type="shorts" title="Shorts" />;
      case 'posts': return <ContentSection type="posts" title="Публикации" />;
      case 'comments': return <ContentSection type="comments" title="Комментарии" />;
      case 'channels': return <ContentSection type="channels" title="Каналы" />;
      case 'news': return <ContentSection type="news" title="Новости" />;
      case 'music': return <ContentSection type="music" title="Музыкальная библиотека" />;
      case 'ads': return <AdsSection />;
      case 'announcements': return <AnnouncementsSection />;
      case 'points': return <PointsSection onGo={go} />;
      case 'reports': return <ReportsSection mode="reports" />;
      case 'moderation': return <ReportsSection mode="moderation" />;
      case 'support': return <ReportsSection mode="support" />;
      case 'security': return <SecuritySection />;
      case 'audit': return <AuditSection />;
      case 'system': return <SystemSection />;
      case 'backups': return <BackupsSection />;
      case 'analytics': return <AnalyticsSection />;
      case 'catalog': return <CatalogSection />;
      default: return overview ? <StatsSection overview={overview} onGo={go} /> : <Spinner />;
    }
  };

  return (
    <div className="panel">
      <aside className="panel-nav">
        <div className="panel-brand">
          <Icon name="shield" size={18} />
          <div>
            <b>OWNER PANEL</b>
            <div className="small dim">VEXO SOCIAL</div>
          </div>
        </div>
        <div className="panel-links">
          {sections.map((item) => (
            <button key={item.key} className={`panel-link ${item.key === section ? 'active' : ''}`} onClick={() => go(item.key)}>
              <span>{item.icon}</span>
              <span className="grow">{item.title}</span>
              {item.count != null ? <span className="small dim">{fmtCount(item.count)}</span> : null}
            </button>
          ))}
        </div>
      </aside>

      <div className="panel-main">
        <div className="panel-top">
          <Link to="/settings" className="btn btn-ghost btn-sm"><Icon name="arrowLeft" size={15} /> Настройки</Link>
          <Link to="/" className="btn btn-ghost btn-sm"><Icon name="home" size={15} /> Главная</Link>
          <span className="grow" />
          <span className="small dim">{active ? active.title : 'Панель'}</span>
        </div>
        {error ? <div className="card danger-text">{error}</div> : null}
        {content()}
      </div>
    </div>
  );
}
