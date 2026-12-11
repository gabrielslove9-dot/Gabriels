import React, { useEffect, useRef, useState } from 'react';

/* --------------------------------- иконки -------------------------------- */
const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  compass: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm3.5-13.5-2 5-5 2 2-5z',
  flame: 'M12 2c1 4-3 5-3 9a3 3 0 0 0 6 0c0-1 0-2-1-3 3 2 5 4 5 7a7 7 0 1 1-14 0c0-4 4-6 7-13Z',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M13.7 21a2 2 0 0 1-3.4 0',
  bookmark: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
  plus: 'M12 5v14M5 12h14',
  video: 'M15 10.5 21 7v10l-6-3.5M3 6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  shorts: 'M8 3h8a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm3 6 5 3-5 3z',
  channel: 'M4 9a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm4 2v2m8-2v2M2 12h1m18 0h1',
  news: 'M4 5a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v14H6a2 2 0 0 1-2-2zm3 3h7M7 12h7M7 16h4m7-9h2a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2h-1',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12Z',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8-3a8 8 0 0 1-.2 1.7l2 1.5-2 3.4-2.3-.9a8 8 0 0 1-2.9 1.7L14 22h-4l-.6-2.6a8 8 0 0 1-2.9-1.7l-2.3.9-2-3.4 2-1.5A8 8 0 0 1 4 12c0-.6.1-1.2.2-1.7l-2-1.5 2-3.4 2.3.9a8 8 0 0 1 2.9-1.7L10 2h4l.6 2.6a8 8 0 0 1 2.9 1.7l2.3-.9 2 3.4-2 1.5c.1.5.2 1.1.2 1.7Z',
  crown: 'M3 7l4 4 5-6 5 6 4-4v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  user: 'M20 21a8 8 0 1 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z',
  check: 'M20 6 9 17l-5-5',
  heart: 'M12 21s-8-4.6-8-10.2A4.8 4.8 0 0 1 12 7a4.8 4.8 0 0 1 8 3.8C20 16.4 12 21 12 21Z',
  message: 'M21 11.5a8.4 8.4 0 0 1-8.5 8.5 9 9 0 0 1-4-1L3 21l1.9-5a8.4 8.4 0 0 1-1-4A8.5 8.5 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5Z',
  repeat: 'M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4m14-3v2a4 4 0 0 1-4 4H3',
  share: 'M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13',
  more: 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm0-6a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm0 12a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
  play: 'M6 4l14 8-14 8z',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  image: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm4 10 3.5-4 2.5 3 3-4 4 5M8 8.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
  music: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3m10-5h3v2a3 3 0 0 1-3 3',
  chart: 'M3 21h18M7 17V9m5 8V4m5 13v-6',
  trash: 'M3 6h18M8 6V4h8v2m-9 0 1 15h8l1-15',
  ban: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM5 5l14 14',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  back: 'M19 12H5m7-7-7 7 7 7',
  close: 'M18 6 6 18M6 6l12 12',
  star: 'M12 3l2.7 5.6 6.3.9-4.5 4.3 1.1 6.2L12 17.8 6.4 20l1.1-6.2L3 9.5l6.3-.9z',
  gift: 'M20 12v9H4v-9M2 7h20v5H2zM12 22V7M12 7c-3 0-4-1.5-4-3a2 2 0 0 1 4 0Zm0 0c3 0 4-1.5 4-3a2 2 0 0 0-4 0Z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  mail: 'M3 6h18v12H3zM3 6l9 7 9-7',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  fire: 'M12 22c4 0 7-2.7 7-7 0-5-4-7-4-11-3 2-4 5-4 7-1-1-2-2-2-4-2 2-4 5-4 8 0 4.3 3 7 7 7Z',
  megaphone: 'M3 11v2a1 1 0 0 0 1 1h2l5 5V5L6 10H4a1 1 0 0 0-1 1Zm13-5a8 8 0 0 1 0 12M19 3a12 12 0 0 1 0 18',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-14v5l3 2',
  grid: 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z',
  layers: 'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1m-2 8a5 5 0 0 1-7 0 5 5 0 0 1 0-7l3-3a5 5 0 0 1 7 0',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm0 0v6h6',
  database: 'M12 8c5 0 9-1.3 9-3s-4-3-9-3-9 1.3-9 3 4 3 9 3Zm9-3v14c0 1.7-4 3-9 3s-9-1.3-9-3V5m18 7c0 1.7-4 3-9 3s-9-1.3-9-3',
  key: 'M15 7a4 4 0 1 1-3.5 6L9 15.5V18H6.5v2.5H3V17l8-8a4 4 0 0 1 4-2Z',
  broadcast: 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8.5 8.5a5 5 0 0 0 0 7m7-7a5 5 0 0 1 0 7M5.5 5.5a9 9 0 0 0 0 13m13-13a9 9 0 0 1 0 13',
  flag: 'M5 21V4m0 1h9l-1.5 4L14 13H5',
};

export function Icon({ name, size = 20, filled = false, strokeWidth = 1.9, ...rest }) {
  const d = PATHS[name] || PATHS.grid;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d={d} />
    </svg>
  );
}

/* -------------------------------- формат --------------------------------- */
export function fmtCount(n) {
  const v = Number(n) || 0;
  if (v < 1000) return String(v);
  if (v < 1_000_000) return `${(v / 1000).toFixed(v < 10_000 ? 1 : 0).replace('.', ',')} тыс.`;
  return `${(v / 1_000_000).toFixed(1).replace('.', ',')} млн`;
}

