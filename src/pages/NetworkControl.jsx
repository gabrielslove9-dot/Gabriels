import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Spinner, fmtCount } from '../components/ui';

const TOGGLES = [
  {
    key: 'maintenance',
    title: 'Закрыть соцсеть (технические работы)',
    text: 'Пользователи видят сообщение о работах, публикация и просмотр останавливаются. Панель продолжает работать.',
    danger: true,
  },
  {
    key: 'registration_closed',
    title: 'Закрыть регистрацию',
    text: 'Новые аккаунты не создаются. Вход и существующие аккаунты работают как обычно.',
  },
  {
    key: 'login_blocked',
    title: 'Запретить вход в аккаунты',
    text: 'Вход закрыт для всех, кроме владельца и аккаунтов с доступом к управлению.',
    danger: true,
  },
  {
    key: 'read_only',
    title: 'Режим только чтения',
    text: 'Смотреть можно, а публиковать, лайкать и писать — нельзя.',
  },
];

export default function NetworkControl() {
  const { user, toast, refresh } = useApp();
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = () => {
    setLoading(true);
    api('/network/overview')
      .then((data) => { setState(data); setMessage(data.flags.message || ''); setDenied(false); })
      .catch((error) => { if (error.status === 403 || error.status === 401) setDenied(true); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { if (user) load(); }, [user]);

  const save = async (patch, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    try {
      const data = await api('/network/flags', { method: 'POST', body: patch });
      setState((prev) => ({ ...prev, flags: data.flags }));
      toast('Настройки платформы сохранены', 'success');
      refresh();
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id, username) => {
    if (!window.confirm(`Закрыть доступ к управлению для @${username}?`)) return;
    try {
      await api(`/network/admins/${id}/revoke`, { method: 'POST', body: {} });
      toast('Доступ закрыт', 'success');
      load();
    } catch (error) {
      toast(error.message, 'error');
    }
  };

  if (!user) {
    return (
      <Empty icon="lock" title="Требуется вход" text="Войдите в аккаунт и введите код доступа в настройках.">
        <Link to="/auth" className="btn btn-primary btn-sm">Войти</Link>
      </Empty>
    );
  }

  if (loading) return <Spinner label="Загружаем управление соцсетью…" />;

  if (denied || !state) {
    return (
      <Empty
        icon="lock"
        title="Нужен код доступа"
        text="Управление соцсетью открывается кодом доступа. Он вводится в самом низу страницы «Настройки»."
      >
        <button className="btn btn-primary btn-sm" onClick={() => navigate('/settings')}>Перейти в настройки</button>
      </Empty>
    );
  }

  const { flags, stats, admins } = state;
  const statsList = [
    { label: 'Активные аккаунты', value: stats.users },
    { label: 'Публикации', value: stats.posts },
    { label: 'Видео', value: stats.videos },
    { label: 'В эфире сейчас', value: stats.live },
    { label: 'Заблокированные', value: stats.blocked },
    { label: 'Удалённые', value: stats.deleted },
    { label: 'С доступом к управлению', value: stats.admins },
  ];

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-head">
        <div>
          <h1>Управление соцсетью</h1>
          <p className="dim small">Закрывайте регистрацию и вход, включайте технические работы и режим чтения. Панель и этот экран работают всегда.</p>
        </div>
        <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/settings')}><Icon name="arrowLeft" size={16} /> Настройки</button>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>На главную</button>
        </div>
      </div>

      {flags.maintenance || flags.login_blocked || flags.read_only || flags.registration_closed ? (
        <div className="card card-pad" style={{ borderColor: 'rgba(244, 114, 182, 0.45)' }}>
          <strong>Сейчас действуют ограничения</strong>
          <p className="small dim" style={{ marginTop: 6 }}>
            {[
              flags.maintenance ? 'технические работы' : null,
              flags.registration_closed ? 'регистрация закрыта' : null,
              flags.login_blocked ? 'вход закрыт' : null,
              flags.read_only ? 'только чтение' : null,
            ].filter(Boolean).join(' · ')}
          </p>
        </div>
      ) : null}

      <div className="card card-pad stack" style={{ gap: 12 }}>
        <h2 style={{ margin: 0 }}>Режимы платформы</h2>
        {TOGGLES.map((item) => (
          <div key={item.key} className="row" style={{ justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
            <div style={{ maxWidth: 520 }}>
              <div style={{ fontWeight: 700 }}>{item.title}</div>
              <div className="small dim" style={{ marginTop: 3 }}>{item.text}</div>
            </div>
            <button
              className={`btn btn-sm ${flags[item.key] ? 'btn-ghost danger' : 'btn-primary'}`}
              disabled={busy}
              onClick={() => save(
                { [item.key]: !flags[item.key] },
                item.danger && !flags[item.key] ? `${item.title}? Пользователи сразу увидят ограничение.` : null,
              )}
            >
              {flags[item.key] ? 'Выключить' : 'Включить'}
            </button>
          </div>
        ))}

        <label className="field" style={{ marginTop: 6 }}>
          <span>Сообщение для пользователей</span>
          <textarea
            rows={3}
            value={message}
            maxLength={400}
            placeholder="Например: VEXO временно закрыта для обновления. Скоро вернёмся."
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
        <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => save({ message })}>Сохранить сообщение</button>
          <button
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => save({ maintenance: false, registration_closed: false, login_blocked: false, read_only: false, message: '' }, 'Снять все ограничения и открыть соцсеть?')}
          >
            Открыть всё
          </button>
        </div>
      </div>

      <div className="card card-pad">
        <h2 style={{ marginTop: 0 }}>Состояние платформы</h2>
        <div className="stat-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
          {statsList.map((item) => (
            <div key={item.label} className="card" style={{ padding: 12 }}>
              <div className="small dim">{item.label}</div>
              <div style={{ fontSize: 20, fontWeight: 800 }}>{fmtCount(item.value)}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="card card-pad">
        <h2 style={{ marginTop: 0 }}>Доступ к управлению</h2>
        <p className="small dim">Код доступа открывает панель навсегда для этого аккаунта. Владельца закрыть нельзя.</p>
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          {admins.length === 0 ? <div className="small dim">Пока никто не вводил код доступа.</div> : null}
          {admins.map((admin) => (
            <div key={admin.id} className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
              <div>
                <strong>@{admin.username}</strong>
                <div className="small dim">{admin.email}</div>
              </div>
              <button className="btn btn-ghost btn-sm danger" onClick={() => revoke(admin.id, admin.username)}>Закрыть доступ</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
