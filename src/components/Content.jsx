import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, uploadFile } from '../api';
import VideoEditor from './VideoEditor';
import { useApp } from '../store';
import {
  Avatar, Badges, Empty, Icon, Modal, Spinner, TextareaAuto, fmtCount, fmtDuration, timeAgo,
} from './ui';
import { RoleLabel } from './ui';

const REACTIONS = [
  { type: 'like', icon: 'heart', label: 'Нравится' },
  { type: 'love', icon: 'heart', label: 'Любовь' },
  { type: 'fire', icon: 'flame', label: 'Огонь' },
  { type: 'wow', icon: 'sparkle', label: 'Вау' },
  { type: 'sad', icon: 'sad', label: 'Грусть' },
];

export function UserChip({ user, size = 40, sub, badges = true, onClick }) {
  if (!user) return null;
  const body = (
    <>
      <Avatar user={user} size={size} ring={user.is_owner} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="row" style={{ gap: 5, fontWeight: 700, fontSize: 14 }}>
          <span className="ellipsis">{user.username}</span>
          {badges ? <Badges badges={user.badges} size={13} /> : null}
          <RoleLabel user={user} />
        </div>
        {sub ? <div className="small dim ellipsis">{sub}</div> : null}
      </div>
    </>
  );
  if (onClick) return <button className="row user-chip" onClick={onClick} style={{ gap: 10, background: 'transparent', border: 0, textAlign: 'left', width: '100%' }}>{body}</button>;
  return <Link to={`/u/${user.username}`} className="row user-chip" style={{ gap: 10 }}>{body}</Link>;
}

export function FollowButton({ user, onChange }) {
  const { user: me, toast } = useApp();
  const [following, setFollowing] = useState(Boolean(user && user.is_following));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setFollowing(Boolean(user && user.is_following)); }, [user && user.is_following]);
  if (!me || !user || me.id === user.id) return null;
  const toggle = async () => {
    setBusy(true);
    try {
      const data = await api(`/users/${user.id}/follow`, { method: following ? 'DELETE' : 'POST' });
      setFollowing(Boolean(data.following));
      if (onChange) onChange(data);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button className={`btn btn-sm ${following ? 'btn-ghost' : 'btn-primary'}`} onClick={toggle} disabled={busy}>
      {following ? 'Вы подписаны' : 'Подписаться'}
    </button>
  );
}

