import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import BulletList from '@tiptap/extension-bullet-list';
import Color from '@tiptap/extension-color';
import FontFamily from '@tiptap/extension-font-family';
import FontSize from '@tiptap/extension-font-size';
import { TextStyle } from '@tiptap/extension-text-style';
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { resolveAsset, peekAsset } from '../lib/assets';
import { useStore } from '../store';
import type { BulletStyle as BulletStyleType } from '../types';

/** 内部链接标记：文字/图片可指向另一篇 */
export const EntryLink = Mark.create({
  name: 'entryLink',
  inclusive: false,
  addAttributes() {
    return {
      entryId: { default: null, parseHTML: (el) => el.getAttribute('data-entry'), renderHTML: (a) => ({ 'data-entry': a.entryId }) },
    };
  },
  parseHTML() {
    return [{ tag: 'a[data-entry]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['a', mergeAttributes(HTMLAttributes, { class: 'entry-link' }), 0];
  },
});


export const LimitedLink = Link.configure({ openOnClick: false, autolink: false });

/** 局部文字格式：字体 / 字号 / 颜色（作用于选中文字，覆盖整篇默认样式） */
export const TextFormatKit = [
  TextStyle,
  FontFamily.configure({ types: ['textStyle'] }),
  FontSize,
  Color,
];

/** 原图节点：支持左/右环绕、宽度拖拽、悬停工具栏 */
const ImageView = ({ node, updateAttributes, selected, editor, getPos }: NodeViewProps) => {
  const { src, alt, float = 'none', width = 100, caption = '' } = node.attrs;
  const [resolved, setResolved] = useState<string>(() => peekAsset(src) || src);
  const [floated, setFloated] = useState(float as string);
  const [pct, setPct] = useState(width as number);
  const dragging = useRef(false);
  const startX = useRef(0);
  const startW = useRef(0);

  useEffect(() => {
    let alive = true;
    if (src.startsWith('asset:')) resolveAsset(src).then((u) => alive && setResolved(u));
    else setResolved(src);
    return () => { alive = false; };
  }, [src]);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).classList.contains('img-handle')) {
      dragging.current = true;
      startX.current = e.clientX;
      startW.current = pct;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      e.stopPropagation();
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    const delta = e.clientX - startX.current;
    const next = Math.max(20, Math.min(100, startW.current + delta / 4));
    setPct(next);
    updateAttributes({ width: next });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    dragging.current = false;
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  const setFloat = (f: string) => { setFloated(f); updateAttributes({ float: f }); };
  const openLightbox = () => {
    const ev = new CustomEvent('ink-lightbox', { detail: { src: resolved, caption } });
    window.dispatchEvent(ev);
  };
  const remove = () => {
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (pos === null || pos === undefined) return;
    editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
  };

  return (
    <NodeViewWrapper
      className={`img-node float-${floated}`}
      style={{ width: floated === 'none' ? '100%' : `${pct}%`, textAlign: floated === 'none' ? 'center' : undefined }}
      data-drag-handle
    >
      <div
        className={`img-inner${selected ? ' selected' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <img src={resolved} alt={alt} onClick={openLightbox} draggable={false} />
        <div className="img-toolbar">
          <button className={floated === 'none' ? 'on' : ''} title="独立成行" onClick={() => setFloat('none')}>▭</button>
          <button className={floated === 'left' ? 'on' : ''} title="左环绕" onClick={() => setFloat('left')}>⤞</button>
          <button className={floated === 'right' ? 'on' : ''} title="右环绕" onClick={() => setFloat('right')}>⤝</button>
          <div style={{ width: 1, height: 16, background: 'var(--line)', margin: '0 1px' }} />
          <button title="删除" onClick={remove}>✕</button>
        </div>
        {floated !== 'none' && <div className="img-handle" />}
      </div>
      {caption && <div className="img-cap">{caption}</div>}
    </NodeViewWrapper>
  );
};

export const FloatImage = Image.extend({
  name: 'image',
  addAttributes() {
    return {
      ...this.parent?.(),
      float: { default: 'none', parseHTML: (el) => el.getAttribute('data-float') || 'none', renderHTML: (a) => ({ 'data-float': a.float }) },
      width: { default: 100, parseHTML: (el) => el.getAttribute('data-width') || '100', renderHTML: (a) => ({ 'data-width': a.width }) },
      caption: { default: '', parseHTML: (el) => el.getAttribute('data-caption') || '', renderHTML: (a) => ({ 'data-caption': a.caption }) },
    };
  },
  addCommands() {
    return {
      setFloatImage:
        (opts: { src: string; alt?: string; float?: string; width?: number; caption?: string }) =>
        ({ commands }: any) =>
          commands.insertContent({
            type: this.name,
            attrs: {
              src: opts.src,
              alt: opts.alt ?? '',
              float: opts.float ?? 'none',
              width: opts.width ?? 100,
              caption: opts.caption ?? '',
            },
          }),
    } as any;
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
}).configure({ inline: false, allowBase64: true });

/** 无序列表「点」样式：给 bulletList 加 marker 属性，渲染到 ul[data-marker] */
export const StyledBulletList = BulletList.extend({
  name: 'bulletList',
  addAttributes() {
    return {
      ...this.parent?.(),
      marker: {
        default: 'disc',
        parseHTML: (el) => el.getAttribute('data-marker') || 'disc',
        renderHTML: (a) => ({ 'data-marker': a.marker }),
      },
    };
  },
  addCommands() {
    return {
      setBulletMarker:
        (marker: BulletStyleType) =>
        ({ commands }: any) =>
          commands.updateAttributes('bulletList', { marker }),
    } as any;
  },
});

/** 斜杠命令：块快捷插入 */
export const SlashCommands = Extension.create({
  name: 'slashCommands',
});

/** 内部链接点击 → 打开对应篇（点击气泡卡片） */
export function wireEntryLinkClick(editor: any) {
  const onClick = (e: MouseEvent) => {
    const target = (e.target as HTMLElement)?.closest('a.entry-link') as HTMLAnchorElement | null;
    if (!target) return;
    e.preventDefault();
    const entryId = target.getAttribute('data-entry');
    if (entryId) useStore.getState().openEntry(entryId);
  };
  editor.view.dom.addEventListener('click', onClick);
  return () => editor.view.dom.removeEventListener('click', onClick);
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    entryLink: {
      setEntryLink: (entryId: string) => ReturnType;
      unsetEntryLink: () => ReturnType;
    };
    floatImage: {
      setFloatImage: (opts: { src: string; alt?: string; float?: string; width?: number; caption?: string }) => ReturnType;
    };
    bulletStyle: {
      setBulletMarker: (marker: BulletStyleType) => ReturnType;
    };
  }
}
