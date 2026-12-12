import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Avatar, Empty, Icon, Modal, Spinner, fmtCount } from '../components/ui';
import NetworkCode from '../components/NetworkCode';

export default function Settings() {
  const { user, canSettings, canPanel, toast, logout, refresh, loading } = useApp();
  const navigate = useNavigate();
  const [overview, setOverview] = useState(null);
  const [denied, setDenied] = useState(false);
  const [twofa, setTwofa] = useState({ open: false, secret: '', uri: '', code: '', password: '', enabled: false, step: 'setup', recovery: [] });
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
      <div className="stack">
        <Empty icon="shield" title="Доступ закрыт" text="Раздел «Настройки» доступен только владельцу платформы или пользователю с отдельным разрешением. Проверка выполняется на сервере.">
          <Link to="/" className="btn btn-ghost btn-sm">На главную</Link>
        </Empty>
        <NetworkCode />
      </div>
    );
  }

  const startTwofa = async () => {
    try {
      const data = await api('/auth/2fa/setup', { method: 'POST' });
      setTwofa({
        open: true,
        secret: data.secret_formatted || data.secret || data.base32 || '',
        uri: data.uri || data.otpauth || data.url || '',
        code: '',
        password: '',
        enabled: false,
        step: 'setup',
        recovery: [],
      });
    } catch (e) { toast(e.message, 'error'); }
  };

  const enableTwofa = async () => {
    try {
      const data = await api('/auth/2fa/enable', { method: 'POST', body: { code: twofa.code } });
      setTwofa((t) => ({ ...t, step: 'codes', recovery: data.recovery_codes || [], code: '' }));
      toast('Вторая защита включена.', 'success');
      await refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  const disableTwofa = async () => {
    try {
      await api('/auth/2fa/disable', { method: 'POST', body: { password: twofa.password } });
      toast('Вторая защита отключена.', 'info');
      setTwofa({ open: false, secret: '', uri: '', code: '', password: '', enabled: false, step: 'setup', recovery: [] });
      await refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  const regenerateRecovery = async () => {
    try {
      const data = await api('/auth/2fa/recovery-codes', { method: 'POST', body: { password: twofa.password } });
      setTwofa((t) => ({ ...t, step: 'codes', recovery: data.recovery_codes || [] }));
      toast('Новые коды восстановления созданы.', 'success');
    } catch (e) { toast(e.message, 'error'); }
  };

  const copyRecovery = async () => {
    try {
      await navigator.clipboard.writeText(twofa.recovery.join('\n'));
      toast('Коды скопированы.', 'success');
    } catch (e) { toast('Не удалось скопировать — выделите коды вручную.', 'error'); }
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
              {twofa.enabled
                ? 'Включена — при входе нужен код из приложения-аутентификатора на вашем телефоне: 6 цифр, которые меняются каждые 30 секунд. Если приложения нет — нажмите «Отключить вторую защиту» и введите пароль, вход снова будет только по паролю.'
                : 'Рекомендуется для владельца. 6 цифр показывает приложение на телефоне (Google Authenticator, Aegis, Authy), куда вы добавляете VEXO по QR-коду. Без подключения приложения код не нужен.'}
            </p>
          </div>
          {twofa.enabled ? (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setTwofa((t) => ({ ...t, open: true, step: 'manage', password: '' }))}>Коды и отключение</button>
            </div>
          ) : <button className="btn btn-primary btn-sm" onClick={startTwofa}>Включить 2FA</button>}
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

      <Modal open={twofa.open} onClose={() => setTwofa((t) => ({ ...t, open: false }))} title={twofa.step === 'codes' ? 'Коды восстановления' : twofa.enabled ? 'Вторая защита владельца' : 'Подключение второй защиты'}>
        <div className="stack">
          {twofa.step === 'codes' ? (
            <>
              <p className="small">Сохраните эти коды в надёжном месте. Каждый код одноразовый и заменяет код из приложения. После закрытия окна коды больше не показываются.</p>
              <pre className="secret-box">{twofa.recovery.join('\n')}</pre>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary btn-sm" onClick={copyRecovery}>Скопировать коды</button>
                <button className="btn btn-ghost btn-sm" onClick={() => setTwofa((t) => ({ ...t, open: false, step: 'manage', recovery: [] }))}>Готово</button>
              </div>
            </>
          ) : null}

          {twofa.step !== 'codes' && !twofa.enabled ? (
            <>
              <p className="small">1. Добавьте секрет в приложение-аутентификатор (Google Authenticator, Aegis, 1Password).</p>
              <code className="secret-box">{twofa.secret}</code>
              {twofa.uri ? <a className="small" href={twofa.uri}>Открыть в приложении-аутентификаторе</a> : null}
              <p className="small">2. Введите 6-значный код, который покажет приложение.</p>
              <label className="field"><span>Код из приложения</span>
                <input value={twofa.code} inputMode="numeric" maxLength={6} autoComplete="one-time-code" onChange={(e) => setTwofa((t) => ({ ...t, code: e.target.value.replace(/\D/g, '') }))} />
              </label>
              <button className="btn btn-primary" onClick={enableTwofa} disabled={twofa.code.length < 6}>Включить и получить коды</button>
            </>
          ) : null}

          {twofa.step !== 'codes' && twofa.enabled ? (
            <>
              <p className="small dim">Вторая защита включена: при каждом входе нужен код из приложения, код восстановления или экстренный код владельца (переменная OWNER_SETUP_SECRET в настройках сервера).</p>
              <label className="field"><span>Пароль аккаунта</span>
                <input type="password" value={twofa.password} autoComplete="current-password" onChange={(e) => setTwofa((t) => ({ ...t, password: e.target.value }))} />
              </label>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary btn-sm" onClick={regenerateRecovery} disabled={!twofa.password}>Новые коды восстановления</button>
                <button className="btn btn-ghost btn-sm danger" onClick={disableTwofa} disabled={!twofa.password}>Отключить защиту</button>
              </div>
            </>
          ) : null}
        </div>
      </Modal>

      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="Удаление аккаунта">
        <div className="stack">
          <p className="small">Введите пароль для подтверждения. Это действие скроет ваш профиль и контент.</p>
          <label className="field"><span>Пароль</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="btn btn-ghost danger" onClick={deleteAccount} disabled={!password}>Удалить аккаунт</button>
        </div>
      </Modal>

      <NetworkCode />
    </div>
  );
}
