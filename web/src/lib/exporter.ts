/** 导出：自包含 HTML（图片内联 dataURL）/ 全量 JSON 备份 / PNG 长图 */
import { type DB, type Entry, type PageStyle, fontCss } from '../types';
import { collectSrc, toDataUrl } from './assets';
import { renderDocToHtml, renderGraphSvg, renderTimelineHtml } from './render';
import { toPng } from 'html-to-image';

function download(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const SHADOWS = ['none', '0 1px 4px rgba(58,58,56,.1)', '0 4px 14px rgba(58,58,56,.13)', '0 10px 30px rgba(58,58,56,.18)'];
const imgShadow = (lvl: number) => SHADOWS[lvl] ?? 'none';

/** 导出页样式 CSS（HTML 导出与 PNG 导出共用） */
function styleCss(s: PageStyle): string {
  return `
  body{margin:0;background:${s.background};color:${s.textColor};font-family:${fontCss(s.fontFamily)};
    font-size:${s.fontSize}px;line-height:${s.lineHeight};}
  .wrap{max-width:${s.maxWidth || 900}px;margin:0 auto;padding:44px 22px 80px;}
  h1.t{font-size:2em;margin:0 0 .2em;line-height:1.3}
  .meta{color:#9a948a;font-size:12px;margin-bottom:1.6em}
  .doc>*+*{margin-top:${s.paragraphSpacing}px}
  .doc p{margin:0}
  .doc h1{font-size:1.7em;margin:1.1em 0 0}
  .doc h2{font-size:1.35em;margin:1em 0 0;border-bottom:1px solid rgba(0,0,0,.08);padding-bottom:.24em}
  .doc h3{font-size:1.12em;margin:.85em 0 0}
  .doc blockquote{border-left:3px solid #8fa6b8;padding:.1em 0 .1em .95em;color:#6b665e;margin:0}
  .doc hr{border:none;height:1px;background:rgba(0,0,0,.1);margin:1.7em 0}
  .doc ul,.doc ol{padding-left:1.35em;margin:0}
  .doc mark{background:rgba(201,183,156,.42);padding:.05em .15em;border-radius:3px}
  .doc code{background:rgba(0,0,0,.055);padding:.1em .35em;border-radius:4px;font-size:.9em}
  .doc a{color:#5f7f96}
  figure{margin:0;line-height:0}
  figure.float-left{float:left;width:42%;margin:4px 22px 12px 0}
  figure.float-right{float:right;width:42%;margin:4px 0 12px 22px}
  figure.float-none{clear:both;text-align:center}
  figure img{max-width:100%;height:auto;border-radius:${s.imageRadius}px;
    box-shadow:${imgShadow(s.imageShadow)}}
  figcaption{font-size:11.5px;color:#9a948a;text-align:center;margin-top:6px;line-height:1.5}
  .foot{clear:both;text-align:center;color:#9a948a;font-size:11.5px;padding-top:46px}
  @media(max-width:640px){figure.float-left,figure.float-right{float:none;width:100%;margin:12px 0}}`;
}

/** 把 asset: 全部解析为 dataURL 的映射（导出前准备，保证离线可看） */
async function resolveImageMap(entry: Entry): Promise<Map<string, string>> {
  const srcs = [...new Set(collectSrc(entry.content).filter((s) => s.startsWith('asset:')))];
  const map = new Map<string, string>();
  await Promise.all(srcs.map(async (s) => map.set(s, await toDataUrl(s))));
  return map;
}

export async function exportEntryHtml(db: DB, entryId: string) {
  const entry = db.nodes[entryId] as Entry;
  if (!entry || entry.kind !== 'entry') return;

  const map = await resolveImageMap(entry);
  const body = renderDocToHtml(entry.content, db, (s) => map.get(s) ?? s);
  const s = db.pageStyle;
  const html = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(entry.title)}</title>
<meta property="og:title" content="${esc(entry.title)}">
<meta property="og:description" content="${esc(entry.summary)}">
<meta property="og:type" content="article">
<style>${styleCss(s)}</style></head>
<body><div class="wrap">
<h1 class="t">${esc(entry.title)}</h1>
<div class="meta">${entry.tags.map((t) => '#' + esc(t)).join(' ')}</div>
<div class="doc">${body}</div>
<div class="foot">由 墨界 InkWorld 导出 · ${new Date().toLocaleDateString('zh-CN')}</div>
</div></body></html>`;

  download(`${entry.title || '无题'}.html`, html, 'text/html;charset=utf-8');
}

/** 导出当前篇为 PNG 长图（离屏渲染 + html-to-image） */
export async function exportEntryPng(db: DB, entryId: string) {
  const entry = db.nodes[entryId] as Entry;
  if (!entry || entry.kind !== 'entry') return;

  const map = await resolveImageMap(entry);
  const body = renderDocToHtml(entry.content, db, (s) => map.get(s) ?? s);
  const s = db.pageStyle;
  const width = Math.min(s.maxWidth || 900, 900) + 44;

  const holder = document.createElement('div');
  holder.style.cssText = `position:fixed;left:0;top:0;pointer-events:none;width:${width}px;background:${s.background};z-index:-1;`;
  holder.innerHTML = `<style>${styleCss(s)}</style><div class="wrap">
<h1 class="t">${esc(entry.title)}</h1>
<div class="meta">${entry.tags.map((t) => '#' + esc(t)).join(' ')}</div>
<div class="doc">${body}</div>
<div class="foot">由 墨界 InkWorld 导出 · ${new Date().toLocaleDateString('zh-CN')}</div>
</div>`;
  document.body.appendChild(holder);
  try {
    await (document.fonts?.ready ?? Promise.resolve());
    await new Promise((r) => setTimeout(r, 300));
    const dataUrl = await toPng(holder, { pixelRatio: 2, backgroundColor: s.background, width });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${entry.title || '无题'}.png`;
    a.click();
  } finally {
    holder.remove();
  }
}