function ReactionBar({ targetType, targetId, item, onChange }) {
  const { user, toast } = useApp();
  const [state, setState] = useState({ reactions: item.reactions || {}, my: item.my_reaction || null });
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setState({ reactions: item.reactions || {}, my: item.my_reaction || null });
  }, [item.reactions, item.my_reaction]);

  const total = Object.values(state.reactions || {}).reduce((a, b) => a + Number(b || 0), 0);

  const react = async (type) => {
    if (!user) { toast('Войдите, чтобы реагировать.', 'error'); return; }
    try {
      const data = await api('/reactions', { method: 'POST', body: { targetType, targetId, type } });
      setState({ reactions: data.reactions || {}, my: data.my_reaction || null });
      setOpen(false);
      if (onChange) onChange(data);
    } catch (error) { toast(error.message, 'error'); }
  };

  return (
    <div className="row" style={{ gap: 4, position: 'relative' }}>
      <button className={`act-btn ${state.my ? 'active' : ''}`} onClick={() => react(state.my || 'like')} title="Реакция">
        <Icon name={state.my ? 'heart-filled' : 'heart'} size={18} />
        <span>{fmtCount(total)}</span>
      </button>
      <button className="act-btn" onClick={() => setOpen((v) => !v)} title="Выбрать реакцию" aria-label="Выбрать реакцию">
        <Icon name="smile" size={17} />
      </button>
      {open ? (
        <div className="reaction-pop">
          {REACTIONS.map((r) => (
            <button key={r.type} onClick={() => react(r.type)} title={r.label} className={state.my === r.type ? 'sel' : ''}>
              <Icon name={r.icon} size={17} />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SaveButton({ targetType, targetId, item }) {
  const { user, toast } = useApp();
  const [saved, setSaved] = useState(Boolean(item.saved));
  useEffect(() => { setSaved(Boolean(item.saved)); }, [item.saved]);
  const toggle = async () => {
    if (!user) { toast('Войдите, чтобы сохранять.', 'error'); return; }
    try {
      const data = await api('/saves', { method: 'POST', body: { targetType, targetId } });
      setSaved(Boolean(data.saved));
      toast(data.saved ? 'Сохранено в избранное.' : 'Удалено из избранного.', 'success');
    } catch (error) { toast(error.message, 'error'); }
  };
  return (
    <button className={`act-btn ${saved ? 'active' : ''}`} onClick={toggle} title="Сохранить">
      <Icon name={saved ? 'bookmark-filled' : 'bookmark'} size={18} />
    </button>
  );
}

function RepostButton({ targetType, targetId, item }) {
  const { user, toast } = useApp();
  const [done, setDone] = useState(Boolean(item.reposted));
  useEffect(() => { setDone(Boolean(item.reposted)); }, [item.reposted]);
  const toggle = async () => {
    if (!user) { toast('Войдите, чтобы репостить.', 'error'); return; }
    try {
      const data = await api('/reposts', { method: 'POST', body: { targetType, targetId } });
      setDone(Boolean(data.reposted));
      toast(data.reposted ? 'Репост опубликован.' : 'Репост отменён.', 'success');
    } catch (error) { toast(error.message, 'error'); }
  };
  return (
    <button className={`act-btn ${done ? 'active' : ''}`} onClick={toggle} title="Репост">
      <Icon name="repost" size={18} /><span>{fmtCount(item.repost_count || 0)}</span>
    </button>
  );
}

function ReportButton({ targetType, targetId }) {
  const { user, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api('/reports', { method: 'POST', body: { targetType, targetId, reason, details } });
      toast('Жалоба отправлена модерации.', 'success');
      setOpen(false);
    } catch (error) { toast(error.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <>
      <button className="act-btn" title="Пожаловаться" onClick={() => (user ? setOpen(true) : toast('Войдите, чтобы жаловаться.', 'error'))}>
        <Icon name="flag" size={17} />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Жалоба на материал">
        <div className="stack">
          <label className="field">
            <span>Причина</span>
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="spam">Спам</option>
              <option value="abuse">Оскорбления</option>
              <option value="illegal">Незаконный контент</option>
              <option value="minor">Опасность для несовершеннолетних</option>
              <option value="copyright">Авторские права</option>
              <option value="other">Другое</option>
            </select>
          </label>
          <label className="field">
            <span>Подробности</span>
            <textarea rows={4} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Опишите проблему" />
          </label>
          <button className="btn btn-primary" onClick={send} disabled={busy}>Отправить жалобу</button>
          <p className="small dim">Жалоба рассматривается модерацией по правилам платформы.</p>
        </div>
      </Modal>
    </>
  );
}

export function CommentsBlock({ targetType, targetId, count }) {
  const { user, toast } = useApp();
  const [items, setItems] = useState(null);
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api(`/comments?targetType=${targetType}&targetId=${targetId}`);
      setItems(data.items || []);
    } catch { setItems([]); }
  }, [targetType, targetId]);

  useEffect(() => { load(); }, [load]);

  const send = async () => {
    if (!user) { toast('Войдите, чтобы комментировать.', 'error'); return; }
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api('/comments', { method: 'POST', body: { targetType, targetId, body, parentId: replyTo } });
      setBody('');
      setReplyTo(null);
      await load();
    } catch (error) { toast(error.message, 'error'); } finally { setBusy(false); }
  };

  const remove = async (id) => {
    try {
      await api(`/comments/${id}`, { method: 'DELETE' });
      await load();
    } catch (error) { toast(error.message, 'error'); }
  };

  return (
    <div className="comments">
      <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
        <Avatar user={user} size={34} />
        <div className="grow">
          {replyTo ? (
            <div className="small dim" style={{ marginBottom: 4 }}>
              Ответ на комментарий · <button className="link-btn" onClick={() => setReplyTo(null)}>отменить</button>
            </div>
          ) : null}
          <TextareaAuto
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={user ? 'Написать комментарий…' : 'Войдите, чтобы комментировать'}
            rows={2}
          />
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
            <button className="btn btn-primary btn-sm" onClick={send} disabled={busy || !body.trim()}>Отправить</button>
          </div>
        </div>
      </div>

      {items === null ? <Spinner /> : null}
      {items && items.length === 0 ? <p className="small dim" style={{ padding: '10px 2px' }}>Пока нет комментариев. Будьте первым.</p> : null}

      {items ? items.map((c) => (
        <div key={c.id} className="comment">
          <Avatar user={c.author} size={32} />
          <div className="grow">
            <div className="row" style={{ gap: 6 }}>
              <Link to={`/u/${c.author.username}`} style={{ fontWeight: 700, fontSize: 13 }}>{c.author.username}</Link>
              <Badges badges={c.author.badges} size={12} />
              <RoleLabel user={c.author} />
              <span className="small dim">{timeAgo(c.created_at)}</span>
            </div>
            <p className="comment-body">{c.body}</p>
            <div className="row" style={{ gap: 12 }}>
              <button className="link-btn" onClick={() => setReplyTo(c.id)}>Ответить</button>
              {user && (user.id === c.author.id || user.is_owner) ? (
                <button className="link-btn danger" onClick={() => remove(c.id)}>Удалить</button>
              ) : null}
            </div>
            {c.replies && c.replies.length ? (
              <div className="comment-replies">
                {c.replies.map((r) => (
                  <div key={r.id} className="comment">
                    <Avatar user={r.author} size={26} />
                    <div className="grow">
                      <div className="row" style={{ gap: 6 }}>
                        <Link to={`/u/${r.author.username}`} style={{ fontWeight: 700, fontSize: 12.5 }}>{r.author.username}</Link>
                        <span className="small dim">{timeAgo(r.created_at)}</span>
                      </div>
                      <p className="comment-body" style={{ fontSize: 13 }}>{r.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      )) : null}
    </div>
  );
}

function Hashtags({ text }) {
  if (!text) return null;
  const tags = Array.from(new Set((text.match(/#[\p{L}\p{N}_]{2,40}/gu) || []).map((t) => t.slice(1))));
  if (!tags.length) return null;
  return (
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
      {tags.slice(0, 8).map((t) => (
        <Link key={t} to={`/search?q=%23${encodeURIComponent(t)}`} className="tag">#{t}</Link>
      ))}
    </div>
  );
}

export function PostCard({ post, onDeleted }) {
  const { user, toast } = useApp();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [removed, setRemoved] = useState(false);
  if (removed) return null;

  const remove = async () => {
    if (!confirm('Удалить публикацию?')) return;
    try {
      await api(`/posts/${post.id}`, { method: 'DELETE' });
      setRemoved(true);
      toast('Публикация удалена.', 'success');
      if (onDeleted) onDeleted(post.id);
    } catch (error) { toast(error.message, 'error'); }
  };

  return (
    <article className="card post-card">
      <header className="row" style={{ gap: 10 }}>
        <UserChip user={post.author} sub={`${timeAgo(post.created_at)}${post.channel_name ? ` · ${post.channel_name}` : ''}`} />
        <div className="row" style={{ gap: 6 }}>
          {post.type === 'news' ? <span className="tag tag-news">Новость</span> : null}
          {post.category ? <span className="tag">{post.category}</span> : null}
          {user && (user.id === post.author.id || user.is_owner) ? (
            <button className="icon-btn sm" onClick={remove} title="Удалить"><Icon name="trash" size={16} /></button>
          ) : null}
        </div>
      </header>

      {post.title ? <h3 className="post-title">{post.title}</h3> : null}
      {post.body ? <p className="post-body">{post.body}</p> : null}
      <Hashtags text={`${post.title || ''} ${post.body || ''}`} />

      {post.media_url ? (
        <div className="post-media">
          {/\.(mp4|webm|mov|m4v)(\?|$)/i.test(post.media_url) ? (
            <video src={post.media_url} controls playsInline preload="metadata" />
          ) : (
            <img src={post.media_url} alt="Медиа публикации" loading="lazy" />
          )}
        </div>
      ) : null}

      <footer className="post-actions">
        <ReactionBar targetType="post" targetId={post.id} item={post} />
        <button className="act-btn" onClick={() => setCommentsOpen((v) => !v)}>
          <Icon name="comment" size={18} /><span>{fmtCount(post.comment_count || 0)}</span>
        </button>
        <RepostButton targetType="post" targetId={post.id} item={post} />
        <SaveButton targetType="post" targetId={post.id} item={post} />
        <div className="grow" />
        <ReportButton targetType="post" targetId={post.id} />
      </footer>

      {commentsOpen ? <CommentsBlock targetType="post" targetId={post.id} count={post.comment_count} /> : null}
    </article>
  );
}

export function VideoCard({ video, compact = false }) {
  return (
    <article className={`card video-card ${compact ? 'compact' : ''}`}>
      <Link to={`/watch/${video.id}`} className="video-thumb">
        {video.thumb_url ? <img src={video.thumb_url} alt={video.title || 'Видео'} loading="lazy" /> : <div className="thumb-fallback"><Icon name="video" size={28} /></div>}
        <span className="video-badge">{video.kind === 'short' ? 'SHORT' : 'VIDEO'}</span>
        {video.duration ? <span className="video-time">{fmtDuration(video.duration)}</span> : null}
        <span className="video-play"><Icon name="play" size={22} /></span>
      </Link>
      <div className="video-meta">
        <UserChip user={video.author} size={34} sub={`${fmtCount(video.views || 0)} просмотров · ${timeAgo(video.created_at)}`} />
        <Link to={`/watch/${video.id}`} className="video-title">{video.title || 'Без названия'}</Link>
        <div className="row small dim" style={{ gap: 10 }}>
          <span><Icon name="heart" size={12} /> {fmtCount(video.reaction_total || 0)}</span>
          <span><Icon name="comment" size={12} /> {fmtCount(video.comment_count || 0)}</span>
          {video.music ? <span className="ellipsis"><Icon name="music" size={12} /> {video.music.artist} — {video.music.title}</span> : null}
        </div>
      </div>
    </article>
  );
}

export function AdCard({ ad }) {
  const { toast } = useApp();
  const click = async () => {
    try { await api(`/ads/${ad.ad_id}/click`, { method: 'POST' }); } catch { /* ignore */ }
    if (ad.target_url) window.open(ad.target_url, '_blank', 'noopener');
    else toast('Материал VEXO SOCIAL', 'info');
  };
  return (
    <article className="card post-card ad-card">
      <header className="row" style={{ gap: 8 }}>
        <span className={`tag ${ad.ad_type === 'official' ? 'tag-owner' : 'tag-ad'}`}>{ad.label}</span>
        <span className="small dim">{ad.advertiser ? `@${ad.advertiser}` : 'VEXO SOCIAL'}</span>
      </header>
      {ad.title ? <h3 className="post-title">{ad.title}</h3> : null}
      {ad.body ? <p className="post-body">{ad.body}</p> : null}
      {ad.media_url ? (
        <div className="post-media">
          {/\.(mp4|webm|mov)(\?|$)/i.test(ad.media_url) ? <video src={ad.media_url} controls playsInline /> : <img src={ad.media_url} alt={ad.title || 'Реклама'} loading="lazy" />}
        </div>
      ) : null}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn btn-ghost btn-sm" onClick={click}>Подробнее</button>
      </div>
    </article>
  );
}

/* ------------------------------- создание -------------------------------- */

const TABS = [
  { id: 'post', label: 'Публикация', icon: 'news' },
  { id: 'video', label: 'Видео', icon: 'video' },
  { id: 'short', label: 'Short', icon: 'shorts' },
];

export function CreateModal({ open, onClose, onCreated, defaultTab = 'post' }) {
  const { user, toast } = useApp();
  const [tab, setTab] = useState(defaultTab);
  const [form, setForm] = useState({ title: '', body: '', media_url: '', thumb_url: '', kind: 'long', music_id: '', channel_id: '', type: 'post', category: 'Общее', duration: '', trim_start: 0, trim_end: 0 });
  const [music, setMusic] = useState([]);
  const [channels, setChannels] = useState([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorKind, setEditorKind] = useState('long');
  const videoRef = useRef(null);

  useEffect(() => {
    if (!open || !user) return;
    api('/music').then((d) => setMusic(d.items || [])).catch(() => {});
    api('/channels').then((d) => setChannels(d.items || [])).catch(() => {});
  }, [open, user]);

  useEffect(() => { if (open) setTab(defaultTab); }, [open, defaultTab]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const pickFile = async (file, kind) => {
    if (!file) return;
    setUploading(kind);
    setProgress(0);
    try {
      const data = await uploadFile(file, kind === 'video' ? 'video' : 'image', setProgress);
      if (!data.url) throw new Error('Сервер не вернул адрес файла.');
      if (kind === 'video') {
        const probe = document.createElement('video');
        probe.preload = 'metadata';
        probe.src = data.url;
        probe.onloadedmetadata = () => {
          setForm((f) => ({ ...f, media_url: data.url, duration: Math.round(probe.duration) || 0, trim_end: Math.round(probe.duration) || 0 }));
        };
        setForm((f) => ({ ...f, media_url: data.url }));
      } else if (kind === 'thumb') {
        setForm((f) => ({ ...f, thumb_url: data.url }));
      } else {
        setForm((f) => ({ ...f, media_url: data.url }));
      }
      toast('Файл загружен в хранилище VEXO.', 'success');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setUploading('');
      setProgress(0);
    }
  };

  const submit = async () => {
    if (!user) { toast('Войдите, чтобы публиковать.', 'error'); return; }
    setBusy(true);
    try {
      if (tab === 'post') {
        await api('/posts', {
          method: 'POST',
          body: {
            type: form.type,
            title: form.title,
            body: form.body,
            media_url: form.media_url,
            channel_id: form.channel_id || null,
            category: form.type === 'news' ? form.category : null,
          },
        });
      } else {
        if (!form.media_url) throw new Error('Сначала загрузите видеофайл.');
        await api('/videos', {
          method: 'POST',
          body: {
            video_url: form.media_url,
            thumb_url: form.thumb_url,
            kind: tab === 'short' ? 'short' : 'long',
            title: form.title,
            description: form.body,
            duration: Number(form.duration) || 0,
            music_id: form.music_id || null,
            channel_id: form.channel_id || null,
            trim_start: Number(form.trim_start) || 0,
            trim_end: Number(form.trim_end) || 0,
          },
        });
      }
      setForm({ title: '', body: '', media_url: '', thumb_url: '', kind: 'long', music_id: '', channel_id: '', type: 'post', category: 'Общее', duration: '', trim_start: 0, trim_end: 0 });
      if (onCreated) onCreated();
      onClose();
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <Modal open={open} onClose={onClose} title="Создать в VEXO" wide>
      {!user ? (
        <div className="stack" style={{ textAlign: 'center', padding: 20 }}>
          <Icon name="lock" size={26} />
          <p className="muted">Войдите в аккаунт, чтобы публиковать.</p>
          <Link to="/auth" className="btn btn-primary" onClick={onClose}>Войти</Link>
        </div>
      ) : (
        <div className="stack">
          <div className="tabs">
            {TABS.map((t) => (
              <button key={t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
                <Icon name={t.icon} size={16} /> {t.label}
              </button>
            ))}
          </div>

          {tab === 'post' ? (
            <div className="row" style={{ gap: 8 }}>
              <button className={`chip ${form.type === 'post' ? 'active' : ''}`} onClick={() => setForm((f) => ({ ...f, type: 'post' }))}>Пост</button>
              <button className={`chip ${form.type === 'news' ? 'active' : ''}`} onClick={() => setForm((f) => ({ ...f, type: 'news' }))}>Новость</button>
            </div>
          ) : null}

          <input className="input" placeholder={tab === 'post' ? 'Заголовок (необязательно)' : 'Название видео'} value={form.title} onChange={set('title')} maxLength={160} />
          <TextareaAuto rows={4} placeholder={tab === 'post' ? 'Текст публикации, #хештеги' : 'Описание видео'} value={form.body} onChange={set('body')} />

          {tab === 'post' ? (
            <div className="upload-row">
              <label className="btn btn-ghost btn-sm">
                <Icon name="image" size={16} /> {uploading === 'media' ? `Загрузка ${progress}%` : form.media_url ? 'Заменить медиа' : 'Добавить фото/видео'}
                <input type="file" accept="image/*,video/*" hidden onChange={(e) => pickFile(e.target.files[0], 'media')} />
              </label>
              {form.media_url ? <span className="small success">Файл в хранилище</span> : null}
            </div>
          ) : (
            <>
              <div className="upload-row">
                <label className="btn btn-primary btn-sm">
                  <Icon name="upload" size={16} /> {uploading === 'video' ? `Загрузка ${progress}%` : 'Загрузить видео'}
                  <input type="file" accept="video/*" hidden onChange={(e) => pickFile(e.target.files[0], 'video')} />
                </label>
                <label className="btn btn-ghost btn-sm">
                  <Icon name="image" size={16} /> {uploading === 'thumb' ? 'Загрузка…' : 'Обложка'}
                  <input type="file" accept="image/*" hidden onChange={(e) => pickFile(e.target.files[0], 'thumb')} />
                </label>
                <button type="button" className="btn btn-ghost btn-sm"
                  onClick={() => { setEditorKind(tab === 'short' ? 'short' : 'long'); setEditorOpen(true); }}>
                  <Icon name="video" size={16} /> Монтаж, музыка, предпросмотр
                </button>
                <span className="small dim">до 1,35 ГБ</span>
              </div>
              <p className="small dim" style={{ margin: '6px 0 0' }}>
                {tab === 'short'
                  ? 'SHORT — до 180 секунд. Если видео длиннее, обрежьте его в «Монтаж» — там же можно добавить песню с телефона и текст.'
                  : 'В «Монтаж» можно записать видео камерой, обрезать моменты, наложить текст и выбрать песню из библиотеки или с телефона.'}
              </p>

              {form.media_url ? (
                <div className="editor">
                  <div className="small dim">Предпросмотр и монтаж</div>
                  <video ref={videoRef} src={form.media_url} controls playsInline className="editor-video" />
                  <div className="row" style={{ gap: 10 }}>
                    <label className="field grow">
                      <span>Начало, сек</span>
                      <input type="number" min="0" value={form.trim_start} onChange={set('trim_start')} />
                    </label>
                    <label className="field grow">
                      <span>Конец, сек</span>
                      <input type="number" min="0" value={form.trim_end} onChange={set('trim_end')} />
                    </label>
                    <label className="field grow">
                      <span>Длительность</span>
                      <input type="number" min="0" value={form.duration} onChange={set('duration')} />
                    </label>
                  </div>
                </div>
              ) : null}

              <label className="field">
                <span>Музыка (разрешённая библиотека)</span>
                <select value={form.music_id} onChange={set('music_id')}>
                  <option value="">Без музыки</option>
                  {music.map((m) => <option key={m.id} value={m.id}>{m.artist} — {m.title} ({m.license})</option>)}
                </select>
              </label>
            </>
          )}

          {tab === 'post' && form.type === 'news' ? (
            <label className="field">
              <span>Категория новости</span>
              <select value={form.category} onChange={set('category')}>
                {['Общее', 'Технологии', 'Мир', 'Спорт', 'Культура', 'Наука', 'Бизнес'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          ) : null}

          <label className="field">
            <span>Канал (необязательно)</span>
            <select value={form.channel_id} onChange={set('channel_id')}>
              <option value="">От своего имени</option>
              {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>

          <button className="btn btn-primary btn-lg" onClick={submit} disabled={busy || uploading}>
            {busy ? 'Публикуем…' : tab === 'post' ? 'Опубликовать' : 'Загрузить видео'}
          </button>
          {editorOpen ? (
            <VideoEditor
              open={editorOpen}
              defaultKind={editorKind}
              onClose={() => setEditorOpen(false)}
              onDone={() => { setEditorOpen(false); if (onClose) onClose(); }}
            />
          ) : null}
        </div>
      )}
    </Modal>
  );
}
