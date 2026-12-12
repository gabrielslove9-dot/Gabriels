import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Avatar, Empty, Icon, Spinner, timeAgo, useLoad } from '../components/ui';

export default function Messages() {
  const { user, toast } = useApp();
  const navigate = useNavigate();
  const { data, loading, reload } = useLoad(() => (user ? api('/chats') : Promise.resolve(null)), [user]);
  const [query, setQuery] = useState('');
  const [person, setPerson] = useState(null);
  const [searching, setSearching] = useState(false);
  const [notFound, setNotFound] = useState('');

  if (!user) {
    return (
      <Empty
        icon="lock"
        title="Личные сообщения"
        text="Войдите, чтобы читать и отправлять личные сообщения. Переписка доступна только участникам диалога."
        action={<Link className="btn btn-primary" to="/auth">Войти</Link>}
      />
    );
  }
  if (loading) return <Spinner label="Загружаем диалоги…" />;

  const dialogs = ((data && data.items) || []).filter((item) => item.type === 'direct');

  const search = async (event) => {
    event.preventDefault();
    const name = query.trim().replace(/^@/, '');
    if (!name) return;
    setSearching(true);
    setNotFound('');
    setPerson(null);
    try {
      const result = await api(`/users/${encodeURIComponent(name)}`);
      const found = result && result.user ? result.user : result;
      if (!found || !found.username) throw new Error('not found');
      setPerson(found);
    } catch {
      setNotFound('Пользователь с таким ником не найден.');
    } finally {
      setSearching(false);
    }
  };

  const write = async (username) => {
    try {
      const result = await api('/chats/direct', { method: 'POST', body: { username } });
      const conversation = result && result.conversation;
      const peer = conversation && (conversation.members || []).find((member) => String(member.id) !== String(user.id));
      if (peer) navigate(`/chats?to=${peer.id}`);
      else navigate('/chats');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Личные сообщения</h1>
          <p className="dim small">Диалоги один на один. Переписку видят только участники — модерация лишь по обоснованной жалобе.</p>
        </div>
        <Link className="btn btn-ghost btn-sm" to="/chats"><Icon name="chat" size={16} /> Группы и чаты</Link>
      </div>

      <div className="card card-pad">
        <form className="row gap-8" onSubmit={search}>
          <input
            className="input grow"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Введите ник пользователя, например @nickname"
            aria-label="Поиск пользователя по нику"
          />
          <button className="btn btn-primary btn-sm" type="submit" disabled={searching}>
            {searching ? 'Ищем…' : 'Найти'}
          </button>
        </form>
        {notFound ? <p className="small dim" style={{ margin: '10px 0 0' }}>{notFound}</p> : null}
        {person ? (
          <div className="list-row" style={{ marginTop: 12 }}>
            <Avatar user={person} size={38} />
            <span className="grow">
              <div className="strong">@{person.username}</div>
              <div className="small dim">{person.display_name || person.bio || 'Пользователь VEXO'}</div>
            </span>
            <button className="btn btn-primary btn-sm" onClick={() => write(person.username)}>Написать сообщение</button>
          </div>
        ) : null}
      </div>

      <h2 className="section-title">Мои диалоги</h2>
      <div className="card card-pad">
        {dialogs.length === 0 ? (
          <div className="small dim">Пока нет личных диалогов. Найдите пользователя по нику и начните переписку.</div>
        ) : (
          <div className="stack">
            {dialogs.map((dialog) => {
              const peer = (dialog.members || []).find((member) => String(member.id) !== String(user.id)) || { username: 'диалог' };
              return (
                <button
                  key={dialog.id}
                  className="list-row"
                  style={{ width: '100%', textAlign: 'left', background: 'transparent', border: 0, cursor: 'pointer' }}
                  onClick={() => (peer.id ? navigate(`/chats?to=${peer.id}`) : reload())}
                >
                  <Avatar user={peer} size={38} />
                  <span className="grow">
                    <div className="strong">@{peer.username}</div>
                    <div className="small dim">{dialog.last_message ? dialog.last_message.body : 'Нет сообщений'}</div>
                  </span>
                  <span className="small dim">{dialog.last_message ? timeAgo(dialog.last_message.created_at) : ''}</span>
                  {dialog.unread ? <span className="chip red">{dialog.unread}</span> : null}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="card card-pad" style={{ marginTop: 16 }}>
        <div className="row" style={{ gap: 8, fontWeight: 800, fontSize: 13 }}>
          <Icon name="shield" size={16} /> Приватность
        </div>
        <p className="small dim" style={{ margin: '8px 0 0', lineHeight: 1.5 }}>
          Обычные пользователи и модераторы не видят чужие переписки. Доступ к контексту сообщений есть только у
          OWNER и DEVELOPER, только по конкретной жалобе и с записью в журнале доступа.
        </p>
      </div>
    </div>
  );
}
