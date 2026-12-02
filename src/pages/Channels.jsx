import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, uploadFile } from '../api';
import { useApp } from '../store';
import { Avatar, Badges, Empty, Icon, Modal, Spinner, fmtCount, timeAgo } from '../components/ui';
import { PostCard, VideoCard } from '../components/Content';

function ChannelCard({ channel, onChanged }) {
  const { user, toast } = useApp();
  const [subscribed, setSubscribed] = useState(channel.my_role === 'subscriber' || channel.my_role === 'owner' || channel.my_role === 'admin');
  const [subs, setSubs] = useState(channel.subscribers || 0);

  const toggle = async (e) => {
    e.preventDefault();
    if (!user) { toast('Войдите, чтобы подписаться.', 'error'); return; }
    try {
      const data = await api(`/channels/${channel.id}/subscribe`, { method: 'POST' });
      setSubscribed(Boolean(data.subscribed));
      setSubs((v) => (data.subscribed ? v + 1 : Math.max(0, v - 1)));
      if (onChanged) onChanged();
    } catch (error) { toast(error.message, 'error'); }
  };

  return (
    <Link to={`/channels/${channel.id}`} className="card channel-card">
      <Avatar user={{ username: channel.name, avatar_url: channel.avatar_url }} size={52} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="row" style={{ gap: 6 }}>
          <b className="ellipsis">{channel.name}</b>
          {channel.is_official ? <span className="tag tag-owner">VEXO</span> : null}
        </div>
        <p className="small dim ellipsis" style={{ margin: '2px 0 0' }}>{channel.description || 'Канал VEXO'}</p>
        <div className="small dim">{fmtCount(subs)} подписчиков · {fmtCount(channel.members_total || 0)} участников</div>
      </div>
      <button className={`btn btn-sm ${subscribed ? 'btn-ghost' : 'btn-primary'}`} onClick={toggle}>
        {subscribed ? 'Вы подписаны' : 'Подписаться'}
      </button>
    </Link>
  );
}

export default function Channels() {
  const { id } = useParams();
  return id ? <ChannelDetail id={id} /> : <ChannelList />;
}

function ChannelList() {
  const { user, toast } = useApp();
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', avatar_url: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api('/channels');
      setItems(data.items || []);
    } catch { setItems([]); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setBusy(true);
    try {
      const data = await api('/channels', { method: 'POST', body: form });
      toast('Канал создан.', 'success');
      setOpen(false);
      setForm({ name: '', description: '', avatar_url: '' });
      await load();
      if (data.channel) window.location.hash = '';
    } catch (error) { toast(error.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Каналы</h1>
          <p className="page-sub">Авторские и новостные каналы VEXO SOCIAL</p>
        </div>
        {user ? <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Icon name="plus" size={15} /> Создать канал</button> : null}
      </div>

      {items === null ? <Spinner label="Загружаем каналы…" /> : null}
      {items && items.length === 0 ? <Empty icon="channel" title="Каналов пока нет" text="Создайте первый канал и публикуйте новости и видео." /> : null}

      <div className="stack">
        {items ? items.map((c) => <ChannelCard key={c.id} channel={c} onChanged={load} />) : null}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Новый канал">
        <div className="stack">
          <label className="field">
            <span>Название</span>
            <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} maxLength={60} />
          </label>
          <label className="field">
            <span>Описание</span>
            <textarea rows={3} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={500} />
          </label>
          <label className="btn btn-ghost btn-sm">
            <Icon name="image" size={15} /> Аватар канала
            <input type="file" accept="image/*" hidden onChange={async (e) => {
              try {
                const res = await uploadFile(e.target.files[0], 'avatar');
                setForm((f) => ({ ...f, avatar_url: res.url }));
              } catch (error) { toast(error.message, 'error'); }
            }} />
          </label>
          <button className="btn btn-primary" onClick={create} disabled={busy || !form.name.trim()}>{busy ? 'Создаём…' : 'Создать'}</button>
        </div>
      </Modal>
    </div>
  );
}