export function timeAgo(ts) {
  if (!ts) return '';
  const diff = Math.max(0, Date.now() - Number(ts));
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} дн назад`;
  return new Date(Number(ts)).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtDate(ts) {
  if (!ts) return '—';
  return new Date(Number(ts)).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/* -------------------------------- элементы ------------------------------- */
export function Avatar({ user, size = 40, className = '', ring = false }) {
  const src = user?.avatar_url;
  const letter = (user?.username || '?').slice(0, 1);
  const style = { width: size, height: size, fontSize: Math.max(12, size * 0.4) };
  if (src) {
    return <img className={`avatar ${ring ? 'avatar-ring' : ''} ${className}`} style={style} src={src} alt={user?.username || ''} loading="lazy" />;
  }
  return (
    <div className={`avatar avatar-fallback ${ring ? 'avatar-ring' : ''} ${className}`} style={style} aria-hidden="true">
      {letter}
    </div>
  );
}

const BADGE_ICONS = {
  blue: <path d="m12 2 2.4 2.1 3.2-.4 1 3 2.8 1.6-1 3 1 3-2.8 1.6-1 3-3.2-.4L12 22l-2.4-2.1-3.2.4-1-3L2.6 15.7l1-3-1-3 2.8-1.6 1-3 3.2.4Z" />,
  purple: <path d="m12 2 2.4 2.1 3.2-.4 1 3 2.8 1.6-1 3 1 3-2.8 1.6-1 3-3.2-.4L12 22l-2.4-2.1-3.2.4-1-3L2.6 15.7l1-3-1-3 2.8-1.6 1-3 3.2.4Z" />,
  gold: <path d="m12 2 2.4 2.1 3.2-.4 1 3 2.8 1.6-1 3 1 3-2.8 1.6-1 3-3.2-.4L12 22l-2.4-2.1-3.2.4-1-3L2.6 15.7l1-3-1-3 2.8-1.6 1-3 3.2.4Z" />,
};

/** Отрисовка значков и галочек, выданных сервером. */
export function Badges({ badges = [], size = 15 }) {
  if (!badges || !badges.length) return null;
  return (
    <span className="row" style={{ gap: 4 }} title={badges.map((b) => b.label || b.type).join(' · ')}>
      {badges.map((badge, i) => {
        const color = badge.color || '#a855f7';
        if (BADGE_ICONS[badge.type]) {
          return (
            <svg key={`${badge.type}-${i}`} width={size} height={size} viewBox="0 0 24 24" fill={color} stroke="rgba(0,0,0,0.25)" strokeWidth="0.8" className="badge-svg" style={{ color }}>
              {BADGE_ICONS[badge.type]}
              <path d="m8 12 2.6 2.6L16.5 9" fill="none" stroke="#0b0714" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          );
        }
        if (badge.type === 'owner') {
          return <span key={`${badge.type}-${i}`} className="owner-mark">OWNER</span>;
        }
        return (
          <span key={`${badge.type}-${i}`} className="role-tag" style={{ color, background: `${color}22`, border: `1px solid ${color}66` }}>
            {(badge.label || badge.type).slice(0, 12)}
          </span>
        );
      })}
    </span>
  );
}

export function RoleTags({ roles = [], max = 3 }) {
  const list = (roles || []).filter((r) => r && r.key !== 'user').slice(0, max);
  if (!list.length) return null;
  return (
    <span className="pill-list">
      {list.map((r) => (
        <span key={r.id || r.key} className="role-tag" style={{ color: r.color || '#c4b5fd', background: `${r.color || '#8b5cf6'}1f`, border: `1px solid ${r.color || '#8b5cf6'}55` }}>
          {r.name || r.key}
        </span>
      ))}
    </span>
  );
}

/** Метка роли/статуса рядом с именем: OWNER, выданная роль или «Пользователь». */
export function RoleLabel({ user }) {
  if (!user) return null;
  if (user.is_owner) {
    return <span className="role-tag role-tag-owner">OWNER</span>;
  }
  const roles = (user.roles || [])
    .filter((r) => r && (r.slug || r.key) !== 'user')
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
  const top = roles[0];
  if (top) {
    const color = top.color || '#a855f7';
    return (
      <span className="role-tag" style={{ color, background: `${color}22`, border: `1px solid ${color}66` }}>
        {top.name || top.slug || top.key}
      </span>
    );
  }
  return <span className="role-tag role-tag-plain">Пользователь</span>;
}

export function Spinner({ label }) {
  return (
    <div className="loading-block">
      <div className="spinner" />
      {label ? <div className="dim small mt-8">{label}</div> : null}
    </div>
  );
}

export function Empty({ icon = 'grid', title, text, action }) {
  return (
    <div className="empty">
      <div className="icon"><Icon name={icon} size={34} /></div>
      <h3>{title}</h3>
      {text ? <div className="small">{text}</div> : null}
      {action ? <div className="mt-16">{action}</div> : null}
    </div>
  );
}

export function Modal({ open, title, children, onClose, footer, wide = false }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><Icon name="close" size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function useLoad(loader, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const alive = useRef(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    alive.current = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve()
      .then(loader)
      .then((data) => { if (alive.current) setState({ data, loading: false, error: null }); })
      .catch((error) => { if (alive.current) setState({ data: null, loading: false, error }); });
    return () => { alive.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  return { ...state, reload: () => setTick((t) => t + 1) };
}

export function TextareaAuto({ value, onChange, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.style.height = 'auto';
      ref.current.style.height = `${Math.min(160, ref.current.scrollHeight)}px`;
    }
  }, [value]);
  return <textarea ref={ref} value={value} onChange={onChange} {...rest} />;
}
