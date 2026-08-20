import { type RefObject, useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';

export interface SlashItem {
  key: string;
  name: string;
  desc: string;
  icon: string;
  group: string;
  keywords: string;
  run: (editor: any, pickImage: () => void) => void;
}

export const SLASH_ITEMS: SlashItem[] = [
  { key: 'h1', name: '大标题', desc: '章节级标题', icon: 'h1', group: '基础块', keywords: 'h1 title biaoti 标题',
    run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { key: 'h2', name: '小标题', desc: '段落级标题', icon: 'h2', group: '基础块', keywords: 'h2 xiaobiaoti 小标题',
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { key: 'h3', name: '三级标题', desc: '更小的标题', icon: 'h2', group: '基础块', keywords: 'h3 三级',
    run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { key: 'p', name: '正文', desc: '普通段落', icon: 'file', group: '基础块', keywords: 'p text 正文 zhengwen',
    run: (e) => e.chain().focus().setParagraph().run() },
  { key: 'ul', name: '无序列表', desc: '要点罗列', icon: 'list', group: '基础块', keywords: 'ul list 列表 liebiao',
    run: (e) => e.chain().focus().toggleBulletList().run() },
  { key: 'ol', name: '有序列表', desc: '带编号的条目', icon: 'list', group: '基础块', keywords: 'ol 有序 bianhao',
    run: (e) => e.chain().focus().toggleOrderedList().run() },
  { key: 'quote', name: '引用', desc: '摘录 / 台词', icon: 'quote', group: '基础块', keywords: 'quote 引用 yinyong',
    run: (e) => e.chain().focus().toggleBlockquote().run() },
  { key: 'hr', name: '分割线', desc: '场景切换', icon: 'hr', group: '基础块', keywords: 'hr 分割 fenge',
    run: (e) => e.chain().focus().setHorizontalRule().run() },
  { key: 'code', name: '代码块', desc: '设定表 / 数据', icon: 'code', group: '基础块', keywords: 'code 代码 daima',
    run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { key: 'img', name: '插入图片', desc: '原图上传，不压缩', icon: 'image', group: '媒体', keywords: 'img image 图片 tupian charu',
    run: (_e, pick) => pick() },
];

export function SlashMenu({
  pos,
  items,
  query,
  onPick,
  outerRef,
}: {
  pos: { x: number; y: number };
  items: SlashItem[];
  query: string;
  onPick: (i: SlashItem) => void;
  outerRef: RefObject<HTMLDivElement | null>;
}) {
  const filtered = useMemo(() => {
    if (!query) return items;
    return items.filter((i) => (i.name + i.keywords).toLowerCase().includes(query));
  }, [items, query]);

  const [sel, setSel] = useState(0);
  useEffect(() => setSel(0), [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!filtered.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSel((s) => (s + 1) % filtered.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSel((s) => (s - 1 + filtered.length) % filtered.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onPick(filtered[sel]);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [filtered, sel, onPick]);

  if (!filtered.length) return null;

  const top = Math.min(pos.y, window.innerHeight - Math.min(filtered.length * 40 + 40, 300) - 10);
  const left = Math.min(pos.x, window.innerWidth - 245);

  let lastGroup = '';
  return (
    <div className="slash-menu" ref={outerRef} style={{ left, top }} onMouseDown={(e) => e.preventDefault()}>
      {filtered.map((it, i) => {
        const showGroup = it.group !== lastGroup;
        lastGroup = it.group;
        return (
          <div key={it.key}>
            {showGroup && <div className="slash-group">{it.group}</div>}
            <div
              className={`slash-item${i === sel ? ' sel' : ''}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => onPick(it)}
            >
              <div className="slash-ico">
                <Icon name={it.icon} size={14} />
              </div>
              <div>
                <div className="slash-name">{it.name}</div>
                <div className="slash-desc">{it.desc}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
