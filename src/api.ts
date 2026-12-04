import type { Workspace } from '../shared/types';
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: any,
  ) {
    super(message);
  }
}
const session = sessionStorage.getItem('fragment-session') || crypto.randomUUID();
sessionStorage.setItem('fragment-session', session);
const apiRoot = `${import.meta.env.BASE_URL}api`;
export function workspace(): Workspace {
  return localStorage.getItem('fragment-workspace') === 'demo' ? 'demo' : 'real';
}
export async function request<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(apiRoot + path, {
    ...options,
    headers: {
      'x-fragment-workspace': workspace(),
      'x-fragment-session': session,
      ...(options.body && !(options.body instanceof FormData)
        ? { 'content-type': 'application/json' }
        : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    let body: any;
    try {
      body = await response.json();
    } catch {
      body = { error: '服务暂时不可用，请稍后重试' };
    }
    throw new ApiError(response.status, body.error, body.details);
  }
  return response.json();
}
export const post = <T = any>(path: string, data: unknown = {}) =>
  request<T>(path, { method: 'POST', body: JSON.stringify(data) });
export const patch = <T = any>(
  entity: string,
  value: { id: string; version: number },
  changes: unknown,
) =>
  request<T>(`/${entity}/${value.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ ...(changes as object), version: value.version }),
  });
export async function download(path: string, name?: string): Promise<void> {
  const response = await fetch(apiRoot + path, {
    headers: { 'x-fragment-workspace': workspace(), 'x-fragment-session': session },
  });
  if (!response.ok) throw new Error((await response.json()).error || '下载失败');
  const blob = await response.blob(),
    url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name || `fragment-box-${Date.now()}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
