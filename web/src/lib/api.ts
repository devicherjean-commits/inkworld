/**
 * 云端 API 层（多端互通）。
 * 模式判定：部署在服务器（非 localhost）→ 自动云端模式（同源 /api）；
 * 本地开发（localhost）→ 本地模式（数据存浏览器）。
 * 可用 localStorage['inkworld:api'] 手动指定后端地址（如 'http://1.2.3.4:4000'）。
 */
export const API_BASE: string | null = (() => {
  try {
    const manual = localStorage.getItem('inkworld:api');
    if (manual !== null) return manual === '' ? null : manual.replace(/\/+$/, '');
    const h = location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '' ? null : '';
  } catch {
    return null;
  }
})();

export const isCloud = API_BASE !== null;

function getToken() {
  try { return localStorage.getItem('inkworld:token') || ''; } catch { return ''; }
}
export function setToken(t: string | null) {
  try {
    if (t) localStorage.setItem('inkworld:token', t);
    else localStorage.removeItem('inkworld:token');
  } catch { /* ignore */ }
}
export function getCloudUser(): string | null {
  try { return localStorage.getItem('inkworld:user'); } catch { return null; }
}
export function setCloudUser(u: string | null) {
  try {
    if (u) localStorage.setItem('inkworld:user', u);
    else localStorage.removeItem('inkworld:user');
  } catch { /* ignore */ }
}

export async function api(path: string, opts: { method?: string; body?: unknown } = {}) {
  const res = await fetch(API_BASE + path, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    let msg = '请求失败 (' + res.status + ')';
    let data: unknown = null;
    try {
      const j = await res.json();
      if (j && j.error) msg = j.error;
      data = j;
    } catch { /* ignore */ }
    if (res.status === 401) {
      setToken(null);
      setCloudUser(null);
    }
    const err = new Error(msg) as Error & { data?: unknown; status?: number };
    err.data = data;
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/** 图片上传到服务器，返回可直接引用的 src（/uploads/...） */
export async function uploadImage(file: File): Promise<{ src: string }> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(API_BASE + '/api/upload', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + getToken() },
    body: fd,
  });
  if (!res.ok) {
    let msg = '图片上传失败 (' + res.status + ')';
    try {
      const j = await res.json();
      if (j && j.error) msg = j.error;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}

export async function deleteUpload(src: string) {
  try {
    const name = String(src).split('/').pop() || '';
    if (!name) return;
    await fetch(API_BASE + '/api/upload/' + encodeURIComponent(name), {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + getToken() },
    });
  } catch { /* ignore */ }
}

// ---------- 公开分享（与用户私有 db 隔离） ----------
/** 创建分享：提交元数据 + 内容快照 */
export async function createShareApi(payload: unknown) {
  return api('/api/share', { method: 'POST', body: payload });
}
/** 公开读取分享内容（无需登录）。支持带访问密码（?pwd=）。
 *  注意：不使用通用 api()，避免 401 时误清用户登录态。 */
export class ShareError extends Error {
  code: string;
  title?: string;
  constructor(code: string, title?: string) {
    super(code);
    this.code = code;
    this.title = title;
  }
}
export async function getShareApi(id: string, pwd?: string) {
  const url =
    API_BASE + '/api/share/' + encodeURIComponent(id) + (pwd ? '?pwd=' + encodeURIComponent(pwd) : '');
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    let code = 'not_found';
    let title: string | undefined;
    try {
      const j = await res.json();
      if (j && j.error) code = j.error;
      if (j && j.title) title = j.title;
    } catch { /* ignore */ }
    throw new ShareError(code, title);
  }
  return res.json();
}
/** 更新分享（密码 / 标题 / 过期） */
export async function updateShareApi(id: string, patch: unknown) {
  return api('/api/share/' + encodeURIComponent(id), { method: 'PUT', body: patch });
}
/** 撤销分享 */
export async function revokeShareApi(id: string) {
  return api('/api/share/' + encodeURIComponent(id) + '/revoke', { method: 'PUT' });
}
/** 删除分享 */
export async function deleteShareApi(id: string) {
  return api('/api/share/' + encodeURIComponent(id), { method: 'DELETE' });
}

/** 公开：查询注册配置（是否要邀请码 + 开放注册模式的算术验证码题目） */
export interface SignupConfig {
  signupCodeRequired: boolean;
  captcha: { id: string; q: string } | null;
}
export async function getSignupConfig(): Promise<SignupConfig> {
  return api('/api/signup-config');
}
