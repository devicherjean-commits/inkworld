/**
 * 图片资源层：原图存 IndexedDB，不做任何压缩。
 * 编辑器内以 asset:<id> 作为持久化 src，运行时解析为 objectURL。
 * 生产环境可无缝替换为对象存储（OSS/S3）+ CDN：只需改写 putAsset / resolveAsset。
 * 图片按账号隔离到不同的 IndexedDB 库（setAssetScope）。
 */
import { createStore, del, get, set } from 'idb-keyval';
import { nanoid } from 'nanoid';
import { GUEST_ACCOUNT_ID } from '../types';
import { deleteUpload, isCloud, uploadImage } from './api';

const PREFIX = 'asset:';
const urlCache = new Map<string, string>();

/** 图片按账号隔离到不同的 IndexedDB 库 */
let assetStore = createStore('inkworld-assets', GUEST_ACCOUNT_ID);

/** 切换账号时调用，切换底层 IndexedDB 并清空内存缓存（云端模式无本地图片库） */
export function setAssetScope(accountId: string) {
  if (isCloud) return;
  assetStore = createStore('inkworld-assets', accountId);
  urlCache.clear();
}

export interface AssetMeta {
  id: string;
  name: string;
  type: string;
  size: number;
  width: number;
  height: number;
}

/** 存入原图，返回 asset:<id>（云端模式：上传到服务器，返回 /uploads/...） */
export async function putAsset(file: File | Blob, name = 'image'): Promise<{ src: string; meta: AssetMeta }> {
  if (isCloud) {
    const dim = await readDimension(file);
    const { src } = await uploadImage(file as File);
    const meta: AssetMeta = {
      id: src,
      name,
      type: file.type || 'image/png',
      size: file.size,
      width: dim.width,
      height: dim.height,
    };
    return { src, meta };
  }
  const id = nanoid(12);
  const dim = await readDimension(file);
  const meta: AssetMeta = {
    id,
    name,
    type: file.type || 'image/png',
    size: file.size,
    width: dim.width,
    height: dim.height,
  };
  await set(`ink.asset.${id}`, file, assetStore);
  await set(`ink.assetmeta.${id}`, meta, assetStore);
  urlCache.set(id, URL.createObjectURL(file));
  return { src: PREFIX + id, meta };
}

/** 解析 asset:<id> → 可用于 <img src> 的 URL */
export async function resolveAsset(src: string): Promise<string> {
  if (!src.startsWith(PREFIX)) return src;
  const id = src.slice(PREFIX.length);
  const cached = urlCache.get(id);
  if (cached) return cached;
  const blob = await get<Blob>(`ink.asset.${id}`, assetStore);
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  urlCache.set(id, url);
  return url;
}

export function peekAsset(src: string): string | undefined {
  if (!src.startsWith(PREFIX)) return src;
  return urlCache.get(src.slice(PREFIX.length));
}

export async function getAssetBlob(src: string): Promise<Blob | undefined> {
  if (!src.startsWith(PREFIX)) return undefined;
  return get<Blob>(`ink.asset.${src.slice(PREFIX.length)}`, assetStore);
}

export async function removeAsset(src: string) {
  if (isCloud) {
    if (src.startsWith('/uploads/') || src.startsWith('http')) await deleteUpload(src);
    return;
  }
  if (!src.startsWith(PREFIX)) return;
  const id = src.slice(PREFIX.length);
  await del(`ink.asset.${id}`, assetStore);
  await del(`ink.assetmeta.${id}`, assetStore);
  const u = urlCache.get(id);
  if (u) URL.revokeObjectURL(u);
  urlCache.delete(id);
}


/** 把文档 JSON 中所有 asset: 引用预解析成 objectURL（渲染前调用） */
export async function hydrateDoc<T>(doc: T): Promise<T> {
  const srcs = collectSrc(doc);
  await Promise.all(srcs.filter((s) => s.startsWith(PREFIX)).map((s) => resolveAsset(s)));
  return mapSrc(doc, (s) => (s.startsWith(PREFIX) ? peekAsset(s) || s : s)) as T;
}

/** 把 objectURL 还原回 asset: 引用（保存前调用） */
export function dehydrateDoc<T>(doc: T): T {
  const reverse = new Map<string, string>();
  urlCache.forEach((url, id) => reverse.set(url, PREFIX + id));
  return mapSrc(doc, (s) => reverse.get(s) ?? s) as T;
}

/** 转为 dataURL，用于导出自包含 HTML */
export async function toDataUrl(src: string): Promise<string> {
  const blob = await getAssetBlob(src);
  if (!blob) return src;
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.readAsDataURL(blob);
  });
}

export function collectSrc(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out;
  const n = node as Record<string, unknown>;
  const attrs = n.attrs as Record<string, unknown> | undefined;
  if (attrs && typeof attrs.src === 'string') out.push(attrs.src);
  const content = n.content as unknown[] | undefined;
  if (Array.isArray(content)) content.forEach((c) => collectSrc(c, out));
  return out;
}

function mapSrc(node: unknown, fn: (s: string) => string): unknown {
  if (Array.isArray(node)) return node.map((n) => mapSrc(n, fn));
  if (!node || typeof node !== 'object') return node;
  const n = { ...(node as Record<string, unknown>) };
  if (n.attrs && typeof (n.attrs as Record<string, unknown>).src === 'string') {
    const attrs = { ...(n.attrs as Record<string, unknown>) };
    attrs.src = fn(attrs.src as string);
    n.attrs = attrs;
  }
  if (Array.isArray(n.content)) n.content = n.content.map((c) => mapSrc(c, fn));
  return n;
}

async function readDimension(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve({ width: 0, height: 0 });
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}
