import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Icon } from './ui';

/**
 * Карточка в самом низу «Настроек»: ввод кода доступа.
 * Код проверяется только на сервере, в браузер он не попадает.
 */
export default function NetworkCode() {
  const { user, toast, refresh, canNetwork, refreshNetwork } = useApp();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!user) return null;

  const submit = async (event) => {
    event.preventDefault();
    if (!code.trim()) { setError('Введите код доступа.'); return; }
    setBusy(true);
    setError('');
    try {
      await api('/network/unlock', { method: 'POST', body: { code: code.trim() } });
      setCode('');
      toast('Код принят: панель управления соцсетью открыта.', 'success');
      if (refreshNetwork) await refreshNetwork();
      if (refresh) await refresh();
      navigate('/network');
    } catch (err) {
      setError(err.message || 'Не удалось проверить код.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card card-pad" style={{ marginTop: 18 }}>
      <h2 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
        <Icon name="lock" size={18} /> Код доступа
      </h2>
      <p className="small dim">
        Введите код доступа, чтобы открыть панель управления соцсетью: закрыть регистрацию,
        включить технические работы, запретить вход и включить режим чтения.
      </p>

      {canNetwork ? (
        <div className="stack" style={{ gap: 10 }}>
          <div className="small" style={{ color: 'var(--green)' }}>Доступ к управлению уже открыт для этого аккаунта.</div>
          <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
            <button className="btn btn-primary btn-sm" onClick={() => navigate('/network')}>Открыть управление соцсетью</button>
            <button className="btn btn-ghost btn-sm" onClick={() => navigate('/owner-center')}>OWNER PANEL</button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="stack" style={{ gap: 10 }}>
          <label className="field">
            <span>Код доступа</span>
            <input
              type="password"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Введите код"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {error ? <div className="small" style={{ color: '#f87171' }}>{error}</div> : null}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Проверяем…' : 'Открыть панель'}
          </button>
          <p className="small dim" style={{ margin: 0 }}>
            Код открывает управление навсегда для этого аккаунта. Ввести код может любой вошедший пользователь,
            которому вы его сообщили.
          </p>
        </form>
      )}
    </div>
  );
}
