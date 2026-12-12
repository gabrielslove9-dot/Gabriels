import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Modal, Spinner, fmtCount, fmtDate, useLoad } from '../components/ui';

const CHOICES = [
  { to: '/streams', icon: 'broadcast', title: 'Прямые эфиры', text: 'Смотреть активные трансляции авторов' },
  { to: '/streams/apply', icon: 'plus', title: 'Подать заявку', text: 'Расширенная форма: категория, время, камера, микрофон' },
  { to: '/my-streams', icon: 'video', title: 'Мои эфиры', text: 'История трансляций и аналитика зрителей' },
  { to: '/my-streams', icon: 'list', title: 'Мои заявки', text: 'Статусы: черновик, на рассмотрении, одобрена' },
  { to: '/my-streams', icon: 'lock', title: 'Мои разрешения', text: 'Одноразовые разрешения владельца на эфир' },
  { to: '/rules', icon: 'file', title: 'Правила стримов', text: 'Что разрешено и что запрещено в эфире' },
  { to: '/reports', icon: 'flag', title: 'Жалобы', text: 'Пожаловаться на трансляцию или чат' },
  { to: '/channels', icon: 'channel', title: 'Каналы', text: 'Эфиры авторов по каналам платформы' },
];

const STATUS_LABEL = {
  draft: 'Черновик', submitted: 'Отправлена', in_review: 'На рассмотрении',
  needs_changes: 'Требуются исправления', approved: 'Одобрена', rejected: 'Отклонена',
  pending: 'Ожидает использования', used: 'Использовано', revoked: 'Отозвано', expired: 'Истекло',
};

