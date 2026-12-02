import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Avatar, Empty, Icon, Modal, Spinner, fmtCount } from '../components/ui';

export default function Settings() {
  const { user, canSettings, canPanel, toast, logout, refresh, loading } = useApp();
  const navigate = useNavigate();
  const [overview, setOverview] = useState(null);
  const [denied, setDenied] = useState(false);
  const [twofa, setTwofa] = useState({ open: false, secret: '', code: '', enabled: false, step: 'setup' });
  const [delOpen, setDelOpen] = useState(false);
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (!user) return;
    api('/owner/overview')
      .then((data) => { setOverview(data); setDenied(false); })
      .catch((error) => { if (error.status === 403) setDenied(true); });
  }, [user]);

  useEffect(() => { if (user) setTwofa((t) => ({ ...t, enabled: Boolean(user.totp_enabled) })); }, [user]);

  if (loading) return <Spinner label="Проверяем доступ…" />;

  if (!user) {
    return (
      <Empty icon="lock" title="Требуется вход" text="Этот раздел доступен только владельцу VEXO SOCIAL.">
        <Link to="/auth" className="btn btn-primary btn-sm">Войти</Link>
      </Empty>
    );
  }

  if (denied && !canSettings) {
    return (
      <Empty icon="shield" title="Доступ закрыт" text="Раздел «Настройки» доступен только владельцу платформы или пользователю с отдельным разрешением. Проверка выполняется на сервере.">
        <Link to="/" className="btn btn-ghost btn-sm">На главную</Link>
      </Empty>
    );
  }

  const startTwofa = async () => {
    try {
      const data = await api('/auth/2fa/setup', { method: 'POST' });
      setTwofa({ open: true, secret: data.secret || data.base32 || '', code: '', enabled: false, step: 'setup', otpauth: data.otpauth || data.url || '' });
    } catch (e) { toast(e.message, 'error'); }
  };

  const enableTwofa = async () => {
    try {
      await api('/auth/2fa/enable', { method: 'POST', body: { code: twofa.code } });
      toast('Двухфакторная защита включена.', 'success');
      setTwofa((t) => ({ ...t, open: false, enabled: true }));
      await refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  const disableTwofa = async () => {
    try {
      await api('/auth/2fa/disable', { method: 'POST', body: { code: twofa.code } });
      toast('Двухфакторная защита отключена.', 'info');
      setTwofa((t) => ({ ...t, open: false, enabled: false }));
      await refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  const deleteAccount = async () => {
    try {
      await api('/users/me', { method: 'DELETE', body: { password } });
      toast('Аккаунт удалён.', 'info');
      await logout();
      navigate('/');
    } catch (e) { toast(e.message, 'error'); }
  };

  const stats = overview ? overview.stats : {};

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Настройки</h1>
          <p className="page-sub">Экран владельца VEXO SOCIAL</p>
        </div>
        <Link to="/" className="btn btn-ghost btn-sm"><Icon name="home" size={15} /> На главную</Link>
      </div>

      <div className="card owner-entry">
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <Avatar user={user} size={56} ring />
          <div className="grow">
            <div className="row" style={{ gap: 8 }}>
              <b>{user.username}</b>
              {user.is_owner ? <span className="tag tag-owner">OWNER</span> : null}
            </div>
            <div className="small dim">{user.email}</div>
          </div>
          <Link to={`/u/${user.username}`} className="btn btn-ghost btn-sm">Мой профиль</Link>
        </div>

        {canPanel ? (
          <Link to="/owner" className="btn btn-owner btn-block">
            <Icon name="shield" size={18} /> OWNER PANEL
          </Link>
        ) : (
          <p className="small dim" style={{ marginTop: 12 }}>Панель управления доступна владельцу платформы.</p>
        )}
      </div>

      {overview ? (
        <div className="grid-stats">
          <div className="card mini-stat"><span className="small dim">Пользователи</span><b>{fmtCount(stats.users)}</b></div>
          <div className="card mini-stat"><span className="small dim">Видео</span><b>{fmtCount(stats.videos)}</b></div>
          <div className="card mini-stat"><span className="small dim">Публикации</span><b>{fmtCount(stats.posts)}</b></div>
          <div className="card mini-stat"><span className="small dim">Жалобы</span><b>{fmtCount(stats.open_reports)}</b></div>
        </div>
      ) : null}

      <section className="card stack">
        <h2 className="section-title" style={{ margin: 0 }}>Безопасность</h2>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <b>Двухфакторная защита</b>
            <p className="small dim" style={{ margin: '2px 0 0' }}>
              {twofa.enabled ? 'Включена — при входе требуется код из приложения.' : 'Рекомендуется для владельца платформы.'}
            </p>
          </div>
          {twofa.enabled
            ? <button className="btn btn-ghost btn-sm" onClick={() => setTwofa((t) => ({ ...t, open: true, code: '' }))}>Отключить</button>
            : <button className="btn btn-primary btn-sm" onClick={startTwofa}>Включить 2FA</button>}
        </div>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <b>Журнал действий</b>
            <p className="small dim" style={{ margin: '2px 0 0' }}>Все изменения ролей и модерации записываются сервером.</p>
          </div>
          {canPanel ? <Link to="/owner?section=audit" className="btn btn-ghost btn-sm">Открыть</Link> : null}
        </div>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <b>Выйти на всех устройствах</b>
            <p className="small dim" style={{ margin: '2px 0 0' }}>Завершает все активные сессии аккаунта.</p>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={async () => {
            try { await api('/auth/logout', { method: 'POST', body: { all: true } }); await logout(); } catch (e) { toast(e.message, 'error'); }
          }}>Завершить сессии</button>
        </div>
      </section>

      <section className="card stack">
        <h2 className="section-title" style={{ margin: 0 }}>Аккаунт</h2>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <b>Частота рекламы</b>
            <p className="small dim" style={{ margin: '2px 0 0' }}>Сколько рекламных материалов показывать в час.</p>
          </div>
          <input
            className="input"
            style={{ width: 90 }}
            type="number"
            min={0}
            max={10}
            defaultValue={user.ads_per_hour || 0}
            onBlur={async (e) => {
              try { await api('/users/me', { method: 'PATCH', body: { ads_per_hour: Number(e.target.value) } }); await refresh(); toast('Сохранено.', 'success'); } catch (err) { toast(err.message, 'error'); }
            }}
          />
        </div>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <b>Удаление аккаунта</b>
            <p className="small dim" style={{ margin: '2px 0 0' }}>Данные скрываются, действие фиксируется в журнале.</p>
          </div>
          <button className="btn btn-ghost btn-sm danger" onClick={() => setDelOpen(true)}>Удалить аккаунт</button>
        </div>
      </section>

      <Modal open={twofa.open} onClose={() => setTwofa((t) => ({ ...t, open: false }))} title={twofa.enabled ? 'Отключение 2FA' : 'Подключение 2FA'}>
        <div className="stack">
          {!twofa.enabled ? (
            <>
              <p className="small">Добавьте секрет в приложение-аутентификатор и введите код.</p>
              <code className="secret-box">{twofa.secret}</code>
              {twofa.otpauth ? <a className="small" href={twofa.otpauth}>Открыть в приложении</a> : null}
            </>
          ) : null}
          <label className="field"><span>Код из приложения</span>
            <input value={twofa.code} inputMode="numeric" maxLength={6} onChange={(e) => setTwofa((t) => ({ ...t, code: e.target.value }))} />
          </label>
          {twofa.enabled
            ? <button className="btn btn-ghost danger" onClick={disableTwofa}>Отключить 2FA</button>
            : <button className="btn btn-primary" onClick={enableTwofa} disabled={twofa.code.length < 6}>Включить</button>}
        </div>
      </Modal>

      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="Удаление аккаунта">
        <div className="stack">
          <p className="small">Введите пароль для подтверждения. Это действие скроет ваш профиль и контент.</p>
          <label className="field"><span>Пароль</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="btn btn-ghost danger" onClick={deleteAccount} disabled={!password}>Удалить аккаунт</button>
        </div>
      </Modal>
    </div>
  );
}