export function exportJson(db: DB) {
  download(`inkworld-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(db, null, 2), 'application/json');
}

/** 导出关系网为 PNG 长图 */
export async function exportGraphPng(db: DB, graphId: string) {
  const g = db.graphs[graphId];
  if (!g) return;
  const svg = renderGraphSvg(db, graphId);
  if (!svg) return;
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;width:1048px;background:#fff;z-index:-1;';
  holder.innerHTML = `<div style="width:1000px;margin:0 auto;background:#fff;padding:28px 24px;font-family:var(--serif,'Noto Serif SC',serif)">
    <h1 style="font-size:22px;margin:0 0 4px;color:#3A3A38">${esc(g.name)}</h1>
    <div style="font-size:12px;color:#9a948a;margin-bottom:16px">人物关系网 · 由 墨界 InkWorld 导出</div>
    <div style="width:100%">${svg}</div>
  </div>`;
  document.body.appendChild(holder);
  try {
    await (document.fonts?.ready ?? Promise.resolve());
    await new Promise((r) => setTimeout(r, 300));
    const dataUrl = await toPng(holder, { pixelRatio: 2, backgroundColor: '#fff', width: 1048 });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${g.name || '关系网'}.png`;
    a.click();
  } finally {
    holder.remove();
  }
}

/** 导出时间轴为 PNG 长图 */
export async function exportTimelinePng(db: DB, timelineId: string) {
  const t = db.timelines[timelineId];
  if (!t) return;
  const html = renderTimelineHtml(db, timelineId);
  if (!html) return;
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;width:1048px;background:#fff;z-index:-1;';
  holder.innerHTML = `<div style="width:1000px;margin:0 auto;background:#fff;padding:28px 24px;font-family:var(--serif,'Noto Serif SC',serif)">
    <h1 style="font-size:22px;margin:0 0 4px;color:#3A3A38">${esc(t.name)}</h1>
    <div style="font-size:12px;color:#9a948a;margin-bottom:16px">时间轴 · 由 墨界 InkWorld 导出</div>
    <style>
      .tlbox{border:1px solid var(--line);border-radius:12px;padding:14px;background:#fbfaf8;overflow:hidden}
      .tll{display:flex;align-items:center;gap:10px;min-height:56px;border-bottom:1px dashed var(--line)}
      .tll:last-child{border-bottom:none}
      .tlh{width:118px;flex:0 0 118px;display:flex;align-items:center;gap:6px;font-size:12px;font-weight:500}
      .tlh i{width:8px;height:8px;border-radius:50%;flex:0 0 8px}
      .tlh em{font-size:9.5px;color:var(--ink-3);font-style:normal}
      .tlt{position:relative;flex:1;height:52px;min-width:420px}
      .tlbase{position:absolute;left:0;right:0;top:26px;height:2px;opacity:.25}
      .tle{position:absolute;top:26px;transform:translateY(-50%);background:#fff;border:1px solid var(--line);
        border-left:3px solid;border-radius:6px;padding:4px 8px;font-size:11px;white-space:nowrap;box-shadow:0 1px 2px rgba(58,58,56,.05)}
      .tle b{display:block;font-weight:500}
      .tle span{font-size:9.5px;color:var(--ink-3)}
    </style>
    ${html}
  </div>`;
  document.body.appendChild(holder);
  try {
    await (document.fonts?.ready ?? Promise.resolve());
    await new Promise((r) => setTimeout(r, 300));
    const dataUrl = await toPng(holder, { pixelRatio: 2, backgroundColor: '#fff', width: 1048 });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${t.name || '时间轴'}.png`;
    a.click();
  } finally {
    holder.remove();
  }
}

export function esc(s: string) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