export default function Stream() {
  const { user, toast } = useApp();
  const navigate = useNavigate();
  const { data, loading, reload } = useLoad(() => (user ? api('/streams/mine') : Promise.resolve(null)), [user]);
  const { data: live } = useLoad(() => api('/streams'), []);
  const [confirmPerm, setConfirmPerm] = useState(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [busy, setBusy] = useState(false);

  if (loading) return <Spinner label="Загружаем стрим-центр…" />;

  const permissions = (data && data.permissions) || [];
  const applications = (data && data.applications) || [];
  const ready = permissions.filter((perm) => perm.status === 'pending');
  const active = data && data.active_stream;
  const liveNow = (live && live.streams) || [];

  const startStream = async (permission) => {
    setBusy(true);
    try {
      const result = await api('/streams/start', { method: 'POST', body: { permission_id: permission.id } });
      setConfirmPerm(null);
      toast('Эфир запущен. Разрешение использовано.', 'success');
      if (result && result.stream) navigate(`/streams/${result.stream.id}/studio`);
      else reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const endStream = async () => {
    setBusy(true);
    try {
      await api(`/streams/${active.id}/end`, { method: 'POST' });
      setConfirmEnd(false);
      toast('Эфир завершён.', 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>VEXO STREAM</h1>
          <p className="dim small">Один одобренный эфир — одно разрешение владельца. Выберите действие.</p>
        </div>
        <div className="row gap-8">
          <Link className="btn btn-ghost btn-sm" to="/my-streams"><Icon name="list" size={16} /> Мои трансляции</Link>
          <Link className="btn btn-primary btn-sm" to="/streams/apply"><Icon name="plus" size={16} /> Подать заявку</Link>
        </div>
      </div>

      <div className="card card-pad" style={{ marginBottom: 14 }}>
        <b>Стрим-центр</b>
        <p className="small dim" style={{ margin: '6px 0 10px' }}>
          Выберите раздел: эфиры, заявка, мои трансляции, разрешения, правила и жалобы. Запуск эфира требует
          одобрения владельца — одно разрешение даёт один эфир.
        </p>
        {user ? null : (
          <div className="row" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <span className="small dim">Войдите, чтобы подать заявку, получить разрешение и вести эфир.</span>
            <Link className="btn btn-primary btn-sm" to="/auth">Войти</Link>
          </div>
        )}
      </div>

      <div className="card card-pad">
        {active ? (
          <>
            <div className="row" style={{ gap: 8 }}>
              <span className="chip red">● В ЭФИРЕ</span>
              <strong className="grow">{active.title}</strong>
            </div>
            <p className="small dim" style={{ margin: '8px 0 12px' }}>
              Зрителей: {fmtCount(active.viewers != null ? active.viewers : 0)} · начат {fmtDate(active.started_at)}
            </p>
            <div className="row gap-8">
              <Link className="btn btn-primary btn-sm" to={`/streams/${active.id}/studio`}><Icon name="video" size={16} /> Открыть студию</Link>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirmEnd(true)}>Завершить эфир</button>
            </div>
          </>
        ) : ready.length ? (
          <>
            <strong>Одобренный эфир ждёт запуска</strong>
            <p className="small dim" style={{ margin: '8px 0 12px' }}>
              Разрешение одноразовое: после старта оно станет использованным, для следующего эфира нужна новая заявка.
            </p>
            <div className="stack">
              {ready.map((perm) => (
                <div key={perm.id} className="list-row">
                  <span className="chip green">{STATUS_LABEL[perm.status] || perm.status}</span>
                  <span className="grow small">{perm.stream_title || perm.title || 'Разрешённый эфир'} · ID {perm.id}</span>
                  <button className="btn btn-primary btn-sm" onClick={() => setConfirmPerm(perm)}>Начать эфир</button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <strong>Нет одобренного разрешения</strong>
            <p className="small dim" style={{ margin: '8px 0 12px' }}>
              Заполните заявку: владелец рассмотрит её и при одобрении выдаст одноразовое разрешение на один эфир.
            </p>
            <div className="row gap-8">
              <Link className="btn btn-primary btn-sm" to="/streams/apply"><Icon name="plus" size={16} /> Создать заявку</Link>
              <Link className="btn btn-ghost btn-sm" to="/my-streams">Мои заявки ({applications.length})</Link>
            </div>
          </>
        )}
      </div>

      <h2 className="section-title">Выберите раздел</h2>
      <div className="grid-cards">
        {CHOICES.map((item) => (
          <Link key={item.title} className="card card-pad" to={item.to} style={{ textDecoration: 'none' }}>
            <div className="row" style={{ gap: 8, fontWeight: 800 }}>
              <Icon name={item.icon} size={17} /> {item.title}
            </div>
            <p className="small dim" style={{ margin: '6px 0 0', lineHeight: 1.5 }}>{item.text}</p>
          </Link>
        ))}
      </div>

      <h2 className="section-title">Сейчас в эфире</h2>
      <div className="card card-pad">
        {liveNow.length === 0 ? (
          <div className="small dim">Активных трансляций нет. Посмотрите расписание в разделе «Прямые эфиры».</div>
        ) : (
          <div className="stack">
            {liveNow.slice(0, 4).map((item) => (
              <div key={item.id} className="list-row">
                <span className="chip red">● LIVE</span>
                <span className="grow small">{item.title} · @{(item.user && item.user.username) || 'автор'}</span>
                <span className="small dim">{fmtCount(item.viewers || 0)} зрителей</span>
                <Link className="btn btn-ghost btn-sm" to={`/streams/${item.id}`}>Смотреть</Link>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={!!confirmPerm}
        title="Начать эфир?"
        onClose={() => (busy ? null : setConfirmPerm(null))}
        footer={(
          <div className="row gap-8" style={{ justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setConfirmPerm(null)}>Отмена</button>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => startStream(confirmPerm)}>
              {busy ? 'Запускаем…' : 'Да, начать эфир'}
            </button>
          </div>
        )}
      >
        <p className="small" style={{ margin: 0 }}>
          Разрешение будет использовано сразу после запуска, и повторно запустить по нему эфир нельзя.
          Продолжить?
        </p>
      </Modal>

      <Modal
        open={confirmEnd}
        title="Завершить эфир?"
        onClose={() => (busy ? null : setConfirmEnd(false))}
        footer={(
          <div className="row gap-8" style={{ justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setConfirmEnd(false)}>Отмена</button>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={endStream}>
              {busy ? 'Завершаем…' : 'Завершить'}
            </button>
          </div>
        )}
      >
        <p className="small" style={{ margin: 0 }}>Зрители увидят сообщение «Трансляция завершена». Продолжить?</p>
      </Modal>
    </div>
  );
}