function ChannelDetail({ id }) {
  const { user, toast } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('posts');
  const [members, setMembers] = useState([]);
  const [invite, setInvite] = useState({ username: '', role: 'admin' });

  const load = useCallback(async () => {
    try {
      const payload = await api(`/channels/${id}`);
      setData(payload);
      if (payload.channel && payload.channel.can_manage) {
        const m = await api(`/channels/${id}/members`);
        setMembers(m.items || []);
      }
    } catch (e) { setError(e.message); }
  }, [id]);

  useEffect(() => { setData(null); load(); }, [load]);

  if (error) return <Empty icon="alert" title="Канал недоступен" text={error}><Link to="/channels" className="btn btn-ghost btn-sm">Все каналы</Link></Empty>;
  if (!data) return <Spinner label="Загружаем канал…" />;

  const channel = data.channel;
  const canManage = channel.can_manage;
  const subscribed = ['owner', 'admin', 'subscriber'].includes(channel.my_role);

  const subscribe = async () => {
    if (!user) { toast('Войдите, чтобы подписаться.', 'error'); return; }
    try {
      await api(`/channels/${id}/subscribe`, { method: 'POST' });
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const addMember = async () => {
    try {
      await api(`/channels/${id}/members`, { method: 'POST', body: invite });
      toast('Участник добавлен.', 'success');
      setInvite({ username: '', role: 'admin' });
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const removeMember = async (userId) => {
    try {
      await api(`/channels/${id}/members/${userId}`, { method: 'DELETE' });
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="page">
      <div className="channel-hero card">
        <Avatar user={{ username: channel.name, avatar_url: channel.avatar_url }} size={78} />
        <div className="grow">
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <h1 className="profile-name">{channel.name}</h1>
            {channel.is_official ? <span className="tag tag-owner">Официальный</span> : null}
          </div>
          <p className="small dim" style={{ margin: '4px 0' }}>{channel.description || 'Канал VEXO'}</p>
          <div className="row small dim" style={{ gap: 12 }}>
            <span>{fmtCount(channel.subscribers)} подписчиков</span>
            <span>Владелец: <Link to={`/u/${channel.owner ? channel.owner.username : ''}`}>{channel.owner ? channel.owner.username : '—'}</Link></span>
            <span>{timeAgo(channel.created_at)}</span>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className={`btn btn-sm ${subscribed ? 'btn-ghost' : 'btn-primary'}`} onClick={subscribe}>
            {subscribed ? 'Отписаться' : 'Подписаться'}
          </button>
          {canManage ? <Link to="/studio" className="btn btn-ghost btn-sm">Опубликовать</Link> : null}
        </div>
      </div>

      <div className="tabs tabs-scroll">
        {[['posts', 'Публикации'], ['videos', 'Видео'], ...(canManage ? [['members', 'Участники']] : [])].map(([tid, label]) => (
          <button key={tid} className={`tab ${tab === tid ? 'active' : ''}`} onClick={() => setTab(tid)}>{label}</button>
        ))}
      </div>

      {tab === 'posts' ? (
        (data.posts || []).length ? <div className="stack">{data.posts.map((p) => <PostCard key={p.id} post={p} />)}</div>
          : <Empty icon="news" title="Нет публикаций" text="В этом канале пока нет публикаций." />
      ) : null}

      {tab === 'videos' ? (
        (data.videos || []).length ? <div className="feed-grid">{data.videos.map((v) => <VideoCard key={v.id} video={v} />)}</div>
          : <Empty icon="video" title="Нет видео" text="В этом канале пока нет видео." />
      ) : null}

      {tab === 'members' && canManage ? (
        <div className="stack">
          <div className="card row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input className="input grow" placeholder="Никнейм пользователя" value={invite.username} onChange={(e) => setInvite((f) => ({ ...f, username: e.target.value }))} />
            <select value={invite.role} onChange={(e) => setInvite((f) => ({ ...f, role: e.target.value }))}>
              <option value="admin">Администратор</option>
              <option value="editor">Редактор</option>
              <option value="subscriber">Подписчик</option>
            </select>
            <button className="btn btn-primary btn-sm" onClick={addMember}>Добавить</button>
          </div>
          {members.map((m) => (
            <div key={m.user_id} className="card row" style={{ gap: 10 }}>
              <Avatar user={{ username: m.username, avatar_url: m.avatar_url }} size={36} />
              <div className="grow">
                <div className="row" style={{ gap: 5 }}><b>{m.username}</b><Badges badges={m.badges} size={12} /></div>
                <div className="small dim">{m.role}</div>
              </div>
              {m.role !== 'owner' ? <button className="btn btn-ghost btn-sm danger" onClick={() => removeMember(m.user_id)}>Удалить</button> : <span className="tag">владелец</span>}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
