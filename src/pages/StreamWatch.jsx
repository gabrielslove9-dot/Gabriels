import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Avatar, Badges, Empty, Icon, Modal, Spinner, fmtCount, timeAgo, useLoad } from '../components/ui';

function sessionKey(streamId) {
  const key = `vexo-stream-${streamId}`;
  let value = window.sessionStorage.getItem(key);
  if (!value) {
    value = `s-${Math.random().toString(36).slice(2)}-${Date.now()}`;
    window.sessionStorage.setItem(key, value);
  }
  return value;
}

export default function StreamWatch() {
  const { id } = useParams();
  const { user, toast } = useApp();
  const { data, loading, error, reload } = useLoad(() => api(`/streams/${id}`), [id]);
  const [chat, setChat] = useState([]);
  const [viewers, setViewers] = useState(0);
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState('idle');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [muted, setMuted] = useState(true);
  const [canModerate, setCanModerate] = useState(false);

  const videoRef = useRef(null);
  const pcRef = useRef(null);
  const esRef = useRef(null);
  const authorRef = useRef(null);
  const streamIdRef = useRef(null);

  const stream = data ? data.stream : null;
  const authorId = stream && stream.author ? stream.author.id : null;
  const isAuthor = Boolean(data && data.is_author);

  useEffect(() => {
    if (!data) return;
    setChat(data.chat || []);
    setViewers(data.stream ? data.stream.viewers : 0);
    setCanModerate(Boolean(data.can_moderate));
    authorRef.current = data.stream && data.stream.author ? data.stream.author.id : null;
    streamIdRef.current = data.stream ? data.stream.id : null;
  }, [data]);

  const sendSignal = useCallback(async (type, payload, to) => {
    if (!streamIdRef.current) return;
    try {
      await api(`/streams/${streamIdRef.current}/signal`, {
        method: 'POST',
        body: { type, payload, to: to || authorRef.current },
      });
    } catch (e) {
      /* сигналинг не критичен для чата */
    }
  }, []);

  const closePeer = useCallback(() => {
    if (pcRef.current) {
      try { pcRef.current.close(); } catch { /* ignore */ }
      pcRef.current = null;
    }
  }, []);

  /* ------------------------- подключение зрителя ------------------------- */

  useEffect(() => {
    if (!data || !stream || isAuthor || stream.status === 'ended' || !user) return undefined;
    let alive = true;
    const key = sessionKey(stream.id);

    api(`/streams/${stream.id}/join`, { method: 'POST', body: { session_key: key } })
      .then((result) => {
        if (!alive) return;
        setViewers(result.viewers);
        setStatus('connected');
      })
      .catch((e) => { if (alive) { setStatus('error'); toast(e.message, 'error'); } });

    const source = new EventSource(`/api/streams/${stream.id}/events`, { withCredentials: true });
    esRef.current = source;

    source.onopen = () => {
      sendSignal('join', { session_key: key });
    };

    source.onmessage = (event) => {
      let payload = {};
      try { payload = JSON.parse(event.data); } catch { return; }
      const kind = payload.event || payload.type;
      const body = payload.data || payload.payload || {};

      if (kind === 'chat' && body && body.id) {
        setChat((prev) => (prev.some((item) => item.id === body.id) ? prev : [...prev, body]));
      }
      if (kind === 'chat_deleted' && body && body.id) {
        setChat((prev) => prev.filter((item) => item.id !== body.id));
      }
      if (kind === 'viewers') setViewers(Number(body.count || 0));
      if (kind === 'ended') {
        setStatus('ended');
        toast(body.reason || 'Трансляция завершена.', 'info');
        closePeer();
      }
      if (kind === 'signal' && body && body.type) {
        if (body.type === 'offer' && body.payload && body.payload.sdp) {
          handleOffer(body);
        } else if (body.type === 'ice' && body.payload && body.payload.candidate) {
          if (pcRef.current) pcRef.current.addIceCandidate(new RTCIceCandidate(body.payload.candidate)).catch(() => {});
        }
      }
    };

    const handleOffer = async (body) => {
      try {
        closePeer();
        const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
        pcRef.current = pc;
        pc.ontrack = (event) => {
          const [remote] = event.streams;
          if (videoRef.current && remote) {
            videoRef.current.srcObject = remote;
            videoRef.current.play().catch(() => {});
          }
        };
        pc.onicecandidate = (event) => {
          if (event.candidate) sendSignal('ice', { candidate: event.candidate }, body.from);
        };
        await pc.setRemoteDescription(new RTCSessionDescription(body.payload.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal('answer', { sdp: pc.localDescription }, body.from);
        setStatus('live');
      } catch (e) {
        setStatus('error');
        toast('Не удалось подключиться к видеопотоку. Попробуйте перезагрузить страницу.', 'error');
      }
    };

    return () => {
      alive = false;
      source.close();
      closePeer();
      api(`/streams/${stream.id}/leave`, { method: 'POST', body: { session_key: key } }).catch(() => {});
    };
  }, [data, stream, isAuthor, user, sendSignal, closePeer, toast]);

  useEffect(() => () => closePeer(), [closePeer]);

  const sendChat = async (e) => {
    e.preventDefault();
    const body = message.trim();
    if (!body) return;
    setMessage('');
    try {
      await api(`/streams/${stream.id}/chat`, { method: 'POST', body: { body } });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const deleteMessage = async (messageId) => {
    try {
      await api(`/streams/${stream.id}/chat/${messageId}`, { method: 'DELETE', body: {} });
      setChat((prev) => prev.filter((item) => item.id !== messageId));
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const sendReport = async () => {
    if (reportReason.trim().length < 5) { toast('Опишите причину жалобы.', 'error'); return; }
    try {
      await api(`/streams/${stream.id}/report`, { method: 'POST', body: { reason: reportReason } });
      toast('Жалоба отправлена администрации.', 'success');
      setReportOpen(false);
      setReportReason('');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const embedUrl = useMemo(() => (stream ? `/streams/${stream.id}` : ''), [stream]);

  if (loading) return <Spinner label="Подключаемся к трансляции…" />;
  if (error) return <Empty icon="broadcast" title="Трансляция недоступна" text={error.message} action={<Link className="btn btn-primary btn-sm" to="/streams">Все трансляции</Link>} />;
  if (!stream) return <Empty icon="broadcast" title="Трансляция не найдена" />;

  const ended = stream.status === 'ended';

  return (
    <div className="page stream-watch">
      <div className="watch-grid">
        <div>
          <div className="player-shell">
            {isAuthor ? (
              <div className="player-placeholder">
                <Icon name="broadcast" size={40} />
                <div className="mt-8">Это ваш эфир.</div>
                <Link className="btn btn-primary btn-sm mt-16" to={`/streams/${stream.id}/studio`}>Открыть студию</Link>
              </div>
            ) : ended ? (
              <div className="player-placeholder">
                <Icon name="video" size={40} />
                <div className="mt-8">Трансляция завершена</div>
                {stream.end_reason ? <div className="small dim mt-8">{stream.end_reason}</div> : null}
              </div>
            ) : (
              <>
                <video ref={videoRef} className="player-video" playsInline autoPlay muted={muted} controls={false} />
                <div className="player-overlay">
                  <span className="chip red">● LIVE</span>
                  <span className="chip gray">{fmtCount(viewers)} зрителей</span>
                  <button className="icon-btn" onClick={() => setMuted((v) => !v)} title={muted ? 'Включить звук' : 'Выключить звук'}>
                    <Icon name={muted ? 'volumeOff' : 'volume'} size={18} />
                  </button>
                </div>
                {status !== 'live' ? (
                  <div className="player-status">
                    <div className="spinner" />
                    <span>{status === 'error' ? 'Ожидаем видеопоток…' : 'Подключаемся к автору эфира…'}</span>
                  </div>
                ) : null}
              </>
            )}
          </div>

          <div className="card card-pad mt-16">
            <div className="row gap-12 wrap">
              <Avatar user={stream.author} size={44} ring />
              <div className="grow">
                <div className="row gap-8 wrap">
                  <strong>{stream.title}</strong>
                  {stream.author ? <Badges badges={stream.author.badges || []} /> : null}
                </div>
                <div className="small dim">
                  {stream.author ? <Link to={`/u/${stream.author.username}`}>@{stream.author.username}</Link> : '@vexo'} · {stream.category_label} · {stream.age_rating}
                </div>
              </div>
              {user && stream.author ? <Link className="btn btn-ghost btn-sm" to={`/u/${stream.author.username}`}>Канал</Link> : null}
              {user && !isAuthor ? <button className="btn btn-ghost btn-sm" onClick={() => setReportOpen(true)}><Icon name="flag" size={15} /> Жалоба</button> : null}
            </div>
            {stream.description ? <p className="small mt-16">{stream.description}</p> : null}
            <div className="row gap-8 wrap mt-16">
              {(stream.tags || []).map((tag) => <span key={tag} className="chip gray">#{tag}</span>)}
            </div>
            {!user ? <div className="small dim mt-16">Войдите, чтобы писать в чат и ставить напоминания. Просмотр доступен без входа.</div> : null}
          </div>
        </div>

        <aside className="card stream-chat">
          <div className="chat-head">
            <strong>Живой чат</strong>
            <span className="chip gray">{fmtCount(viewers)}</span>
          </div>
          <div className="chat-body">
            {chat.length === 0 ? <div className="dim small">Сообщений пока нет. Будьте первым.</div> : chat.map((item) => (
              <div key={item.id} className="chat-line">
                <Avatar user={{ username: item.username, avatar_url: item.avatar_url }} size={24} />
                <div className="grow">
                  <div className="chat-meta">
                    <strong className="small">@{item.username || 'vexo'}</strong>
                    <span className="dim small"> · {timeAgo(item.created_at)}</span>
                  </div>
                  <div className="small">{item.body}</div>
                </div>
                {(canModerate || (user && Number(item.user_id) === Number(user.id))) && !ended ? (
                  <button className="icon-btn" title="Удалить сообщение" onClick={() => deleteMessage(item.id)}><Icon name="trash" size={14} /></button>
                ) : null}
              </div>
            ))}
          </div>
          {user && !ended && data.settings.chat_enabled !== false ? (
            <form className="chat-form" onSubmit={sendChat}>
              <input className="input" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Написать в чат" maxLength={500} aria-label="Сообщение в чат" />
              <button className="btn btn-primary btn-sm" type="submit">Отправить</button>
            </form>
          ) : null}
          {ended ? <div className="card-pad dim small">Чат закрыт: трансляция завершена.</div> : null}
        </aside>
      </div>

      <Modal open={reportOpen} title="Жалоба на трансляцию" onClose={() => setReportOpen(false)} footer={(
        <div className="row gap-8">
          <button className="btn btn-ghost" onClick={() => setReportOpen(false)}>Отмена</button>
          <button className="btn btn-danger" onClick={sendReport}>Отправить жалобу</button>
        </div>
      )}>
        <div className="field">
          <label htmlFor="stream-report">Причина</label>
          <textarea id="stream-report" className="textarea" rows={4} value={reportReason} onChange={(e) => setReportReason(e.target.value)} placeholder="Что нарушает правила VEXO" />
        </div>
      </Modal>

      {embedUrl ? <div className="dim small mt-16">Ссылка на эфир: {`${window.location.origin}${embedUrl}`}</div> : null}
    </div>
  );
}
