import React, { useEffect, useState } from 'react';
import { api } from '../api';

/**
 * Объявление владельца: показывается каждому посетителю заданное число секунд.
 * Текст, длительность и окно времени задаёт владелец в OWNER PANEL.
 */
export default function AnnouncementBanner() {
  const [item, setItem] = useState(null);
  const [left, setLeft] = useState(0);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    let alive = true;
    api('/announcements/active')
      .then((data) => {
        if (!alive || !data || !data.item || !data.item.text) return;
        setItem(data.item);
        setLeft(Math.max(3, Number(data.item.seconds) || 8));
      })
      .catch(() => { /* объявление не критично для работы сайта */ });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!item || closed || left <= 0) return undefined;
    const timer = setTimeout(() => setLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [item, closed, left]);

  if (!item || closed || left <= 0) return null;

  return (
    <div className="announce-bar" role="status" aria-live="polite">
      <div className="announce-body">
        {item.title ? <b>{item.title}</b> : null}
        <span>{item.text}</span>
      </div>
      <span className="announce-timer">{left}</span>
      <button type="button" className="announce-close" onClick={() => setClosed(true)} aria-label="Закрыть объявление">×</button>
    </div>
  );
}
