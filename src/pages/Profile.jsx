import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, uploadFile } from '../api';
import { useApp } from '../store';
import { Avatar, Badges, Empty, Icon, Modal, RoleTags, Spinner, fmtCount, timeAgo } from '../components/ui';
import { FollowButton, VideoCard } from '../components/Content';

function Stat({ value, label }) {
  return (
    <div className="stat">
      <b>{fmtCount(value || 0)}</b>
      <span>{label}</span>
    </div>
  );
}

export default function Profile() {
  const { username } = useParams();
  const { user: me, toast, refresh } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('videos');
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState({ bio: '', avatar_url: '', cover_url: '', privacy: {} });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const payload = await api(`/users/${encodeURIComponent(username)}`);
      setData(payload);
      setForm({
        bio: payload.user.bio || '',
        avatar_url: payload.user.avatar_url || '',
        cover_url: payload.user.cover_url || '',
        privacy: payload.user.privacy || {},
      });
    } catch (e) { setError(e.message); }
  }, [username]);

  useEffect(() => { setData(null); setError(''); load(); }, [load]);

  if (error) return <Empty icon="alert" title="Профиль недоступен" text={error}><Link to="/" className="btn btn-ghost btn-sm">На главную</Link></Empty>;
  if (!data) return <Spinner label="Загружаем профиль…" />;

  const u = data.user;
  const isSelf = Boolean(me && me.id === u.id);
  const stats = u.stats || {};

  const upload = async (file, kind) => {
    if (!file) return;
    try {
      const res = await uploadFile(file, kind === 'cover' ? 'image' : 'avatar');
      setForm((f) => ({ ...f, [kind === 'cover' ? 'cover_url' : 'avatar_url']: res.url }));
      toast('Изображение загружено.', 'success');
    } catch (e) { toast(e.message, 'error'); }
  };

  const save = async () => {
    setBusy(true);
    try {
      await api('/users/me', { method: 'PATCH', body: form });
      toast('Профиль обновлён.', 'success');
      setEditOpen(false);
      await load();
      await refresh();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const block = async () => {
    if (!me) { toast('Войдите, чтобы блокировать.', 'error'); return; }
    if (!confirm(`Заблокировать ${u.username}?`)) return;
    try {
      await api(`/users/${u.id}/block`, { method: 'POST' });
      toast('Пользователь заблокирован.', 'success');
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="page profile-page">
      <div className="profile-cover" style={u.cover_url ? { backgroundImage: `url(${u.cover_url})` } : undefined}>
        {isSelf ? (
          <button className="btn btn-ghost btn-sm cover-edit" onClick={() => setEditOpen(true)}>
            <Icon name="image" size={15} /> Изменить обложку
          </button>
        ) : null}
      </div>

      <div className="profile-head card">
        <Avatar user={u} size={96} ring />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <h1 className="profile-name">{u.username}</h1>
            <Badges badges={u.badges} size={18} />
            {u.is_owner ? <span className="tag tag-owner">OWNER</span> : null}
            <span className="tag">Уровень {u.level}</span>
          </div>
          <RoleTags roles={u.roles} />
          <p className="profile-bio">{u.bio || 'Описание профиля пока не заполнено.'}</p>
          <div className="row small dim" style={{ gap: 14, flexWrap: 'wrap' }}>
            <span><Icon name="trophy" size={13} /> {fmtCount(u.points || 0)} очков</span>
            <span>На VEXO с {new Date(u.created_at).toLocaleDateString('ru-RU')}</span>
            {u.email ? <span><Icon name="mail" size={13} /> {u.email} {u.email_verified ? '· подтверждена' : '· не подтверждена'}</span> : null}
          </div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {isSelf ? (
            <>
              <button className="btn btn-ghost btn-sm" onClick={() => setEditOpen(true)}>Редактировать</button>
              <Link to="/studio" className="btn btn-primary btn-sm">Студия</Link>
            </>
          ) : (
            <>
              <FollowButton user={{ ...u, is_following: u.isFollowing }} onChange={load} />
              {u.canMessage ? <Link to={`/chats?to=${u.id}`} className="btn btn-ghost btn-sm"><Icon name="chat" size={15} /> Написать</Link> : null}
              <button className="btn btn-ghost btn-sm danger" onClick={block}>Блокировать</button>
            </>
          )}
        </div>
      </div>

      <div className="profile-stats card">
        <Stat value={stats.followers} label="подписчиков" />
        <Stat value={stats.following} label="подписок" />
        <Stat value={stats.videos} label="видео" />
        <Stat value={stats.posts} label="публикаций" />
        <Stat value={u.points} label="очков" />
      </div>

      {!u.canView ? (
        <Empty icon="lock" title="Профиль закрыт" text="Пользователь ограничил доступ к своему профилю. Подпишитесь, чтобы видеть контент." />
      ) : (
        <>
          <div className="tabs tabs-scroll">
            {[['videos', 'Видео'], ['posts', 'Публикации'], ['channels', 'Каналы'], ['achievements', 'Достижения']].map(([id, label]) => (
              <button key={id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>

          {tab === 'videos' ? (
            (data.videos || []).length ? (
              <div className="feed-grid">
                {data.videos.map((v) => <VideoCard key={v.id} video={{ ...v, author: u, reaction_total: v.like_count }} />)}
              </div>
            ) : <Empty icon="video" title="Нет видео" text="Пользователь ещё не загрузил видео." />
          ) : null}

          {tab === 'posts' ? (
            (data.posts || []).length ? (
              <div className="stack">
                {data.posts.map((p) => (
                  <article key={p.id} className="card post-card">
                    <div className="row small dim" style={{ gap: 10 }}>
                      <span>{timeAgo(p.created_at)}</span>
                      {p.type === 'news' ? <span className="tag tag-news">Новость</span> : null}
                      {p.category ? <span className="tag">{p.category}</span> : null}
                    </div>
                    {p.title ? <h3 className="post-title">{p.title}</h3> : null}
                    <p className="post-body">{p.body}</p>
                    {p.media_url ? (
                      <div className="post-media">
                        {/\.(mp4|webm|mov)(\?|$)/i.test(p.media_url) ? <video src={p.media_url} controls playsInline /> : <img src={p.media_url} alt="" loading="lazy" />}
                      </div>
                    ) : null}
                    <div className="row small dim" style={{ gap: 14 }}>
                      <span><Icon name="heart" size={13} /> {fmtCount(p.like_count || 0)}</span>
                      <span><Icon name="comment" size={13} /> {fmtCount(p.comment_count || 0)}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : <Empty icon="news" title="Нет публикаций" text="Пользователь ещё ничего не опубликовал." />
          ) : null}

          {tab === 'channels' ? (
            (data.channels || []).length ? (
              <div className="grid-cards">
                {data.channels.map((c) => (
                  <Link key={c.id} to={`/channels/${c.id}`} className="card channel-mini">
                    <Avatar user={{ username: c.name, avatar_url: c.avatar_url }} size={44} />
                    <div className="grow">
                      <b>{c.name}</b>
                      <div className="small dim ellipsis">{c.description || 'Канал VEXO'}</div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : <Empty icon="channel" title="Нет каналов" text="Пользователь не создал ни одного канала." />
          ) : null}

          {tab === 'achievements' ? (
            (u.achievements || []).length ? (
              <div className="grid-cards">
                {u.achievements.map((a) => (
                  <div key={a.slug} className="card achievement">
                    <span className="achievement-icon"><Icon name={a.icon || 'trophy'} size={20} /></span>
                    <div className="grow">
                      <b>{a.name}</b>
                      <div className="small dim">{a.description}</div>
                      <div className="small dim">{timeAgo(a.unlocked_at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : <Empty icon="trophy" title="Достижений пока нет" text="Активность на платформе открывает достижения." />
          ) : null}
        </>
      )}

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Редактировать профиль">
        <div className="stack">
          <div className="row" style={{ gap: 12 }}>
            <Avatar user={{ username: u.username, avatar_url: form.avatar_url }} size={64} />
            <div className="stack" style={{ flex: 1, gap: 8 }}>
              <label className="btn btn-ghost btn-sm">
                <Icon name="image" size={15} /> Аватар
                <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files[0], 'avatar')} />
              </label>
              <label className="btn btn-ghost btn-sm">
                <Icon name="image" size={15} /> Обложка
                <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files[0], 'cover')} />
              </label>
            </div>
          </div>
          <label className="field">
            <span>Описание профиля</span>
            <textarea rows={4} maxLength={500} value={form.bio} onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))} />
          </label>
          <div className="stack" style={{ gap: 8 }}>
            <b className="small">Приватность</b>
            <label className="row small" style={{ justifyContent: 'space-between' }}>
              <span>Открытый профиль</span>
              <input type="checkbox" checked={Boolean(form.privacy.profilePublic)} onChange={(e) => setForm((f) => ({ ...f, privacy: { ...f.privacy, profilePublic: e.target.checked } }))} />
            </label>
            <label className="row small" style={{ justifyContent: 'space-between' }}>
              <span>Показывать подписчиков</span>
              <input type="checkbox" checked={Boolean(form.privacy.showFollowers)} onChange={(e) => setForm((f) => ({ ...f, privacy: { ...f.privacy, showFollowers: e.target.checked } }))} />
            </label>
            <label className="row small" style={{ justifyContent: 'space-between' }}>
              <span>Показывать сохранённое</span>
              <input type="checkbox" checked={Boolean(form.privacy.showSaved)} onChange={(e) => setForm((f) => ({ ...f, privacy: { ...f.privacy, showSaved: e.target.checked } }))} />
            </label>
            <label className="field">
              <span>Кто может писать в личные сообщения</span>
              <select value={form.privacy.allowMessages || 'everyone'} onChange={(e) => setForm((f) => ({ ...f, privacy: { ...f.privacy, allowMessages: e.target.value } }))}>
                <option value="everyone">Все пользователи</option>
                <option value="followers">Только подписчики</option>
                <option value="nobody">Никто</option>
              </select>
            </label>
          </div>
          <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        </div>
      </Modal>
    </div>
  );
}
