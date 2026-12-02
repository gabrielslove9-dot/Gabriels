import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Icon } from '../components/ui';

const MODES = { login: 'Вход', register: 'Регистрация' };

export default function Auth() {
  const { setUser, toast, user } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get('mode') === 'register' ? 'register' : 'login');
  const [step, setStep] = useState('form'); // form | verify | twofa | forgot | reset
  const [form, setForm] = useState({ email: '', username: '', password: '', identifier: '', code: '', token: params.get('token') || '' });
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState('');

  const set = (key) => (e) => {
    setFieldError('');
    setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  const finish = (data) => {
    if (data && data.user) {
      setUser(data.user);
      toast(`Добро пожаловать, ${data.user.username}!`, 'success');
      navigate('/');
    }
  };

  const run = async (fn) => {
    setBusy(true);
    setInfo('');
    try { await fn(); } catch (error) { toast(error.message, 'error'); } finally { setBusy(false); }
  };
  const register = () => run(async () => {
    try {
      const data = await api('/auth/register', { method: 'POST', body: { email: form.email, username: form.username, password: form.password } });
      if (data.user) { finish(data); return; }
      setInfo(data.verification_url || 'Письмо с подтверждением отправлено на указанную почту.');
      setStep('verify');
    } catch (error) {
      if (/уже существует/i.test(error.message)) {
        setMode('login');
        setForm((f) => ({ ...f, identifier: f.email }));
        setInfo('Этот адрес уже зарегистрирован. Войдите с паролем или нажмите «Забыли пароль?».');
        return;
      }
      if (/никнейм|зарезервирован|занят/i.test(error.message)) {
        setFieldError(error.message);
        return;
      }
      throw error;
    }
  });

  const login = () => run(async () => {
    const data = await api('/auth/login', { method: 'POST', body: { email: form.identifier, password: form.password } });
    if (data.twoFactorRequired) { setStep('twofa'); setInfo(data.message || 'Введите код 2FA.'); return; }
    finish(data);
  });

  const twofa = () => run(async () => {
    const data = await api('/auth/2fa', { method: 'POST', body: { code: form.code } });
    finish(data);
  });

  const verify = () => run(async () => {
    const data = await api('/auth/verify', { method: 'POST', body: { token: form.token } });
    if (data.user) {
      setUser(data.user);
      toast('Почта подтверждена. Аккаунт активирован.', 'success');
      navigate('/');
    } else {
      setInfo('Почта подтверждена. Теперь войдите в аккаунт.');
      setStep('form');
      setMode('login');
    }
  });

  const resend = () => run(async () => {
    const data = await api('/auth/resend-verification', { method: 'POST', body: { email: form.email || (user && user.email) } });
    setInfo(data.verification_url || 'Письмо отправлено повторно.');
  });

  const forgot = () => run(async () => {
    const data = await api('/auth/forgot', { method: 'POST', body: { email: form.email, secret: form.code } });
    setInfo(data.reset_url || data.hint || 'Если аккаунт существует, письмо отправлено.');
    if (data.reset_url) { setForm((f) => ({ ...f, token: data.reset_url.split('token=')[1] || '' })); setStep('reset'); }
  });

  const reset = () => run(async () => {
    await api('/auth/reset', { method: 'POST', body: { token: form.token, password: form.password } });
    toast('Пароль обновлён. Войдите с новым паролем.', 'success');
    setStep('form');
    setMode('login');
  });

  const claimOwner = () => run(async () => {
    const data = await api('/auth/owner-claim', { method: 'POST', body: { secret: form.code } });
    finish(data);
  });

  return (
    <div className="auth-page">
      <div className="auth-hero">
        <div className="brand brand-lg">
          <span className="brand-mark">V</span>
          <span>VEXO<small>SOCIAL</small></span>
        </div>
        <h1>Социальная сеть нового поколения</h1>
        <p className="muted">
          Видео, shorts, новости, каналы и чаты — в одном премиальном пространстве.
        </p>
        <ul className="auth-points">
          <li><Icon name="video" size={18} /> Загрузка видео и VEXO SHORTS</li>
          <li><Icon name="news" size={18} /> Новости и каналы с подписками</li>
          <li><Icon name="chat" size={18} /> Защищённые личные сообщения</li>
          <li><Icon name="shield" size={18} /> Серверные роли, значки и модерация</li>
        </ul>
      </div>

      <div className="auth-card card">
        {user ? (
          <div className="stack" style={{ textAlign: 'center' }}>
            <AvatarOrText user={user} />
            <p className="muted">Вы уже вошли как <b>{user.username}</b>.</p>
            {!user.email_verified ? (
              <div className="stack">
                <p className="small dim">Почта не подтверждена — без этого роль OWNER не активируется.</p>
                <button className="btn btn-ghost" onClick={resend} disabled={busy}>Получить ссылку подтверждения</button>
                {info ? <p className="small success">{info}</p> : null}
              </div>
            ) : null}
            <Link to="/" className="btn btn-primary">На главную</Link>
          </div>
        ) : (
          <>
            {step === 'form' ? (
              <>
                <div className="tabs">
                  {Object.entries(MODES).map(([id, label]) => (
                    <button key={id} className={`tab ${mode === id ? 'active' : ''}`} onClick={() => { setMode(id); setInfo(''); }}>{label}</button>
                  ))}
                </div>

                {mode === 'login' ? (
                  <div className="stack">
                    <label className="field">
                      <span>Почта или никнейм</span>
                      <input value={form.identifier} onChange={set('identifier')} autoComplete="username" placeholder="you@example.com" />
                    </label>
                    <label className="field">
                      <span>Пароль</span>
                      <input type="password" value={form.password} onChange={set('password')} autoComplete="current-password" placeholder="••••••••" />
                    </label>
                    {info ? <p className="small success">{info}</p> : null}
                    <button className="btn btn-primary btn-lg" onClick={login} disabled={busy}>{busy ? 'Входим…' : 'Войти'}</button>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <button className="link-btn" onClick={() => { setStep('forgot'); setInfo(''); }}>Забыли пароль?</button>
                      <button className="link-btn" onClick={() => setMode('register')}>Создать аккаунт</button>
                    </div>
                  </div>
                ) : (
                  <div className="stack">
                    <label className="field">
                      <span>Электронная почта</span>
                      <input type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@example.com" />
                    </label>
                    <label className="field">
                      <span>Уникальный никнейм</span>
                      <input value={form.username} onChange={set('username')} autoComplete="nickname" placeholder="vexo_user" maxLength={24} />
                      <small className="dim">3–24 символа: латиница, цифры, «_». Служебные имена (admin, owner, vexo, news, shorts…) заняты платформой.</small>
                      {fieldError ? <small className="error">{fieldError}</small> : null}
                    </label>
                    <label className="field">
                      <span>Пароль</span>
                      <input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" placeholder="Минимум 8 символов" />
                    </label>
                    <button className="btn btn-primary btn-lg" onClick={register} disabled={busy}>{busy ? 'Создаём…' : 'Зарегистрироваться'}</button>
                    <p className="small dim">
                      Новые аккаунты получают роль USER. Роль OWNER назначается только сервером для настроенного адреса владельца после подтверждения почты.
                    </p>
                  </div>
                )}
              </>
            ) : null}

            {step === 'verify' ? (
              <div className="stack">
                <h2 className="auth-title">Подтвердите почту</h2>
                {info ? <p className="small success">{info}</p> : null}
                <label className="field">
                  <span>Код или токен из письма</span>
                  <input value={form.token} onChange={set('token')} placeholder="Вставьте токен подтверждения" />
                </label>
                <button className="btn btn-primary" onClick={verify} disabled={busy}>Подтвердить</button>
                <button className="btn btn-ghost" onClick={resend} disabled={busy}>Отправить письмо повторно</button>
                <button className="link-btn" onClick={() => setStep('form')}>Назад</button>
              </div>
            ) : null}

            {step === 'twofa' ? (
              <div className="stack">
                <h2 className="auth-title">Двухфакторная защита</h2>
                <p className="small dim">{info}</p>
                <label className="field">
                  <span>Код из приложения-аутентификатора</span>
                  <input value={form.code} onChange={set('code')} inputMode="numeric" placeholder="000000" />
                </label>
                <button className="btn btn-primary" onClick={twofa} disabled={busy}>Подтвердить вход</button>
              </div>
            ) : null}

            {step === 'forgot' ? (
              <div className="stack">
                <h2 className="auth-title">Восстановление пароля</h2>
                <label className="field">
                  <span>Почта аккаунта</span>
                  <input type="email" value={form.email} onChange={set('email')} />
                </label>
                <label className="field">
                  <span>Код владельца (только для аккаунта владельца)</span>
                  <input value={form.code} onChange={set('code')} placeholder="Если задан на сервере" />
                </label>
                <button className="btn btn-primary" onClick={forgot} disabled={busy}>Получить ссылку сброса</button>
                {info ? <p className="small success">{info}</p> : null}
                <button className="link-btn" onClick={() => setStep('form')}>Назад ко входу</button>
              </div>
            ) : null}

            {step === 'reset' ? (
              <div className="stack">
                <h2 className="auth-title">Новый пароль</h2>
                <label className="field">
                  <span>Токен сброса</span>
                  <input value={form.token} onChange={set('token')} />
                </label>
                <label className="field">
                  <span>Новый пароль</span>
                  <input type="password" value={form.password} onChange={set('password')} />
                </label>
                <button className="btn btn-primary" onClick={reset} disabled={busy}>Сохранить пароль</button>
              </div>
            ) : null}

            {step === 'form' ? (
              <div className="owner-claim">
                <div className="row" style={{ gap: 8 }}><Icon name="crown" size={16} /><b>Владелец платформы</b></div>
                <p className="small dim">
                  Аккаунт с серверным адресом владельца получает роль OWNER автоматически, подтверждение почты не требуется. Код ниже нужен только для привязки старого аккаунта.
                </p>
                <div className="row" style={{ gap: 8 }}>
                  <input className="input" value={form.code} onChange={set('code')} placeholder="Код владельца (если настроен)" />
                  <button className="btn btn-ghost btn-sm" onClick={claimOwner} disabled={busy}>Активировать</button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function AvatarOrText({ user }) {
  return (
    <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
      <Icon name="user" size={20} />
      <b>{user.username}</b>
    </div>
  );
}
