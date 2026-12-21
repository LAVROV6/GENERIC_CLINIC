/** Thin fetch wrapper: same-origin cookies, CSRF header, typed JSON errors. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, public details?: unknown, public issues?: { path: string; code: string; message: string }[]) {
    super(code);
  }
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

async function request<T>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'ivf-app', ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      ...init,
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  if (!res.ok) {
    const data = ct.includes('json') ? await res.json().catch(() => ({})) : {};
    if (res.status === 401 && !url.startsWith('/auth/login')) onUnauthorized?.();
    throw new ApiError(res.status, data.error ?? (res.status === 403 ? 'forbidden' : 'generic'), data.details, data.issues);
  }
  return (ct.includes('json') ? res.json() : (res.blob() as unknown)) as Promise<T>;
}

export const api = {
  get: <T,>(url: string) => request<T>('GET', url),
  post: <T,>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  patch: <T,>(url: string, body: unknown) => request<T>('PATCH', url, body),
  put: <T,>(url: string, body: unknown) => request<T>('PUT', url, body),
  del: <T,>(url: string) => request<T>('DELETE', url),
  upload: <T,>(url: string, form: FormData) => request<T>('POST', url, form),
};

/** Downloads a binary response (PDF, ZIP, XLSX) and saves it with the server-provided file name. */
export async function downloadFile(method: 'GET' | 'POST', url: string, body?: unknown) {
  const res = await fetch(`/api${url}`, {
    method,
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'ivf-app', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.error ?? 'generic');
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const name = decodeURIComponent(cd.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? cd.match(/filename="([^"]+)"/)?.[1] ?? 'download');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Opens a protected file (PDF/image) in a new tab via a blob URL — never a public URL. */
export async function openFile(url: string) {
  const win = window.open('', '_blank');
  const res = await fetch(`/api${url}`, { credentials: 'same-origin', headers: { 'X-Requested-With': 'ivf-app' } });
  if (!res.ok) { win?.close(); throw new ApiError(res.status, 'generic'); }
  const blobUrl = URL.createObjectURL(await res.blob());
  if (win) win.location.href = blobUrl; else window.open(blobUrl, '_blank');
}
