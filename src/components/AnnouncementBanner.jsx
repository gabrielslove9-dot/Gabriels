import React, { useEffect, useState } from 'react';
import { api } from '../api';

/**
 * Объявление владельца в разделе «Главное».
 * Полоска не исчезает сама по таймеру: она висит всё время, пока вы в ленте.
 * Каждый новый заход в «Главное» показывает её снова.
 * Текст и окно показа задаёт владелец в OWNER PANEL → «Объявления».
 */
export default function AnnouncementBanner() {
  const [item, setItem] = useState(null);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => {
      api('/announcements/active')
        .then((data) => {
          if (!alive) return;
          if (data && data.item && data.item.text) setItem(data.item);
          else setItem(null);
        })
        .catch(() => { /* объявление не критично для работы сайта */ });
    };
    load();
    const timer = setInterval(load, 20000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  if (!item || closed) return null;

  return (
    <div className="announce-inline" role="status" aria-live="polite">
      <span className="announce-icon" aria-hidden="true">📢</span>
      <div className="announce-body">
        {item.title ? <b>{item.title}</b> : null}
        <span>{item.text}</span>
      </div>
      <button type="button" className="announce-close" onClick={() => setClosed(true)} aria-label="Скрыть объявление">×</button>
    </div>
  );
}
