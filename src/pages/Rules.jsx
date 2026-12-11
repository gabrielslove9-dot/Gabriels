import React, { useMemo, useState } from 'react';
import { api } from '../api';
import { useApp } from '../store';
import { Empty, Icon, Spinner, fmtDate, useLoad } from '../components/ui';

const STATUS_LABEL = { published: 'Опубликовано', draft: 'Черновик' };

export default function Rules() {
  const { user, toast } = useApp();
  const { data, loading, error, reload } = useLoad(() => api('/rules'), []);
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState({});

  const sections = useMemo(() => {
    const list = (data && data.sections) || [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list
      .map((section) => ({
        ...section,
        items: (section.items || []).filter((item) => `${item.title} ${item.body}`.toLowerCase().includes(q)),
      }))
      .filter((section) => (section.items || []).length > 0 || section.name.toLowerCase().includes(q));
  }, [data, query]);

  const markRead = async () => {
    const items = [];
    (data.sections || []).forEach((section) => (section.items || []).forEach((item) => items.push(item.id)));
    try {
      for (const id of items) await api(`/rules/${id}/read`, { method: 'POST' });
      toast('Отмечено: вы ознакомились с правилами VEXO.', 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (loading) return <Spinner label="Загружаем правила VEXO…" />;
  if (error) return <Empty icon="lock" title="Правила недоступны" text={error.message} action={<button className="btn btn-ghost" onClick={reload}>Повторить</button>} />;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Правила VEXO</h1>
          <p className="dim small">Общие нормы платформы, общения, публикаций, сообщений и трансляций.</p>
        </div>
        {user ? <button className="btn btn-ghost btn-sm" onClick={markRead}><Icon name="check" size={16} /> Я прочитал(а)</button> : null}
      </div>

      {data.closed ? (
        <div className="card card-pad notice-card">
          <strong>Раздел временно закрыт администрацией.</strong>
          <div className="small dim mt-8">Правила временно недоступны для чтения. Следите за уведомлениями.</div>
        </div>
      ) : null}

      {data.notice ? <div className="card card-pad notice-card"><strong>Объявление</strong><div className="small mt-8">{data.notice}</div></div> : null}

      <div className="card card-pad mt-16">
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="rules-search">Поиск по правилам</label>
          <input id="rules-search" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Например: спам, авторские права, стримы" />
        </div>
        <div className="small dim mt-8">Всего пунктов: {data.total || 0}</div>
      </div>

      {sections.length === 0 ? (
        <Empty icon="file" title="Правил пока нет" text="Администрация ещё не опубликовала правила." />
      ) : sections.map((section) => (
        <section key={section.key} className="card card-pad mt-16">
          <div className="section-title" style={{ marginTop: 0 }}>
            <h2>{section.name}</h2>
            <span className="chip gray">{section.items.length} п.</span>
          </div>
          {section.closed ? <div className="chip red">Раздел временно закрыт</div> : null}
          {section.notice ? <div className="small dim mt-8">{section.notice}</div> : null}
          <div className="rules-list">
            {section.items.map((item) => (
              <article key={item.id} className="rule-item">
                <button
                  type="button"
                  className="rule-head"
                  aria-expanded={Boolean(opened[item.id])}
                  onClick={() => setOpened((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                >
                  <span className="rule-title">{item.title}</span>
                  <span className="rule-meta">
                    {item.status && item.status !== 'published' ? <span className="chip gray">{STATUS_LABEL[item.status] || item.status}</span> : null}
                    <span className="dim small">в. {item.version}</span>
                    <Icon name={opened[item.id] ? 'chevronUp' : 'chevronDown'} size={16} />
                  </span>
                </button>
                {opened[item.id] ? (
                  <div className="rule-body">
                    {String(item.body || '').split('\n').filter(Boolean).map((line, index) => (
                      <p key={index} className="small">{line}</p>
                    ))}
                    <div className="dim small mt-8">Обновлено: {fmtDate(item.updated_at)}</div>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
