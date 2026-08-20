import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { allEntries, extractSummary, pathOf } from '../store';
import type { Entry } from '../types';
import Icon from './Icon';

interface Hit {
  entry: Entry;
  path: string[];
  score: number;
  snippet: string;
}

/** 在文本中截取匹配片段（含上下文），用于结果预览 */
function makeSnippet(body: string, query: string): string {
  if (!query) return body.slice(0, 80);
  const i = body.toLowerCase().indexOf(query.toLowerCase());
  if (i < 0) return body.slice(0, 80);
  const start = Math.max(0, i - 24);
  const end = Math.min(body.length, i + query.length + 36);
  return (start > 0 ? '…' : '') + body.slice(start, end).trim() + (end < body.length ? '…' : '');
}

/** 把匹配片段切成 [文本, 是否命中] 片段，供高亮渲染 */
function parts(text: string, query: string): { t: string; hit: boolean }[] {
  if (!query) return [{ t: text, hit: false }];
  const out: { t: string; hit: boolean }[] = [];
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  let i = 0;
  while (i < text.length) {
    const idx = lower.indexOf(q, i);
    if (idx < 0) {
      out.push({ t: text.slice(i), hit: false });
      break;
    }
    if (idx > i) out.push({ t: text.slice(i, idx), hit: false });
    out.push({ t: text.slice(idx, idx + q.length), hit: true });
    i = idx + q.length;
  }
  return out;
}

export default function GlobalSearch({ onClose }: { onClose: () => void }) {
  const db = useStore((s) => s.db);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const hits = useMemo<Hit[]>(() => {
    const entries = allEntries(db);
    const query = q.trim().toLowerCase();
    if (!query) {
      return entries
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 20)
        .map((entry) => ({
          entry,
          path: pathOf(db, entry.id).slice(0, -1).filter((n) => n.kind === 'folder').map((n) => n.name),
          score: 0,
          snippet: extractSummary(entry.content, 80),
        }));
    }
    const scored: Hit[] = [];
    for (const entry of entries) {
      const body = extractSummary(entry.content, 2000) || '';
      const tags = entry.tags.join(' ');
      const hayTitle = entry.title.toLowerCase();
      const hayTags = tags.toLowerCase();
      const hayBody = body.toLowerCase();
      const titleHit = hayTitle.includes(query);
      const tagHit = hayTags.includes(query);
      const bodyIdx = hayBody.indexOf(query);
      if (!titleHit && !tagHit && bodyIdx < 0) continue;
      let score = 0;
      if (titleHit) score += 100;
      if (tagHit) score += 50;
      if (bodyIdx === 0) score += 20;
      const path = pathOf(db, entry.id).slice(0, -1).filter((n) => n.kind === 'folder').map((n) => n.name);
      const snippet = makeSnippet(titleHit ? (entry.title + '。' + body) : body, query);
      scored.push({ entry, path, score, snippet });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 40);
  }, [q, db]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  useEffect(() => {
    setSel(0);
  }, [q]);

  useEffect(() => {
    const el = listRef.current?.querySelector('.gs-hit.sel') as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const open = (id: string) => {
    useStore.getState().openEntry(id);
    onClose();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, Math.max(0, hits.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const h = hits[sel];
      if (h) open(h.entry.id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div className="modal-mask gs-mask" onMouseDown={onClose}>
      <div className="gs-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="gs-input-row">
          <Icon name="search" size={17} />
          <input
            ref={inputRef}
            className="gs-input"
            placeholder="搜索全部「篇」：标题、标签、正文…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
          />
          <kbd className="gs-kbd">ESC</kbd>
        </div>

        <div className="gs-list" ref={listRef}>
          {hits.length === 0 && <div className="gs-empty">没有匹配的篇。换个关键词试试。</div>}
          {hits.map((h, i) => (
            <button
              key={h.entry.id}
              className={`gs-hit${i === sel ? ' sel' : ''}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => open(h.entry.id)}
            >
              <div className="gs-hit-main">
                <div className="gs-title">
                  {parts(h.entry.title || '无题', q.trim()).map((p, k) =>
                    p.hit ? <b key={k}>{p.t}</b> : <span key={k}>{p.t}</span>,
                  )}
                </div>
                {h.path.length > 0 && <div className="gs-path">{h.path.join(' / ')}</div>}
              </div>
              <div className="gs-hit-side">
                {h.entry.tags.length > 0 && (
                  <div className="gs-tags">
                    {h.entry.tags.map((t) => (
                      <span key={t} className="gs-tag">
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                <div className="gs-snippet">
                  {parts(h.snippet, q.trim()).map((p, k) =>
                    p.hit ? <b key={k}>{p.t}</b> : <span key={k}>{p.t}</span>,
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>

        <div className="gs-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>↵</kbd> 打开</span>
          <span><kbd>ESC</kbd> 关闭</span>
          <span className="gs-count">{hits.length} 条结果</span>
        </div>
      </div>
    </div>
  );
}
