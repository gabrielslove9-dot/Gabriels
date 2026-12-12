import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../store';
import { api } from '../api';
import { Avatar, Badges, Icon } from './ui';
import { CreateModal } from './Content';

const MAIN_NAV = [
  { to: '/', label: 'Главная', icon: 'home', end: true },
  { to: '/?tab=recommend', label: 'Рекомендации', icon: 'compass', key: 'recommend' },
  { to: '/?tab=popular', label: 'Популярное', icon: 'flame', key: 'popular' },
  { to: '/?tab=following', label: 'Подписки', icon: 'users', key: 'following' },
];

const MEDIA_NAV = [
  { to: '/shorts', label: 'SHORTS', icon: 'shorts' },
  { to: '/videos', label: 'Длинные видео', icon: 'video' },
  { to: '/channels', label: 'Каналы', icon: 'channel' },
  { to: '/stream', label: 'Стрим', icon: 'broadcast' },
  { to: '/news', label: 'Новости', icon: 'news' },
];

const SOCIAL_NAV = [
  { to: '/chats', label: 'Чаты и группы', icon: 'chat' },
  { to: '/messages', label: 'Личные сообщения', icon: 'lock' },
  { to: '/streams', label: 'Трансляции', icon: 'broadcast' },
  { to: '/my-streams', label: 'Мои трансляции', icon: 'video' },
  { to: '/reports', label: 'Жалобы', icon: 'flag' },
  { to: '/history', label: 'История просмотров', icon: 'clock' },
  { to: '/rules', label: 'Правила', icon: 'file' },
  { to: '/rewards', label: 'Очки и награды', icon: 'trophy' },
  { to: '/search', label: 'Поиск', icon: 'search' },
  { to: '/studio', label: 'Студия', icon: 'upload' },
];

function useNotifCount() {
  const [count, setCount] = useState(0);
  const { user } = useApp();
  useEffect(() => {
    if (!user) { setCount(0); return undefined; }
    let alive = true;
    const load = () => api('/notifications').then((d) => { if (alive) setCount(d.unread || 0); }).catch(() => {});
    load();
    const timer = setInterval(load, 45000);
    return () => { alive = false; clearInterval(timer); };
  }, [user]);
  return count;
}

