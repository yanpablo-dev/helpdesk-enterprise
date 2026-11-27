// Cliente da API: guarda o token e converte erros em mensagens legíveis.
const KEY = 'helpdesk.token';

export const session = {
  get token() {
    try { return localStorage.getItem(KEY); } catch { return null; }
  },
  set token(v) {
    try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* armazenamento indisponível */ }
  },
};

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function api(path, { method = 'GET', body, form, raw } = {}) {
  const headers = {};
  if (session.token) headers.authorization = `Bearer ${session.token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`/api${path}`, { method, headers, body: payload });
  if (res.status === 401 && !path.startsWith('/auth/login')) onUnauthorized();
  if (raw && res.ok) return res;
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return data;
}

export async function downloadAttachment(att) {
  const res = await api(`/attachments/${att.id}`, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = att.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
