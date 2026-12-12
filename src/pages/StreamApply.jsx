import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, uploadFile } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Modal, Spinner, fmtDate, useLoad } from '../components/ui';

const LANGUAGES = [
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
  { value: 'uk', label: 'Українська' },
  { value: 'kk', label: 'Қазақша' },
  { value: 'other', label: 'Другой' },
];

const AGES = ['0+', '6+', '12+', '16+', '18+'];

function blank() {
  return {
    channel_id: '',
    title: '',
    description: '',
    category: '',
    subcategory: '',
    cover_url: '',
    extra_photo_url: '',
    language: 'ru',
    age_rating: '12+',
    tags: '',
    scheduled_at: '',
    timezone: (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'),
    planned_duration: 60,
    is_scheduled: true,
    goal: '',
    script: '',
    settings: {
      camera: true,
      microphone: true,
      screen_share: true,
      chat_enabled: true,
      moderation: '',
      access: 'public',
      save_recording: false,
      toggles_allowed: true,
    },
  };
}

export default function StreamApply() {
  const { user, toast } = useApp();
  const navigate = useNavigate();
  const { data, loading, error } = useLoad(() => api('/streams/mine'), []);
  const channelsLoad = useLoad(() => api('/channels?mine=1'), []);
  const myChannels = (channelsLoad.data && channelsLoad.data.items) || [];
  const [form, setForm] = useState(blank());
  const [agreement, setAgreement] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState('');
  const [uploading, setUploading] = useState('');

  const categories = (data && data.categories) || [];

  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));
  const setSetting = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((prev) => ({ ...prev, settings: { ...prev.settings, [key]: value } }));
  };

  const upload = async (key, file) => {
    if (!file) return;
    setUploading(key);
    try {
      const result = await uploadFile(file, 'image');
      setForm((prev) => ({ ...prev, [key]: result.url || result.path || '' }));
      toast('Файл загружен.', 'success');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setUploading('');
    }
  };

  const payload = useMemo(() => {
    const tags = form.tags.split(/[,\s#]+/).map((t) => t.trim()).filter(Boolean).slice(0, 10);
    return {
      ...form,
      tags,
      channel_id: form.channel_id ? Number(form.channel_id) : null,
      scheduled_at: form.is_scheduled && form.scheduled_at ? new Date(form.scheduled_at).getTime() : null,
      planned_duration: Number(form.planned_duration) || 60,
      is_scheduled: Boolean(form.is_scheduled),
      agreement,
    };
  }, [form, agreement]);

  const save = async (submit) => {
    if (submit && myChannels.length > 0 && !form.channel_id) { toast('Выберите канал, от имени которого пойдёт трансляция.', 'error'); return; }
    if (submit && !form.title.trim()) { toast('Укажите название трансляции.', 'error'); return; }
    if (submit && !agreement) { toast('Подтвердите согласие с правилами VEXO STREAMS.', 'error'); return; }
    setBusy(submit ? 'submit' : 'draft');
    try {
      const result = await api('/streams/applications', { method: 'POST', body: { ...payload, submit } });
      if (submit) {
        toast(`Заявка #${result.id} отправлена владельцу.`, 'success');
        navigate('/my-streams');
      } else {
        toast(`Черновик #${result.id} сохранён.`, 'success');
        navigate('/my-streams');
      }
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy('');
    }
  };

  if (!user) return <Empty icon="lock" title="Нужен вход" text="Войдите, чтобы подать заявку на трансляцию." />;
  if (loading) return <Spinner label="Готовим форму…" />;
  if (error) return <Empty icon="broadcast" title="Форма недоступна" text={error.message} />;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Заявка на трансляцию</h1>
          <p className="dim small">Владелец одобряет каждый эфир отдельно: одно разрешение — один запуск.</p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/my-streams')}><Icon name="arrowLeft" size={16} /> Мои заявки</button>
      </div>

      <div className="split">
        <div className="card card-pad">
          <div className="section-title" style={{ marginTop: 0 }}><h2>Основная информация</h2></div>
          <div className="field">
            <label htmlFor="st-channel">Канал</label>
            <select id="st-channel" className="select" value={form.channel_id} onChange={set('channel_id')}>
              <option value="">Выберите канал</option>
              {myChannels.map((channel) => (
                <option key={channel.id} value={channel.id}>{channel.name}</option>
              ))}
            </select>
            {myChannels.length === 0 ? (
              <div className="small dim mt-8">
                У вас пока нет канала, где вы владелец или администратор.{' '}
                <a href="/channels">Создайте канал</a>, чтобы выбрать его здесь.
              </div>
            ) : null}
          </div>
          <div className="field">
            <label htmlFor="st-title">Название трансляции</label>
            <input id="st-title" className="input" value={form.title} onChange={set('title')} maxLength={120} placeholder="Например: Разбор новых функций VEXO" />
          </div>
          <div className="field">
            <label htmlFor="st-desc">Подробное описание</label>
            <textarea id="st-desc" className="textarea" rows={4} value={form.description} onChange={set('description')} placeholder="О чём эфир, для кого, что будет показано" />
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="st-cat">Категория</label>
              <select id="st-cat" className="select" value={form.category} onChange={set('category')}>
                <option value="">Выберите категорию</option>
                {categories.map((cat) => <option key={cat.key} value={cat.key}>{cat.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-sub">Подкатегория</label>
              <input id="st-sub" className="input" value={form.subcategory} onChange={set('subcategory')} placeholder="например: обзоры" />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="st-lang">Язык</label>
              <select id="st-lang" className="select" value={form.language} onChange={set('language')}>
                {LANGUAGES.map((lang) => <option key={lang.value} value={lang.value}>{lang.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-age">Возрастная категория</label>
              <select id="st-age" className="select" value={form.age_rating} onChange={set('age_rating')}>
                {AGES.map((age) => <option key={age} value={age}>{age}</option>)}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="st-tags">Теги</label>
            <input id="st-tags" className="input" value={form.tags} onChange={set('tags')} placeholder="vexo, стрим, новости" />
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="st-cover">Обложка</label>
              <input id="st-cover" className="input" type="file" accept="image/*" onChange={(e) => upload('cover_url', e.target.files[0])} />
              {uploading === 'cover_url' ? <span className="dim small">Загрузка…</span> : null}
              {form.cover_url ? <img src={form.cover_url} alt="Обложка" className="preview-thumb" /> : null}
            </div>
            <div className="field">
              <label htmlFor="st-extra">Дополнительная фотография</label>
              <input id="st-extra" className="input" type="file" accept="image/*" onChange={(e) => upload('extra_photo_url', e.target.files[0])} />
              {uploading === 'extra_photo_url' ? <span className="dim small">Загрузка…</span> : null}
              {form.extra_photo_url ? <img src={form.extra_photo_url} alt="Фото" className="preview-thumb" /> : null}
            </div>
          </div>

          <div className="section-title"><h2>Планирование</h2></div>
          <div className="field checkbox-field">
            <label>
              <input type="checkbox" checked={form.is_scheduled} onChange={(e) => setForm((p) => ({ ...p, is_scheduled: e.target.checked }))} />
              {' '}Запланированный эфир
            </label>
          </div>
          {form.is_scheduled ? (
            <div className="grid-2">
              <div className="field">
                <label htmlFor="st-date">Дата и время</label>
                <input id="st-date" className="input" type="datetime-local" value={form.scheduled_at} onChange={set('scheduled_at')} />
              </div>
              <div className="field">
                <label htmlFor="st-tz">Часовой пояс</label>
                <input id="st-tz" className="input" value={form.timezone} onChange={set('timezone')} />
              </div>
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="st-dur">Предполагаемая продолжительность (минут)</label>
            <input id="st-dur" className="input" type="number" min={5} max={720} value={form.planned_duration} onChange={set('planned_duration')} />
          </div>

          <div className="section-title"><h2>Настройки эфира</h2></div>
          <div className="grid-2">
            <div className="field checkbox-field"><label><input type="checkbox" checked={form.settings.camera} onChange={setSetting('camera')} /> Камера</label></div>
            <div className="field checkbox-field"><label><input type="checkbox" checked={form.settings.microphone} onChange={setSetting('microphone')} /> Микрофон</label></div>
            <div className="field checkbox-field"><label><input type="checkbox" checked={form.settings.screen_share} onChange={setSetting('screen_share')} /> Демонстрация экрана</label></div>
            <div className="field checkbox-field"><label><input type="checkbox" checked={form.settings.chat_enabled} onChange={setSetting('chat_enabled')} /> Чат</label></div>
            <div className="field checkbox-field"><label><input type="checkbox" checked={form.settings.toggles_allowed} onChange={setSetting('toggles_allowed')} /> Разрешить отключение камеры/звука</label></div>
            <div className="field checkbox-field"><label><input type="checkbox" checked={form.settings.save_recording} onChange={setSetting('save_recording')} /> Сохранение записи (если поддерживается)</label></div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="st-access">Доступ</label>
              <select id="st-access" className="select" value={form.settings.access} onChange={setSetting('access')}>
                <option value="public">Публичный</option>
                <option value="limited">Ограниченный</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-mod">Настройки модерации</label>
              <input id="st-mod" className="input" value={form.settings.moderation} onChange={setSetting('moderation')} placeholder="например: только подписчики" />
            </div>
          </div>

          <div className="section-title"><h2>Дополнительные сведения</h2></div>
          <div className="field">
            <label htmlFor="st-goal">Цель трансляции</label>
            <input id="st-goal" className="input" value={form.goal} onChange={set('goal')} placeholder="Зачем этот эфир" />
          </div>
          <div className="field">
            <label htmlFor="st-script">Краткий сценарий</label>
            <textarea id="st-script" className="textarea" rows={4} value={form.script} onChange={set('script')} placeholder="План эфира по блокам" />
          </div>
          <div className="field checkbox-field">
            <label>
              <input type="checkbox" checked={agreement} onChange={(e) => setAgreement(e.target.checked)} />
              {' '}Согласен(на) с правилами VEXO STREAMS и правилами платформы
            </label>
          </div>

          <div className="row gap-8 mt-16">
            <button className="btn btn-ghost" onClick={() => setPreview(true)} type="button"><Icon name="eye" size={16} /> Предпросмотр</button>
            <button className="btn btn-ghost" onClick={() => save(false)} disabled={Boolean(busy)} type="button">
              {busy === 'draft' ? 'Сохраняем…' : 'Сохранить черновик'}
            </button>
            <button className="btn btn-primary" onClick={() => save(true)} disabled={Boolean(busy)} type="button">
              {busy === 'submit' ? 'Отправляем…' : 'Отправить заявку'}
            </button>
            <button className="btn btn-ghost" onClick={() => navigate('/my-streams')} type="button">Отменить</button>
          </div>
        </div>

        <aside className="card card-pad sticky-card">
          <div className="section-title" style={{ marginTop: 0 }}><h2>Как это работает</h2></div>
          <ol className="steps-list small">
            <li>Заполните форму и отправьте заявку.</li>
            <li>Владелец рассматривает заявку и одобряет <strong>один</strong> эфир.</li>
            <li>Появляется разрешение «Ожидает использования».</li>
            <li>Вы запускаете студию и выходите в эфир.</li>
            <li>После завершения разрешение становится использованным — для следующего эфира нужна новая заявка.</li>
          </ol>
          <div className="small dim mt-16">Одновременно можно вести только один эфир. Разрешение нельзя передать другому аккаунту.</div>
        </aside>
      </div>

      <Modal open={preview} title="Предпросмотр карточки эфира" onClose={() => setPreview(false)} wide>
        <div className="card stream-card" style={{ margin: 0 }}>
          <div className="stream-cover" style={form.cover_url ? { backgroundImage: `url(${form.cover_url})` } : undefined}>
            <span className="chip gold">Предпросмотр</span>
          </div>
          <div className="card-pad">
            <div className="stream-title">{form.title || 'Название трансляции'}</div>
            <div className="small dim mt-8">{(categories.find((c) => c.key === form.category) || {}).label || 'Категория'} · {form.language} · {form.age_rating}</div>
            <div className="small mt-8">{form.description || 'Описание появится здесь.'}</div>
            <div className="small dim mt-8">
              {form.is_scheduled && form.scheduled_at ? `Старт: ${fmtDate(new Date(form.scheduled_at).getTime())}` : 'Незапланированный эфир'} · {form.planned_duration} мин
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