export default function Layout() {
  const { user, logout, canSettings, canNetwork, isOwner, toast } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const unread = useNotifCount();
  const menuRef = useRef(null);

  const tab = new URLSearchParams(location.search).get('tab');

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onClick = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const submitSearch = useCallback((e) => {
    e.preventDefault();
    const q = query.trim();
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
  }, [navigate, query]);

  const onLogout = async () => {
    await logout();
    navigate('/auth');
  };

  const isActive = (item) => {
    if (item.key) return location.pathname === '/' && tab === item.key;
    if (item.to === '/') return location.pathname === '/' && (!tab || tab === 'home');
    return location.pathname.startsWith(item.to);
  };

  const NavItem = ({ item, ownerStyle = false }) => (
    <NavLink to={item.to} className={`nav-item ${isActive(item) ? 'active' : ''} ${ownerStyle ? 'owner-only' : ''}`}>
      <Icon name={item.icon} size={20} />
      <span>{item.label}</span>
      {item.badge ? <span className="badge-count">{item.badge}</span> : null}
    </NavLink>
  );

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="VEXO SOCIAL — на главную">
          <span className="brand-mark">V</span>
          <span>VEXO<small>SOCIAL</small></span>
        </Link>

        <form className="topbar-search" onSubmit={submitSearch} role="search">
          <span className="search-icon"><Icon name="search" size={17} /></span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск людей, видео, новостей и тегов"
            aria-label="Поиск по VEXO"
          />
          <span className="search-hint">Enter</span>
        </form>

        <div className="topbar-actions">
          <button className="icon-btn" onClick={() => setCreateOpen(true)} title="Создать публикацию" aria-label="Создать публикацию">
            <Icon name="plus" size={20} />
          </button>
          <button className="icon-btn" onClick={() => navigate('/notifications')} title="Уведомления" aria-label="Уведомления">
            <Icon name="bell" size={19} />
            {unread > 0 ? <span className="dot" /> : null}
          </button>
          {user ? (
            <div style={{ position: 'relative' }} ref={menuRef}>
              <button
                onClick={() => setMenuOpen((v) => !v)}
                style={{ background: 'transparent', border: 0, padding: 0, display: 'flex' }}
                aria-label="Меню профиля"
              >
                <Avatar user={user} size={38} ring />
              </button>
              {menuOpen ? (
                <div
                  className="card"
                  style={{ position: 'absolute', right: 0, top: 48, width: 250, padding: 10, zIndex: 60 }}
                >
                  <Link to={`/u/${user.username}`} className="row" style={{ padding: 8, borderRadius: 10 }}>
                    <Avatar user={user} size={36} />
                    <div className="grow">
                      <div className="row" style={{ gap: 4, fontWeight: 700 }}>
                        {user.username} <Badges badges={user.badges} size={13} />
                      </div>
                      <div className="small dim">Уровень {user.level} · {user.points || 0} очков</div>
                    </div>
                  </Link>
                  <div className="divider" />
                  <Link to={`/u/${user.username}`} className="nav-item" style={{ padding: '8px 10px' }}><Icon name="user" size={17} />Мой профиль</Link>
                  <Link to="/studio" className="nav-item" style={{ padding: '8px 10px' }}><Icon name="upload" size={17} />Студия</Link>
                  <Link to="/rewards" className="nav-item" style={{ padding: '8px 10px' }}><Icon name="trophy" size={17} />Награды</Link>
                  {canSettings || canNetwork ? (
                    <Link to="/settings" className="nav-item owner-only" style={{ padding: '8px 10px' }}>
                      <Icon name="crown" size={17} />Настройки {isOwner ? 'OWNER' : ''}
                    </Link>
                  ) : null}
                  <div className="divider" />
                  <button className="nav-item" style={{ width: '100%', border: 0, background: 'transparent', padding: '8px 10px' }} onClick={onLogout}>
                    <Icon name="logout" size={17} />Выйти
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <Link to="/auth" className="btn btn-primary btn-sm">Войти</Link>
          )}
        </div>
      </header>

      <div className="shell">
        <aside className="sidebar">
          <div className="nav-section">Лента</div>
          {MAIN_NAV.map((item) => <NavItem key={item.to} item={item} />)}

          <div className="nav-section">Медиа</div>
          {MEDIA_NAV.map((item) => <NavItem key={item.to} item={item} />)}

          <div className="nav-section">Общение</div>
          {SOCIAL_NAV.map((item) => <NavItem key={item.to} item={item} />)}

          {canSettings || canNetwork ? (
            <>
              <div className="nav-section">Владелец</div>
              <NavItem item={{ to: '/settings', label: 'Настройки', icon: 'crown' }} ownerStyle />
              <NavItem item={{ to: '/owner-center', label: 'OWNER CENTER', icon: 'shield' }} ownerStyle />
            </>
          ) : null}

          <div className="card" style={{ padding: 14, marginTop: 22 }}>
            <div className="row" style={{ gap: 8, fontWeight: 800, fontSize: 13 }}>
              <Icon name="shield" size={16} /> Приватность
            </div>
            <p className="small dim" style={{ margin: '8px 0 0', lineHeight: 1.5 }}>
              Личные сообщения доступны только участникам диалога. Модерация — по обоснованным жалобам.
            </p>
          </div>
        </aside>

        <main className="main">
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Основная навигация">
        <NavLink to="/" end className={({ isActive: a }) => (a && (!tab || tab === 'home') ? 'active' : '')}>
          <Icon name="home" size={21} /><span>Главная</span>
        </NavLink>
        <NavLink to="/shorts" className={({ isActive: a }) => (a ? 'active' : '')}>
          <Icon name="shorts" size={21} /><span>Shorts</span>
        </NavLink>
        <button type="button" onClick={() => setCreateOpen(true)} style={{ background: 'transparent', border: 0, color: 'var(--muted)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, flex: 1, maxWidth: 84, fontSize: 9.5, fontWeight: 700, padding: '5px 2px' }}>
          <span style={{ width: 34, height: 26, borderRadius: 9, background: 'var(--grad)', display: 'grid', placeItems: 'center', color: '#fff' }}>
            <Icon name="plus" size={17} />
          </span>
          <span>Создать</span>
        </button>
        <NavLink to="/chats" className={({ isActive: a }) => (a ? 'active' : '')}>
          <Icon name="chat" size={21} /><span>Чаты</span>
        </NavLink>
        <NavLink to="/messages" className={({ isActive: a }) => (a ? 'active' : '')}>
          <Icon name="lock" size={21} /><span>Личные</span>
        </NavLink>
        <NavLink to="/channels" className={({ isActive: a }) => (a ? 'active' : '')}>
          <Icon name="channel" size={21} /><span>Каналы</span>
        </NavLink>
        <NavLink to="/stream" className={({ isActive: a }) => (a ? 'active' : '')}>
          <Icon name="broadcast" size={21} /><span>Стрим</span>
        </NavLink>
        {canSettings || canNetwork ? (
          <NavLink to="/settings" className={({ isActive: a }) => (a ? 'active owner-only' : 'owner-only')}>
            <Icon name="crown" size={21} /><span>Настройки</span>
          </NavLink>
        ) : null}
      </nav>

      <CreateModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => { setCreateOpen(false); toast('Опубликовано!', 'success'); navigate('/'); }}
      />
    </div>
  );
}
