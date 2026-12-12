/** API-клиент VEXO SOCIAL. Все данные — с сервера, без локальных заглушек. */

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data || {};
  }
}

export async function api(path, { method = 'GET', body, headers } = {}) {
  const options = {
    method,
    credentials: 'include',
    headers: { ...(headers || {}) },
  };
  if (body !== undefined) {
    if (body instanceof FormData) {
      options.body = body;
    } else {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
  }
  const response = await fetch(`/api${path}`, options);
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!response.ok) {
    throw new ApiError(data.error || 'Не удалось выполнить запрос.', response.status, data);
  }
  return data;
}

/** Тип файла по расширению: телефоны часто отдают пустой file.type. */
const EXT_MIME = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mkv: 'video/x-matroska', avi: 'video/x-msvideo', '3gp': 'video/3gpp', mpg: 'video/mpeg',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg',
  oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
  pdf: 'application/pdf', txt: 'text/plain', zip: 'application/zip',
};

/** Итоговый MIME файла: сначала file.type, затем расширение. */
export function fileMime(file) {
  const declared = String((file && file.type) || '').toLowerCase();
  if (declared && declared !== 'application/octet-stream') return declared;
  const name = String((file && file.name) || '').toLowerCase();
  const ext = name.includes('.') ? name.split('.').pop() : '';
  return EXT_MIME[ext] || declared || 'application/octet-stream';
}

export function uploadFile(file, kind = 'file', onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload?kind=${encodeURIComponent(kind)}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', fileMime(file));
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(String((file && file.name) || 'file')));
    xhr.upload.onprogress = (event) => {
      if (onProgress && event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else if (xhr.status === 413) reject(new ApiError(data.error || 'Файл больше допустимого размера (1,35 ГБ).', 413, data));
      else if (xhr.status === 415) reject(new ApiError('Этот формат файла не поддерживается. Сохраните видео как MP4 и попробуйте снова.', 415, data));
      else reject(new ApiError(data.error || `Ошибка загрузки файла (код ${xhr.status}).`, xhr.status, data));
    };
    xhr.onerror = () => reject(new ApiError('Сеть недоступна во время загрузки.', 0, {}));
    xhr.send(file);
  });
}

/** Загрузка резервной копии базы (.sqlite) телом запроса, с прогрессом. */
export function uploadBackup(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/owner/backups/upload');
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (event) => {
      if (onProgress && event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(data.error || 'Не удалось восстановить базу из файла.', xhr.status, data));
    };
    xhr.onerror = () => reject(new ApiError('Сеть недоступна во время загрузки.', 0, {}));
    xhr.send(file);
  });
}

export const uploadUrl = (url) => (url && url.startsWith('/uploads/') ? url : url || '');
