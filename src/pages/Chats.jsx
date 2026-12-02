import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, uploadFile } from '../api';
import { useApp } from '../store';
import { Avatar, Badges, Empty, Icon, Modal, Spinner, timeAgo } from '../components/ui';

export default function Chats() {
  const { user, toast } = useApp();
  const [params] = useSearchParams();
  const [list, setList] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [conv, setConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [files, setFiles] = useState([]);
  const [groupOpen, setGroupOpen] = useState(false);
  const [group, setGroup] = useState({ title: '', usernames: '' });
  const [search, setSearch] = useState('');
  const endRef = useRef(null);

  const loadList = useCallback(async () => {
    try {
      const data = await api('/chats');
      setList(data.items || []);
      return data.items || [];
    } catch { setList([]); return []; }
  }, []);

  const openConv = useCallback(async (id) => {
    setActiveId(id);
    try {
      const data = await api(`/chats/${id}/messages`);
      setConv(data.conversation || null);
      setMessages(data.items || data.messages || []);
      await api(`/chats/${id}/read`, { method: 'POST' }).catch(() => {});
      await loadList();
    } catch (e) { toast(e.message, 'error'); }
  }, [loadList, toast]);

  useEffect(() => { if (user) loadList(); }, [user, loadList]);

  useEffect(() => {
    const to = params.get('to');
    if (!to || !user) return;
    api('/users/me').catch(() => {});
    (async () => {
      try {
        const items = await loadList();
        const found = items.find((c) => c.type === 'direct' && c.members.some((m) => String(m.id) === String(to)));
        if (found) return openConv(found.id);
      } catch { /* игнорируем */ }
    })();
  }, [params, user, loadList, openConv]);

  useEffect(() => {
    if (!activeId) return undefined;
    const timer = setInterval(async () => {
      try {
        const data = await api(`/chats/${activeId}/messages`);
        setMessages(data.items || data.messages || []);
        setConv(data.conversation || null);
      } catch { /* пропускаем */ }
    }, 7000);
    return () => clearInterval(timer);
  }, [activeId]);

  useEffect(() => { if (endRef.current) endRef.current.scrollIntoView({ block: 'end' }); }, [messages.length]);

  if (!user) {
    return <Empty icon="chat" title="Требуется вход" text="Войдите, чтобы открыть личные сообщения." />;
  }

  const send = async () => {
    if (!activeId || (!text.trim() && !files.length)) return;
    try {
      await api(`/chats/${activeId}/messages`, {
        method: 'POST',
        body: { body: text.trim(), reply_to: replyTo, files },
      });
      setText(''); setFiles([]); setReplyTo(null);
      const data = await api(`/chats/${activeId}/messages`);
      setMessages(data.items || data.messages || []);
      await loadList();
    } catch (e) { toast(e.message, 'error'); }
  };

  const attach = async (file) => {
    if (!file) return;
    try {
      const res = await uploadFile(file, 'file');
      setFiles((f) => [...f, { url: res.url, name: res.name || file.name, mime: res.mime || file.type, size: res.size || file.size }]);
    } catch (e) { toast(e.message, 'error'); }
  };

  const startDirect = async () => {
    const username = search.trim().replace(/^@/, '');
    if (!username) return;
    try {
      const data = await api('/chats/direct', { method: 'POST', body: { username } });
      setSearch('');
      await loadList();
      if (data.conversation) await openConv(data.conversation.id);
    } catch (e) { toast(e.message, 'error'); }
  };

  const createGroup = async () => {
    try {
      const usernames = group.usernames.split(/[,\s]+/).map((s) => s.trim().replace(/^@/, '')).filter(Boolean);
      const data = await api('/chats/groups', { method: 'POST', body: { title: group.title, usernames } });
      setGroupOpen(false);
      setGroup({ title: '', usernames: '' });
      await loadList();
      if (data.conversation) await openConv(data.conversation.id);
      toast('Группа создана.', 'success');
    } catch (e) { toast(e.message, 'error'); }
  };

  const report = async () => {
    if (!activeId) return;
    const reason = prompt('Опишите причину жалобы (её рассмотрит модерация):');
    if (!reason) return;
    try {
      await api(`/chats/${activeId}/report`, { method: 'POST', body: { reason } });
      toast('Жалоба отправлена модерации.', 'success');
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="page chats-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Сообщения</h1>
          <p className="page-sub">Личные и групповые чаты защищены: доступ только у участников</p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setGroupOpen(true)}><Icon name="plus" size={15} /> Группа</button>
      </div>

      <div className={`chat-layout ${activeId ? 'has-active' : ''}`}>
        <aside className="chat-list card">
          <div className="row" style={{ gap: 6 }}>
            <input className="input grow" placeholder="Никнейм для нового чата" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') startDirect(); }} />
            <button className="btn btn-ghost btn-sm" onClick={startDirect}><Icon name="send" size={15} /></button>
          </div>
          {list === null ? <Spinner label="Загрузка…" /> : null}
          {list && !list.length ? <p className="small dim center" style={{ padding: 16 }}>Диалогов пока нет. Найдите пользователя по никнейму.</p> : null}
          {list ? list.map((c) => (
            <button key={c.id} className={`chat-item ${activeId === c.id ? 'active' : ''}`} onClick={() => openConv(c.id)}>
              <Avatar user={{ username: c.title, avatar_url: c.avatar_url }} size={44} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}>
                  <b className="ellipsis">{c.title}</b>
                  {c.type === 'group' ? <span className="tag">группа</span> : null}
                </div>
                <div className="small dim ellipsis">
                  {c.last_message ? `${c.last_message.sender_name}: ${c.last_message.body || 'файл'}` : 'Нет сообщений'}
                </div>
              </div>
              <div className="chat-meta">
                {c.last_message ? <span className="small dim">{timeAgo(c.last_message.created_at)}</span> : null}
                {c.unread ? <span className="badge-count">{c.unread}</span> : null}
              </div>
            </button>
          )) : null}
        </aside>

        <section className="chat-thread card">
          {!activeId ? (
            <div className="chat-placeholder">
              <Icon name="chat" size={38} />
              <p>Выберите диалог слева или начните новый по никнейму.</p>
              <p className="small dim">Личная переписка не просматривается владельцем платформы. Модерация возможна только по обоснованным жалобам.</p>
            </div>
          ) : (
            <>
              <header className="chat-head">
                <button className="btn btn-ghost btn-sm chat-back" onClick={() => setActiveId(null)}><Icon name="back" size={16} /></button>
                <Avatar user={{ username: conv ? conv.title : '…', avatar_url: conv ? conv.avatar_url : null }} size={38} />
                <div className="grow">
                  <b>{conv ? conv.title : 'Диалог'}</b>
                  <div className="small dim">{conv && conv.members ? `${conv.members.length} участников` : ''}</div>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={report} title="Пожаловаться">Жалоба</button>
              </header>

              <div className="chat-messages">
                {messages.map((m) => {
                  const mine = m.sender_id === user.id;
                  return (
                    <div key={m.id} className={`msg ${mine ? 'mine' : ''}`}>
                      {!mine ? <Avatar user={{ username: m.sender_name || 'u', avatar_url: m.sender_avatar }} size={28} /> : null}
                      <div className="msg-body">
                        {!mine ? (
                          <div className="msg-author small">
                            <b>{m.sender_name}</b> <Badges badges={m.sender_badges} size={11} />
                          </div>
                        ) : null}
                        {m.reply_preview ? <div className="msg-reply small">{m.reply_preview}</div> : null}
                        {m.body ? <div className="msg-text">{m.body}</div> : null}
                        {(m.files || []).map((f) => (
                          <div key={f.url} className="msg-file">
                            {/^image\//.test(f.mime || '') ? <img src={f.url} alt={f.name} loading="lazy" /> : <a href={f.url} target="_blank" rel="noreferrer"><Icon name="file" size={14} /> {f.name}</a>}
                          </div>
                        ))}
                        <div className="msg-meta small dim">
                          {timeAgo(m.created_at)}
                          <button className="link-btn" onClick={() => setReplyTo(m.id)}>Ответить</button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>

              {replyTo ? (
                <div className="reply-bar small">
                  Ответ на сообщение #{replyTo}
                  <button className="link-btn" onClick={() => setReplyTo(null)}>Отмена</button>
                </div>
              ) : null}

              {files.length ? (
                <div className="attach-bar small">
                  {files.map((f) => <span key={f.url} className="tag">{f.name} <button className="link-btn" onClick={() => setFiles((v) => v.filter((x) => x.url !== f.url))}>×</button></span>)}
                </div>
              ) : null}

              <footer className="chat-input">
                <label className="icon-btn" title="Прикрепить файл">
                  <Icon name="paperclip" size={18} />
                  <input type="file" hidden onChange={(e) => { attach(e.target.files[0]); e.target.value = ''; }} />
                </label>
                <textarea
                  rows={1}
                  placeholder="Сообщение…"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                />
                <button className="btn btn-primary btn-sm" onClick={send} disabled={!text.trim() && !files.length}><Icon name="send" size={16} /></button>
              </footer>
            </>
          )}
        </section>
      </div>

      <Modal open={groupOpen} onClose={() => setGroupOpen(false)} title="Новая группа">
        <div className="stack">
          <label className="field"><span>Название</span><input value={group.title} onChange={(e) => setGroup((g) => ({ ...g, title: e.target.value }))} maxLength={80} /></label>
          <label className="field"><span>Участники (никнеймы через запятую)</span><textarea rows={3} value={group.usernames} onChange={(e) => setGroup((g) => ({ ...g, usernames: e.target.value }))} /></label>
          <button className="btn btn-primary" onClick={createGroup} disabled={group.title.trim().length < 2}>Создать группу</button>
        </div>
      </Modal>
    </div>
  );
}
