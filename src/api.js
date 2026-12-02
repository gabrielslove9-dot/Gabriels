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

export function uploadFile(file, kind = 'file', onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload?kind=${encodeURIComponent(kind)}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (event) => {
      if (onProgress && event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(data.error || 'Ошибка загрузки файла.', xhr.status, data));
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
