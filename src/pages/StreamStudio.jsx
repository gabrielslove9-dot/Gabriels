import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Spinner, fmtCount, useLoad } from '../components/ui';

export default function StreamStudio() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, toast } = useApp();
  const { data, loading, error } = useLoad(() => api(`/streams/${id}`), [id]);
  const [devices, setDevices] = useState({ cameras: [], microphones: [] });
  const [deviceId, setDeviceId] = useState({ video: '', audio: '' });
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [viewers, setViewers] = useState(0);
  const [live, setLive] = useState(false);
  const [chatCount, setChatCount] = useState(0);
  const [ending, setEnding] = useState(false);

  const videoRef = useRef(null);
  const localRef = useRef(null);
  const streamRef = useRef(null);
  const peersRef = useRef(new Map());
  const esRef = useRef(null);
  const streamIdRef = useRef(null);

  const stopLocal = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const closePeer = useCallback((viewerId) => {
    const pc = peersRef.current.get(viewerId);
    if (pc) {
      try { pc.close(); } catch { /* ignore */ }
      peersRef.current.delete(viewerId);
    }
  }, []);

  const closeAllPeers = useCallback(() => {
    peersRef.current.forEach((pc) => { try { pc.close(); } catch { /* ignore */ } });
    peersRef.current.clear();
  }, []);

  const sendSignal = useCallback(async (type, payload, to) => {
    if (!streamIdRef.current || !to) return;
    try {
      await api(`/streams/${streamIdRef.current}/signal`, { method: 'POST', body: { type, payload, to } });
    } catch (e) { /* ignore */ }
  }, []);

  const startCamera = useCallback(async (constraints) => {
    try {
      const media = await navigator.mediaDevices.getUserMedia(constraints);
      stopLocal();
      streamRef.current = media;
      if (videoRef.current) {
        videoRef.current.srcObject = media;
        videoRef.current.play().catch(() => {});
      }
      setLive(true);
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices({
        cameras: list.filter((d) => d.kind === 'videoinput'),
        microphones: list.filter((d) => d.kind === 'audioinput'),
      });
      return media;
    } catch (e) {
      setLive(false);
      toast('Не удалось получить доступ к камере и микрофону. Проверьте разрешения браузера.', 'error');
      return null;
    }
  }, [stopLocal, toast]);

  useEffect(() => {
    if (!data || !data.is_author) return undefined;
    streamIdRef.current = data.stream.id;
    startCamera({ video: true, audio: true });
    return () => {
      stopLocal();
      closeAllPeers();
      if (esRef.current) esRef.current.close();
    };
  }, [data, startCamera, stopLocal, closeAllPeers]);

  const makeOffer = useCallback(async (viewerId) => {
    const media = streamRef.current;
    if (!media) return;
    closePeer(viewerId);
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    peersRef.current.set(viewerId, pc);
    media.getTracks().forEach((track) => pc.addTrack(track, media));
    pc.onicecandidate = (event) => {
      if (event.candidate) sendSignal('ice', { candidate: event.candidate }, viewerId);
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) closePeer(viewerId);
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sendSignal('offer', { sdp: pc.localDescription }, viewerId);
  }, [closePeer, sendSignal]);

  useEffect(() => {
    if (!data || !data.is_author || !data.stream) return undefined;
    const source = new EventSource(`/api/streams/${data.stream.id}/events`, { withCredentials: true });
    esRef.current = source;
    source.onmessage = (event) => {
      let payload = {};
      try { payload = JSON.parse(event.data); } catch { return; }
      const kind = payload.event || payload.type;
      const body = payload.data || payload.payload || {};
      if (kind === 'viewers') setViewers(Number(body.count || 0));
      if (kind === 'chat') setChatCount((c) => c + 1);
      if (kind === 'signal' && body.type === 'join') makeOffer(body.from);
      if (kind === 'signal' && body.type === 'answer' && body.payload && body.payload.sdp) {
        const pc = peersRef.current.get(body.from);
        if (pc) pc.setRemoteDescription(new RTCSessionDescription(body.payload.sdp)).catch(() => {});
      }
      if (kind === 'signal' && body.type === 'ice' && body.payload && body.payload.candidate) {
        const pc = peersRef.current.get(body.from);
        if (pc) pc.addIceCandidate(new RTCIceCandidate(body.payload.candidate)).catch(() => {});
      }
      if (kind === 'signal' && body.type === 'leave') closePeer(body.from);
      if (kind === 'stream_control') {
        if (body.camera === false) {
          setCamOn(false);
          (streamRef.current ? streamRef.current.getVideoTracks() : []).forEach((track) => { track.enabled = false; });
          toast('Администрация отключила вашу камеру.', 'error');
        }
        if (body.camera === true) {
          setCamOn(true);
          (streamRef.current ? streamRef.current.getVideoTracks() : []).forEach((track) => { track.enabled = true; });
          toast('Администрация включила камеру.', 'info');
        }
        if (body.microphone === false) {
          setMicOn(false);
          (streamRef.current ? streamRef.current.getAudioTracks() : []).forEach((track) => { track.enabled = false; });
          toast('Администрация отключила ваш микрофон.', 'error');
        }
        if (body.microphone === true) {
          setMicOn(true);
          (streamRef.current ? streamRef.current.getAudioTracks() : []).forEach((track) => { track.enabled = true; });
          toast('Администрация включила микрофон.', 'info');
        }
      }
      if (kind === 'ended') {
        stopLocal();
        closeAllPeers();
        toast('Эфир завершён.', 'info');
        navigate('/my-streams');
      }
    };
    return () => source.close();
  }, [data, makeOffer, closePeer, closeAllPeers, stopLocal, navigate, toast]);

  const switchDevice = async (kind, value) => {
    setDeviceId((prev) => ({ ...prev, [kind]: value }));
    const constraints = {
      video: kind === 'video' ? { deviceId: { exact: value } } : camOn,
      audio: kind === 'audio' ? { deviceId: { exact: value } } : micOn,
    };
    const media = await startCamera(constraints);
    if (media && peersRef.current.size) {
      peersRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        const videoTrack = media.getVideoTracks()[0];
        if (sender && videoTrack) sender.replaceTrack(videoTrack).catch(() => {});
        const audioSender = pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
        const audioTrack = media.getAudioTracks()[0];
        if (audioSender && audioTrack) audioSender.replaceTrack(audioTrack).catch(() => {});
      });
    }
  };

  const toggleMic = () => {
    const tracks = streamRef.current ? streamRef.current.getAudioTracks() : [];
    tracks.forEach((track) => { track.enabled = !micOn; });
    setMicOn((v) => !v);
  };

  const toggleCam = () => {
    const tracks = streamRef.current ? streamRef.current.getVideoTracks() : [];
    tracks.forEach((track) => { track.enabled = !camOn; });
    setCamOn((v) => !v);
  };

  const shareScreen = async () => {
    if (sharing) { setSharing(false); startCamera({ video: true, audio: true }); return; }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = display.getVideoTracks()[0];
      peersRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender) sender.replaceTrack(track).catch(() => {});
      });
      if (videoRef.current) videoRef.current.srcObject = display;
      track.onended = () => { setSharing(false); startCamera({ video: true, audio: true }); };
      setSharing(true);
      toast('Демонстрация экрана включена.', 'success');
    } catch (e) {
      toast('Демонстрация экрана отменена или недоступна в этом браузере.', 'error');
    }
  };

  const endStream = async () => {
    setEnding(true);
    try {
      await api(`/streams/${id}/end`, { method: 'POST', body: { reason: 'Автор завершил эфир' } });
      stopLocal();
      closeAllPeers();
      toast('Трансляция завершена. Разрешение использовано.', 'success');
      navigate('/my-streams');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setEnding(false);
    }
  };

  if (!user) return <Empty icon="lock" title="Нужен вход" text="Войдите под аккаунтом автора эфира." />;
  if (loading) return <Spinner label="Открываем студию…" />;
  if (error) return <Empty icon="broadcast" title="Студия недоступна" text={error.message} action={<Link className="btn btn-ghost btn-sm" to="/my-streams">Мои трансляции</Link>} />;
  if (!data.is_author) return <Empty icon="lock" title="Это чужой эфир" text="Студия доступна только автору трансляции." action={<Link className="btn btn-primary btn-sm" to={`/streams/${id}`}>Открыть как зритель</Link>} />;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>VEXO STREAM STUDIO</h1>
          <p className="dim small">
            {data.stream.status === 'ended' ? 'Эфир завершён.' : 'Эфир идёт.'} Разрешение: {data.stream.permission_id}
          </p>
        </div>
        <div className="row gap-8">
          <Link className="btn btn-ghost btn-sm" to={`/streams/${id}`}><Icon name="eye" size={16} /> Страница эфира</Link>
          {data.stream.status !== 'ended' ? (
            <button className="btn btn-danger btn-sm" onClick={endStream} disabled={ending}>
              <Icon name="stop" size={15} /> {ending ? 'Завершаем…' : 'Завершить эфир'}
            </button>
          ) : null}
        </div>
      </div>

      <div className="watch-grid">
        <div>
          <div className="player-shell">
            <video ref={videoRef} className="player-video" playsInline autoPlay muted />
            <div className="player-overlay">
              <span className={`chip ${live ? 'red' : 'gray'}`}>{live ? '● В ЭФИРЕ' : 'ОФФЛАЙН'}</span>
              <span className="chip gray">{fmtCount(viewers)} зрителей</span>
              {sharing ? <span className="chip blue">Экран</span> : null}
            </div>
          </div>

          <div className="card card-pad mt-16">
            <div className="section-title" style={{ marginTop: 0 }}><h2>Оборудование</h2></div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="st-camera">Камера</label>
                <select id="st-camera" className="select" value={deviceId.video} onChange={(e) => switchDevice('video', e.target.value)}>
                  <option value="">По умолчанию</option>
                  {devices.cameras.map((device, index) => (
                    <option key={device.deviceId} value={device.deviceId}>{device.label || `Камера ${index + 1}`}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="st-mic">Микрофон</label>
                <select id="st-mic" className="select" value={deviceId.audio} onChange={(e) => switchDevice('audio', e.target.value)}>
                  <option value="">По умолчанию</option>
                  {devices.microphones.map((device, index) => (
                    <option key={device.deviceId} value={device.deviceId}>{device.label || `Микрофон ${index + 1}`}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="row gap-8 wrap">
              <button className={`btn btn-sm ${micOn ? 'btn-ghost' : 'btn-danger'}`} onClick={toggleMic}>
                <Icon name={micOn ? 'volume' : 'volumeOff'} size={15} /> {micOn ? 'Микрофон включён' : 'Микрофон выключен'}
              </button>
              <button className={`btn btn-sm ${camOn ? 'btn-ghost' : 'btn-danger'}`} onClick={toggleCam}>
                <Icon name="video" size={15} /> {camOn ? 'Камера включена' : 'Камера выключена'}
              </button>
              <button className={`btn btn-sm ${sharing ? 'btn-primary' : 'btn-ghost'}`} onClick={shareScreen}>
                <Icon name="monitor" size={15} /> {sharing ? 'Остановить показ экрана' : 'Показать экран'}
              </button>
            </div>
            <div className="small dim mt-16">
              Соединение P2P: каждый зритель подключается напрямую к вам. Сообщений в чате: {chatCount}.
            </div>
          </div>
        </div>

        <aside className="card card-pad">
          <div className="section-title" style={{ marginTop: 0 }}><h2>Проверка эфира</h2></div>
          <ul className="steps-list small">
            <li>{live ? '✓' : '•'} Доступ к камере и микрофону</li>
            <li>{viewers > 0 ? '✓' : '•'} Подключение зрителей ({fmtCount(viewers)})</li>
            <li>• Чат и модерация доступны на странице эфира</li>
            <li>• После завершения разрешение станет использованным</li>
          </ul>
          <div className="small dim mt-16">
            Эфир: «{data.stream.title}». Категория: {data.stream.category_label}.
          </div>
        </aside>
      </div>
    </div>
  );
}
