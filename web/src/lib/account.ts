import type { Account } from '../types';
import { GUEST_ACCOUNT_ID } from '../types';

/** 账号与登录态存于 localStorage；正文数据按账号分桶（见 store.ts） */

const ACCOUNTS_KEY = 'inkworld:accounts';
const SESSION_KEY = 'inkworld:session';

function bufToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return bufToHex(arr.buffer);
}

/** salt + 密码 → SHA-256 十六进制（纯前端，不可逆） */
export async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bufToHex(digest);
}

export function loadAccounts(): Account[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    const list = raw ? (JSON.parse(raw) as Account[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveAccounts(list: Account[]): void {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
}

export function getCurrentAccountId(): string {
  const id = localStorage.getItem(SESSION_KEY);
  return id && id.length ? id : GUEST_ACCOUNT_ID;
}

export function setCurrentAccountId(id: string): void {
  localStorage.setItem(SESSION_KEY, id);
}

export interface AuthResult {
  ok: boolean;
  account?: Account;
  error?: string;
}

export async function register(username: string, password: string): Promise<AuthResult> {
  username = username.trim();
  if (username.length < 2) return { ok: false, error: '用户名至少 2 个字符' };
  if (password.length < 4) return { ok: false, error: '密码至少 4 位' };
  const list = loadAccounts();
  if (list.some((a) => a.username === username)) return { ok: false, error: '该用户名已被注册' };
  const salt = randomHex(16);
  const hash = await hashPassword(password, salt);
  const account: Account = {
    id: 'u_' + randomHex(8),
    username,
    salt,
    hash,
    createdAt: Date.now(),
  };
  list.push(account);
  saveAccounts(list);
  return { ok: true, account };
}

export async function login(username: string, password: string): Promise<AuthResult> {
  username = username.trim();
  const acc = loadAccounts().find((a) => a.username === username);
  if (!acc) return { ok: false, error: '用户不存在' };
  const hash = await hashPassword(password, acc.salt);
  if (hash !== acc.hash) return { ok: false, error: '密码错误' };
  return { ok: true, account: acc };
}
