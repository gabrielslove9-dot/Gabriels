import React, { useState } from 'react';
import { api } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Spinner, fmtDate, useLoad } from '../components/ui';

const TYPES = [
  { value: 'user', label: 'Пользователь' },
  { value: 'channel', label: 'Канал' },
  { value: 'video', label: 'Видео' },
  { value: 'comment', label: 'Комментарий' },
  { value: 'message', label: 'Личное сообщение' },
  { value: 'stream', label: 'Трансляция' },
];

const REASONS = [
  'Оскорбления и травля',
  'Спам или мошенничество',
  'Угрозы и насилие',
  'Нарушение авторских прав',
  'Ложная информация',
  'Материалы для взрослых',
  'Раскрытие личных данных',
  'Другое нарушение правил',
];

const STATUS = {
  open: { label: 'Новая', cls: 'blue' },
  in_review: { label: 'На рассмотрении', cls: 'gold' },
  accepted: { label: 'Принята', cls: 'green' },
  rejected: { label: 'Отклонена', cls: 'gray' },
  needs_info: { label: 'Нужны сведения', cls: 'red' },
  closed: { label: 'Закрыта', cls: 'gray' },
};

export default function Reports() {
  const { user, toast } = useApp();
  const { data, loading, error, reload } = useLoad(() => api('/me/reports'), []);
  const [form, setForm] = useState({ target_type: 'user', target: '', reason: REASONS[0], details: '' });
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.target.trim()) { toast('Укажите ID или @никнейм объекта жалобы.', 'error'); return; }
    setBusy(true);
    try {
      const isUsername = form.target_type === 'user' && !/^\d+$/.test(form.target.trim());
      await api('/me/report', {
        method: 'POST',
        body: {
          target_type: form.target_type,
          target_id: isUsername ? 0 : Number(form.target.trim()),
          username: isUsername ? form.target.trim().replace(/^@/, '') : undefined,
          reason: form.reason,
          details: form.details,
        },
      });
      toast('Жалоба отправлена. Решение придёт в уведомлениях.', 'success');
      setForm({ target_type: 'user', target: '', reason: REASONS[0], details: '' });
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!user) return <Empty icon="lock" title="Нужен вход" text="Войдите, чтобы подавать жалобы и обращения." />;
  if (loading) return <Spinner label="Загружаем обращения…" />;
  if (error) return <Empty icon="flag" title="Раздел недоступен" text={error.message} />;

  const items = data.items || [];
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Жалобы и обращения</h1>
          <p className="dim small">Мы рассматриваем обращения по правилам VEXO. Переписка проверяется только при обоснованной жалобе.</p>
        </div>
      </div>

      <div className="split">
        <form className="card card-pad" onSubmit={submit}>
          <div className="section-title" style={{ marginTop: 0 }}><h2>Новое обращение</h2></div>
          <div className="field">
            <label htmlFor="rep-type">Категория нарушения</label>
            <select id="rep-type" className="select" value={form.target_type} onChange={set('target_type')}>
              {TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rep-target">{form.target_type === 'user' ? 'Никнейм или ID пользователя' : 'ID объекта'}</label>
            <input id="rep-target" className="input" value={form.target} onChange={set('target')} placeholder={form.target_type === 'user' ? '@username' : 'например 12'} />
          </div>
          <div className="field">
            <label htmlFor="rep-reason">Причина</label>
            <select id="rep-reason" className="select" value={form.reason} onChange={set('reason')}>
              {REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rep-details">Подробности</label>
            <textarea id="rep-details" className="textarea" rows={4} value={form.details} onChange={set('details')} placeholder="Что произошло, ссылки, время" />
          </div>
          <button className="btn btn-primary btn-block" disabled={busy} type="submit">
            <Icon name="flag" size={16} /> {busy ? 'Отправляем…' : 'Отправить жалобу'}
          </button>
        </form>

        <div className="card list-card">
          <div className="card-pad" style={{ paddingBottom: 0 }}><div className="section-title" style={{ marginTop: 0 }}><h2>Мои обращения</h2></div></div>
          {items.length === 0 ? (
            <div className="card-pad dim small">Вы ещё не подавали жалоб.</div>
          ) : items.map((item) => (
            <div key={item.id} className="list-row">
              <span className={`chip ${(STATUS[item.status] || {}).cls || 'gray'}`}>{(STATUS[item.status] || {}).label || item.status}</span>
              <span className="grow">
                <div className="small">{item.target_label}</div>
                <div className="dim small">{item.reason}</div>
              </span>
              <span className="dim small">{fmtDate(item.created_at)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
