/** Tiptap JSON → HTML（导出 & 只读分享共用，SSR 友好，不依赖编辑器实例） */
import { type DB } from '../types';

const escape = (s: string) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// —— 安全清洗：只读分享页渲染的是「他人/不可信」内容，必须过滤 XSS 载体 ——

// 仅允许安全协议，杜绝 javascript:/data: 等可执行链接（即使 rel=noopener 也拦不住 javascript:）
function safeHref(href: unknown): string {
  const h = String(href ?? '').trim();
  if (!h || h === '#') return '#';
  if (/^(https?:|mailto:|tel:|ftp:)/i.test(h)) return h;
  if (/^(\/|\.\/|\.\.\/|#)/.test(h)) return h; // 相对路径 / 锚点
  return '#';
}
// 仅允许十六进制或 rgb/hsl 颜色，防止颜色字段注入样式或属性
function safeColor(v: unknown): string {
  if (typeof v !== 'string') return '';
  const t = v.trim();
  return /^#[0-9a-fA-F]{3,8}$|^rgba?\([^()]*\)$|^hsla?\([^()]*\)$/i.test(t) ? t : '';
}
// 字体族：去掉可破坏样式的引号 / 括号 / 分号
function safeFontFamily(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/["'();<>]/g, '').slice(0, 80);
}
// 字号：仅 数字 + 合法单位
function safeFontSize(v: unknown): string {
  if (typeof v !== 'string') return '';
  const t = v.trim();
  return /^\d+(\.\d+)?(px|em|rem|%)$/.test(t) ? t : '';
}
// 对齐：白名单
function safeAlign(v: unknown): string {
  return v === 'center' || v === 'right' || v === 'justify' ? v : 'left';
}
// 数值兜底（防止 width 之类字段注入）
function safeNum(v: unknown, dflt: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

type SrcMapper = (src: string) => string;

interface Ctx {
  db: DB;
  mapSrc: SrcMapper;
  /** 只读页内跳转：生成 #entry-<id> 锚点；导出时降级为纯文本 */
  anchorLinks: boolean;
}

export function renderDocToHtml(doc: unknown, db: DB, mapSrc: SrcMapper = (s) => s, anchorLinks = false): string {
  const ctx: Ctx = { db, mapSrc, anchorLinks };
  const d = doc as { content?: unknown[] };
  return (d?.content ?? []).map((n) => renderNode(n, ctx)).join('');
}

function renderNode(node: unknown, ctx: Ctx): string {
  if (!node || typeof node !== 'object') return '';
  const n = node as any;
  const kids = (n.content ?? []).map((c: unknown) => renderNode(c, ctx)).join('');
  const alignVal = safeAlign(n.attrs?.textAlign);
  const align = alignVal !== 'left' ? ` style="text-align:${alignVal}"` : '';

  switch (n.type) {
    case 'paragraph':
      return `<p${align}>${kids || '<br>'}</p>`;
    case 'heading':
      return `<h${n.attrs?.level ?? 2}${align}>${kids}</h${n.attrs?.level ?? 2}>`;
    case 'bulletList': {
      const marker = n.attrs?.marker && n.attrs.marker !== 'disc' ? ` data-marker="${escape(n.attrs.marker)}"` : '';
      return `<ul${marker}>${kids}</ul>`;
    }
    case 'orderedList':
      return `<ol>${kids}</ol>`;
    case 'listItem':
      return `<li>${kids}</li>`;
    case 'blockquote':
      return `<blockquote>${kids}</blockquote>`;
    case 'horizontalRule':
      return '<hr>';
    case 'codeBlock':
      return `<pre><code>${escape(textOf(n))}</code></pre>`;
    case 'hardBreak':
      return '<br>';
    case 'image': {
      const float = n.attrs?.float ?? 'none';
      const width = safeNum(n.attrs?.width, 100);
      const src = ctx.mapSrc(n.attrs?.src ?? '');
      const cap = n.attrs?.caption || n.attrs?.alt || '';
      const styleW = float === 'none' ? '' : ` style="width:${width}%"`;
      return `<figure class="float-${float}"${styleW}><img src="${escape(src)}" alt="${escape(n.attrs?.alt ?? '')}" loading="lazy">${
        cap ? `<figcaption>${escape(cap)}</figcaption>` : ''
      }</figure>`;
    }
    case 'text': {
      let out = escape(n.text ?? '');
      const marks: any[] = n.marks ?? [];
      for (const m of marks) {
        switch (m.type) {
          case 'bold': out = `<strong>${out}</strong>`; break;
          case 'italic': out = `<em>${out}</em>`; break;
          case 'underline': out = `<u>${out}</u>`; break;
          case 'strike': out = `<s>${out}</s>`; break;
          case 'code': out = `<code>${out}</code>`; break;
          case 'highlight': out = `<mark>${out}</mark>`; break;
          case 'link': out = `<a href="${escape(safeHref(m.attrs?.href))}" target="_blank" rel="noopener">${out}</a>`; break;
          case 'entryLink': {
            const eid = m.attrs?.entryId;
            const target = eid ? ctx.db.nodes[eid] : undefined;
            if (ctx.anchorLinks && target) out = `<a class="entry-link" href="#entry-${escape(eid)}" data-entry="${escape(eid)}">${out}</a>`;
            else if (target) out = `<span class="entry-link-static" title="${escape((target as any).title ?? '')}">${out}</span>`;
            break;
          }
          case 'textStyle': {
            const st: string[] = [];
            const ff = safeFontFamily(m.attrs?.fontFamily);
            if (ff) st.push(`font-family:${ff}`);
            const fs = safeFontSize(m.attrs?.fontSize);
            if (fs) st.push(`font-size:${fs}`);
            const fc = safeColor(m.attrs?.color);
            if (fc) st.push(`color:${fc}`);
            if (st.length) out = `<span style="${st.join(';')}">${out}</span>`;
            break;
          }
        }
      }
      return out;
    }
    default:
      return kids;
  }
}

function textOf(n: any): string {
  if (n.type === 'text') return n.text ?? '';
  return (n.content ?? []).map(textOf).join('');
}

/** 关系网 → 静态 SVG（只读页用，无需 JS） */
export function renderGraphSvg(db: DB, graphId: string): string {
  const g = db.graphs[graphId];
  if (!g || !g.nodes.length) return '';
  const NW = 128, NH = 40, PAD = 40;
  const xs = g.nodes.map((n) => n.x), ys = g.nodes.map((n) => n.y);
  const minX = Math.min(...xs) - PAD, minY = Math.min(...ys) - PAD;
  const w = Math.max(...xs) + NW + PAD - minX;
  const h = Math.max(...ys) + NH + PAD - minY;
  const META: Record<string, { color: string; dash: string }> = {
    family: { color: '#9AAE9B', dash: '' },
    hostile: { color: '#C08B84', dash: '6 4' },
    romance: { color: '#C6A2A6', dash: '2 4' },
    ally: { color: '#8FA6B8', dash: '' },
    custom: { color: '#A9A69E', dash: '4 3' },
  };
  const map = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
  const edges = g.edges
    .map((e) => {
      const a = map[e.source], b = map[e.target];
      if (!a || !b) return '';
      const m = META[e.type] ?? META.custom;
      const x1 = a.x + NW / 2 - minX, y1 = a.y + NH / 2 - minY;
      const x2 = b.x + NW / 2 - minX, y2 = b.y + NH / 2 - minY;
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      const lbl = e.label
        ? `<rect x="${mx - e.label.length * 5.6 - 4}" y="${my - 9}" width="${e.label.length * 11.2 + 8}" height="18" rx="9" fill="#fbfaf8"/>
           <text x="${mx}" y="${my + 4}" text-anchor="middle" font-size="10.5" fill="#6b665e">${escape(e.label)}</text>`
        : '';
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${m.color}" stroke-width="2" stroke-dasharray="${m.dash}"/>${lbl}`;
    })
    .join('');
  const nodes = g.nodes
    .map((n) => {
      const x = n.x - minX, y = n.y - minY;
      const label = n.label.length > 8 ? n.label.slice(0, 8) + '…' : n.label;
      const inner = `<rect width="${NW}" height="${NH}" rx="10" fill="${escape(safeColor(n.color) || '#ccc')}"/>
        <text x="${NW / 2}" y="${NH / 2 + 4.5}" text-anchor="middle" font-size="12.5" fill="#fff">${escape(label)}</text>`;
      return n.entryId
        ? `<a href="#entry-${escape(n.entryId)}"><g transform="translate(${x},${y})">${inner}</g></a>`
        : `<g transform="translate(${x},${y})">${inner}</g>`;
    })
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width:${w}px;font-family:system-ui,-apple-system,sans-serif">${edges}${nodes}</svg>`;
}

/** 时间轴 → 静态 HTML（只读页用） */
export function renderTimelineHtml(db: DB, boardId: string): string {
  const b = db.timelines[boardId];
  if (!b || !b.events.length) return '';
  const ats = b.events.map((e) => e.at);
  const min = Math.min(...ats), max = Math.max(...ats);
  const span = Math.max(1, max - min);
  const lines = b.lines
    .map((l) => {
      const evs = b.events.filter((e) => e.lineId === l.id).sort((a, c) => a.at - c.at);
      if (!evs.length) return '';
      const isBranch = !!l.branchFromEventId;
      const items = evs
        .map((e) => {
          const left = ((e.at - min) / span) * 100;
          const link = e.entryId ? `<a href="#entry-${escape(e.entryId)}" style="color:inherit;text-decoration:none">` : '';
          const linkEnd = e.entryId ? '</a>' : '';
          const shown = e.timeText ? escape(e.timeText) : `${e.at} ${escape(b.unit)}`;
          return `<div class="tle" style="left:${left}%;border-left-color:${escape(safeColor(l.color))}">${link}
            <b>${escape(e.title)}</b><span>${shown}</span>${linkEnd}</div>`;
        })
        .join('');
      return `<div class="tll${isBranch ? ' br' : ''}">
        <div class="tlh"><i style="background:${escape(safeColor(l.color))}"></i>${escape(l.name)}${isBranch ? '<em>分支</em>' : ''}</div>
        <div class="tlt"><div class="tlbase" style="background:${escape(safeColor(l.color))}"></div>${items}</div></div>`;
    })
    .join('');
  return `<div class="tlbox">${lines}</div>`;
}
