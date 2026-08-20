import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { useStore } from '../store';
import { BULLET_STYLES, COLOR_OPTIONS, DEFAULT_PAGE_STYLE, FONT_OPTIONS, SIZE_OPTIONS, type Entry, fontCss, type PageStyle, type TreeNode } from '../types';
import { hydrateDoc, dehydrateDoc, putAsset } from '../lib/assets';
import { EntryLink, LimitedLink, FloatImage, StyledBulletList, TextFormatKit, wireEntryLinkClick } from './extensions';
import { LinkPicker } from '../components/LinkPicker';
import SaveButton from '../components/SaveButton';
import Icon from '../components/Icon';
import { SlashMenu, type SlashItem, SLASH_ITEMS } from './SlashMenu';

const imgShadow = (lvl: number) =>
  ['none', '0 1px 4px rgba(58,58,56,.10)', '0 4px 14px rgba(58,58,56,.13)', '0 10px 30px rgba(58,58,56,.18)'][lvl] ?? 'none';

export default function EditorPane() {
  const activeId = useStore((s) => s.activeEntryId);
  const entry = useStore((s) => (activeId ? (s.db.nodes[activeId] as Entry) : null));
  const updateContent = useStore((s) => s.updateEntryContent);

  const [linkPicker, setLinkPicker] = useState(false);
  const [slash, setSlash] = useState<{ x: number; y: number; query: string } | null>(null);
  const slashRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [bubble, setBubble] = useState<{ x: number; y: number } | null>(null);
  const [linkCard, setLinkCard] = useState<{ x: number; y: number; entry: Entry } | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const prevActiveId = useRef<string | null>(null);
  const isDragging = useRef(false);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: false,
        underline: false,
        bulletList: false,
      }),
      Underline,
      Highlight,
      LimitedLink.configure({ openOnClick: false, autolink: false }),
      EntryLink,
      FloatImage,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      ...TextFormatKit,
      StyledBulletList,
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === 'heading' ? '标题…' : '写点什么，或输入 / 唤起命令…') }),
    ],
    editorProps: { attributes: { spellcheck: 'false' } },
    onUpdate: ({ editor }) => {
      // 取实时条目 id：useEditor 只初始化一次，闭包里的 activeId 是过时的，
      // 直接从 store 读当前 id，避免切篇后把内容存到上一个条目。
      const id = useStore.getState().activeEntryId;
      if (!id) return;
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        updateContent(id, dehydrateDoc(editor.getJSON()));
      }, 450);
    },
    onSelectionUpdate: ({ editor }) => {
      if (isDragging.current) {
        setBubble(null);
        return;
      }
      updateBubble(editor);
    },
  });

  const updateBubble = useCallback((ed: any) => {
    const { empty, from, to } = ed.state.selection;
    if (empty) {
      setBubble(null);
      return;
    }
    const start = ed.view.coordsAtPos(from);
    const end = ed.view.coordsAtPos(to);
    setBubble({ x: (start.left + end.left) / 2, y: Math.max(start.bottom, end.bottom) + 10 });
  }, []);

  // 切换篇：先把上一个条目的待保存内容落盘，再水合载入新篇
  useEffect(() => {
    if (!editor) return;
    // 切换前.flush：若上一个条目还有 450ms 内的待保存内容，立即存到「上一个 id」，
    // 否则切换后 onUpdate 会用新 id 覆盖，导致上一个条目的修改丢失 / 写错条目。
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = undefined;
      const prevId = prevActiveId.current;
      if (prevId) updateContent(prevId, dehydrateDoc(editor.getJSON()));
    }
    prevActiveId.current = activeId;
    if (!activeId || !entry) return;
    let alive = true;
    const id = activeId;
    setBubble(null);
    hydrateDoc(entry.content).then((doc) => {
      if (alive && id === useStore.getState().activeEntryId) editor.commands.setContent(doc as JSONContent);
    });
    return () => {
      alive = false;
    };
  }, [activeId, editor]); // eslint-disable-line

  // 手动保存（store.flushSave）触发：把编辑器里还在防抖中的正文立即提交到 store
  useEffect(() => {
    if (!editor) return;
    const flush = () => {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = undefined;
        const id = useStore.getState().activeEntryId;
        if (id) updateContent(id, dehydrateDoc(editor.getJSON()));
      }
    };
    window.addEventListener('ink-flush-editor', flush);
    return () => window.removeEventListener('ink-flush-editor', flush);
  }, [editor, updateContent]);

  // 内部链接点击已在扩展层处理；此处处理悬停卡片
  useEffect(() => {
    if (!editor) return;
    const cleanup = wireEntryLinkClick(editor);
    const onOver = (e: MouseEvent) => {
      const a = (e.target as HTMLElement)?.closest('a.entry-link') as HTMLAnchorElement | null;
      if (!a) return;
      const eid = a.getAttribute('data-entry');
      const node = eid ? useStore.getState().db.nodes[eid] : null;
      if (node && node.kind === 'entry') setLinkCard({ x: e.clientX, y: e.clientY, entry: node as Entry });
    };
    const onOut = (e: MouseEvent) => {
      const a = (e.target as HTMLElement)?.closest('a.entry-link');
      if (a) setLinkCard(null);
    };
    const onMouseDown = () => { isDragging.current = true; setBubble(null); };
    const onMouseUp = () => {
      const wasDragging = isDragging.current;
      isDragging.current = false;
      // 只在「拖选文字结束」后更新气泡位置；点工具栏按钮也会触发 document 的
      // mouseup，若此处无条件 setBubble 会让气泡在 mouseup→click 之间重渲染，
      // 导致按钮 DOM 被替换、真实的 click 打不到 React 委托监听上，onClick 不执行。
      if (wasDragging && editor) updateBubble(editor);
    };
    editor.view.dom.addEventListener('mouseover', onOver);
    editor.view.dom.addEventListener('mouseout', onOut);
    editor.view.dom.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    return () => {
      cleanup();
      editor.view.dom.removeEventListener('mouseover', onOver);
      editor.view.dom.removeEventListener('mouseout', onOut);
      editor.view.dom.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }, [editor]);

  // 全局撤销 / 重做后：若编辑器当前未聚焦，用恢复后的内容重新水合当前篇。
  // （聚焦时由 Tiptap 自身的撤销栈处理，避免和全局撤销打架。）
  useEffect(() => {
    if (!editor) return;
    const onUndoRedo = () => {
      const dom = editor.view.dom as HTMLElement | null;
      if (dom && dom.contains(document.activeElement)) return;
      const s = useStore.getState();
      const id = s.activeEntryId;
      if (!id) return;
      const e = s.db.nodes[id];
      if (!e || e.kind !== 'entry') return;
      hydrateDoc(e.content).then((doc) => {
        if (id === useStore.getState().activeEntryId) editor.commands.setContent(doc as JSONContent);
      });
    };
    window.addEventListener('ink-undoredo', onUndoRedo);
    return () => window.removeEventListener('ink-undoredo', onUndoRedo);
  }, [editor]);

  const insertImageFromFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/') || !editor) return;
      const { src } = await putAsset(file, file.name);
      editor
        .chain()
        .focus()
        .setFloatImage({ src, alt: file.name.replace(/\.[^.]+$/, ''), float: 'none', width: 100 })
        .run();
    },
    [editor]
  );

  const onFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) insertImageFromFile(f);
    e.target.value = '';
  };

  // 斜杠命令检测
  const onEditorKey = useCallback(() => {
    if (!editor) return;
    const { $from } = editor.state.selection;
    const parent = $from.parent;
    if (editor.state.selection.empty && (parent.type.name === 'paragraph' || parent.type.name === 'heading')) {
      const text = parent.textBetween(0, $from.parentOffset, undefined, '￼');
      if (text.startsWith('/')) {
        const coords = editor.view.coordsAtPos($from.pos);
        setSlash({ x: coords.left, y: coords.bottom + 6, query: text.slice(1).toLowerCase() });
        return;
      }
    }
    setSlash(null);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const onDocUpdate = () => onEditorKey();
    editor.on('update', onDocUpdate);
    return () => {
      editor.off('update', onDocUpdate);
    };
  }, [editor, onEditorKey]);

  const runSlash = useCallback(
    (item: SlashItem) => {
      if (!editor || !slash) return;
      const { $from } = editor.state.selection;
      const from = $from.start() + ($from.parentOffset - (slash.query.length + 1));
      const to = $from.pos;
      editor.chain().focus().deleteRange({ from, to }).run();
      item.run(editor, () => fileRef.current?.click());
      setSlash(null);
    },
    [editor, slash]
  );

  const setEntryLink = () => setLinkPicker(true);
  const applyEntryLink = (en: Entry) => {
    editor?.chain().focus().setEntryLink(en.id).run();
    setLinkPicker(false);
  };

  const pageStyle = useStore((s) => s.db.pageStyle) || DEFAULT_PAGE_STYLE;
  const styleObj = useMemo(() => {
    const s: PageStyle = pageStyle;
    return {
      background: s.background,
      fontFamily: s.fontFamily ? fontCss(s.fontFamily) : undefined,
      fontSize: s.fontSize,
      lineHeight: s.lineHeight,
      color: s.textColor,
      '--img-radius': s.imageRadius + 'px',
      '--img-shadow': imgShadow(s.imageShadow ?? 0),
      '--para-gap': (s.paragraphSpacing ?? 12) + 'px',
    } as React.CSSProperties;
  }, [pageStyle]);

  if (!editor) return null;

  if (!entry) {
    return (
      <div className="empty-state">
        <div className="es-inner">
          <div className="brand-logo" style={{ width: 44, height: 44, fontSize: 20, margin: '0 auto' }}>墨</div>
          <h3>欢迎来到墨界</h3>
          <p>在左侧新建一个「篇」开始书写，或打开「墨界 · 上手指南」了解每个功能。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="editor-scroll">
      <div className="editor-page" style={styleObj}>
        <div className="editor-inner" style={{ maxWidth: pageStyle.maxWidth || 800 }}>
          <TitleArea entry={entry} />
          <MetaRow entry={entry} />
          <TagRow entry={entry} />

          <EditorContent editor={editor} />

          <div style={{ clear: 'both', height: 1 }} />
        </div>
      </div>

      <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFilePicked} />

      {/* 气泡工具栏 */}
      {bubble && editor && (
        <BubbleMenu
          pos={bubble}
          editor={editor}
          onImage={() => fileRef.current?.click()}
          onLink={setEntryLink}
        />
      )}

      {/* 斜杠菜单 */}
      {slash && <SlashMenu pos={slash} items={SLASH_ITEMS} query={slash.query} onPick={runSlash} outerRef={slashRef} />}

      {/* 悬停卡片 */}
      {linkCard && <LinkCardBox card={linkCard} />}

      {linkPicker && <LinkPicker title="设置内部链接" excludeId={entry.id} onPick={applyEntryLink} onClose={() => setLinkPicker(false)} />}

      {/* 手机端常驻底部格式栏（桌面隐藏） */}
      <MobileFormatBar editor={editor} onImage={() => fileRef.current?.click()} onLink={() => setLinkPicker(true)} />
    </div>
  );
}

/* ----------------- 标题 / 标签 ----------------- */
function TitleArea({ entry }: { entry: Entry }) {
  const updateMeta = useStore((s) => s.updateEntryMeta);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = el.scrollHeight + 'px';
    }
  }, [entry.title]);
  return (
    <textarea
      ref={ref}
      className="entry-title"
      value={entry.title}
      placeholder="无题"
      rows={1}
      onChange={(e) => updateMeta(entry.id, { title: e.target.value })}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const pos = useStore.getState();
          pos.openEntry(entry.id);
          (document.querySelector('.ProseMirror') as HTMLElement)?.focus();
        }
      }}
    />
  );
}

function MetaRow({ entry }: { entry: Entry }) {
  const fmt = (ts: number) =>
    ts ? new Date(ts).toLocaleString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  return (
    <div className="entry-time">
      <Icon name="info" size={12} />
      <span>创建于 {fmt(entry.createdAt)}</span>
      <span className="dot">·</span>
      <span>最近编辑 {fmt(entry.updatedAt)}</span>
      <span className="dot">·</span>
      <SaveButton className="entry-save-btn" label="保存" />
    </div>
  );
}

function TagRow({ entry }: { entry: Entry }) {
  const updateMeta = useStore((s) => s.updateEntryMeta);
  const [adding, setAdding] = useState(false);
  const [val, setVal] = useState('');
  const add = () => {
    const v = val.trim();
    if (v && !entry.tags.includes(v)) updateMeta(entry.id, { tags: [...entry.tags, v] });
    setVal('');
    setAdding(false);
  };
  return (
    <div className="entry-meta">
      {entry.tags.map((t) => (
        <span className="tag-chip" key={t}>
          <Icon name="tag" size={11} />
          {t}
          <button onClick={() => updateMeta(entry.id, { tags: entry.tags.filter((x) => x !== t) })} title="移除">
            <Icon name="x" size={11} />
          </button>
        </span>
      ))}
      {adding ? (
        <input
          className="tag-input"
          autoFocus
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
            if (e.key === 'Escape') setAdding(false);
          }}
        />
      ) : (
        <button className="tag-add" onClick={() => setAdding(true)}>
          <Icon name="plus" size={11} /> 标签
        </button>
      )}
    </div>
  );
}

/* ----------------- 气泡工具栏 ----------------- */
function BubbleMenu({
  pos,
  editor,
  onImage,
  onLink,
}: {
  pos: { x: number; y: number };
  editor: any;
  onImage: () => void;
  onLink: () => void;
}) {
  // 订阅编辑器事务强制重渲染：否则 shouldRerenderOnTransaction=false 下，点颜色/字号/字体后
  // 气泡不会立即刷新，选中态蓝框要等 450ms 防抖保存写完 store 才更新，表现为「点了过一会蓝框才过去」。
  const [, force] = useState(0);
  useEffect(() => {
    const update = () => force((v) => v + 1);
    editor.on('transaction', update);
    return () => editor.off('transaction', update);
  }, [editor]);
  const B = (p: { icon: string; title: string; on: boolean; run: () => void }) => (
    <button className={p.on ? 'on' : ''} title={p.title} onClick={p.run}>
      <Icon name={p.icon} size={15} />
    </button>
  );
  const isOn = (name: string, attrs?: Record<string, unknown>) => (attrs ? editor.isActive(name, attrs) : editor.isActive(name));
  const ta = editor.getAttributes('textStyle');
  const curFont = typeof ta.fontFamily === 'string' ? ta.fontFamily : '';
  const curSize = typeof ta.fontSize === 'string' ? parseInt(ta.fontSize, 10) || 16 : 16;
  const curColor = typeof ta.color === 'string' ? ta.color : '';
  const inBullet = editor.isActive('bulletList');
  const curMarker = inBullet ? (editor.getAttributes('bulletList').marker ?? 'disc') : 'disc';
  const left = Math.max(8, pos.x - 180);
  return (
    <div className="bubble" style={{ position: 'fixed', left, top: pos.y, zIndex: 350, maxWidth: 'min(92vw, 660px)' }} onMouseDown={(e) => { if ((e.target as HTMLElement).tagName !== 'SELECT' && (e.target as HTMLElement).tagName !== 'OPTION') e.preventDefault(); }}>
      <div className="bubble-row">
        <B icon="bold" title="加粗" on={isOn('bold')} run={() => editor.chain().focus().toggleBold().run()} />
        <B icon="italic" title="斜体" on={isOn('italic')} run={() => editor.chain().focus().toggleItalic().run()} />
        <B icon="underline" title="下划线" on={isOn('underline')} run={() => editor.chain().focus().toggleUnderline().run()} />
        <B icon="strike" title="删除线" on={isOn('strike')} run={() => editor.chain().focus().toggleStrike().run()} />
        <B icon="code" title="行内代码" on={isOn('code')} run={() => editor.chain().focus().toggleCode().run()} />
        <B icon="quote" title="高亮" on={isOn('highlight')} run={() => editor.chain().focus().toggleHighlight().run()} />
        <span className="sep" />
        <B icon="h1" title="标题" on={isOn('heading', { level: 1 })} run={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} />
        <B icon="h2" title="小标题" on={isOn('heading', { level: 2 })} run={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} />
        <span className="sep" />
        <button title="内部链接" onClick={onLink}>
          <Icon name="link" size={15} />
        </button>
        <button title="插入图片（原图）" onClick={onImage}>
          <Icon name="image" size={15} />
        </button>
        <span className="sep" />
        <B icon="alignL" title="左对齐" on={editor.isActive({ textAlign: 'left' })} run={() => editor.chain().focus().setTextAlign('left').run()} />
        <B icon="alignC" title="居中" on={editor.isActive({ textAlign: 'center' })} run={() => editor.chain().focus().setTextAlign('center').run()} />
        <B icon="alignR" title="右对齐" on={editor.isActive({ textAlign: 'right' })} run={() => editor.chain().focus().setTextAlign('right').run()} />
      </div>
      <div className="bubble-row bubble-fmt">
        <select
          className="fmt-font desktop-only"
          value={curFont}
          title="字体"
          onChange={(e) => {
            const css = e.target.value;
            if (css) editor.chain().focus().setFontFamily(css).run();
            else editor.chain().focus().unsetFontFamily().run();
          }}
        >
          <option value="">默认字体</option>
          {FONT_OPTIONS.map((f) => (
            <option key={f.value} value={f.css}>{f.label}</option>
          ))}
        </select>
        <select
          className="fmt-size desktop-only"
          value={curSize}
          title="字号"
          onChange={(e) => editor.chain().focus().setFontSize(`${e.target.value}px`).run()}
        >
          {/* 不再放「字号」占位项：那会让"字号"这个词本身出现在可选项里还能被选中。
              未设置局部字号时 curSize=16，天然显示"16px"，与页面默认字号一致。 */}
          {SIZE_OPTIONS.map((n) => (
            <option key={n} value={n}>{n}px</option>
          ))}
        </select>
        <span className="fmt-colors desktop-only" title="文字颜色">
          {COLOR_OPTIONS.map((c) => (
            <button
              key={c}
              className={curColor === c ? 'on' : ''}
              style={{ background: c }}
              title={c}
              onClick={() => editor.chain().focus().setColor(c).run()}
            />
          ))}
          <button className={curColor ? '' : 'on'} title="恢复默认色" onClick={() => editor.chain().focus().unsetColor().run()}>无</button>
        </span>
        {inBullet && (
          <>
            <span className="sep" />
            <span className="fmt-bullets" title="列表点的样式">
              {BULLET_STYLES.map((b) => (
                <button key={b.value} className={curMarker === b.value ? 'on' : ''} title={b.label} onClick={() => editor.chain().focus().setBulletMarker(b.value).run()}>
                  {b.preview}
                </button>
              ))}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

/* ----------------- 悬停卡片 ----------------- */
function LinkCardBox({ card }: { card: { x: number; y: number; entry: Entry } }) {
  const db = useStore((s) => s.db);
  const path: string[] = [];
  let cur: TreeNode | undefined = card.entry.parentId ? db.nodes[card.entry.parentId] : undefined;
  while (cur && cur.kind === 'folder') {
    path.unshift(cur.name);
    cur = cur.parentId ? db.nodes[cur.parentId] : undefined;
  }
  const left = Math.min(card.x + 12, window.innerWidth - 280);
  const top = Math.min(card.y + 14, window.innerHeight - 120);
  return (
    <div className="link-card" style={{ left, top }}>
      <div className="lc-path">{path.join(' / ') || '根目录'}</div>
      <h5>{card.entry.title || '无题'}</h5>
      <p>{card.entry.summary || '（暂无内容摘要）'}</p>
    </div>
  );
}

/* ----------------- 手机端底部格式栏 -----------------
   手机上精确框选文字很难，浮动气泡菜单不好用。改为常驻底部格式栏：
   点一下即在光标处切换格式（无需先选中），符合手机输入直觉。 */
function MobileFormatBar({ editor, onImage, onLink }: { editor: any; onImage: () => void; onLink: () => void }) {
  const [, force] = useState(0);
  useEffect(() => {
    const update = () => force((v) => v + 1);
    editor.on('transaction', update);
    return () => editor.off('transaction', update);
  }, [editor]);

  const run = (fn: () => void) => () => {
    fn();
    editor.commands.focus();
  };
  const B = (p: { icon: string; title: string; on: boolean; run: () => void }) => (
    <button className={p.on ? 'on' : ''} title={p.title} onClick={run(p.run)}>
      <Icon name={p.icon} size={19} />
    </button>
  );
  const isOn = (name: string, attrs?: Record<string, unknown>) =>
    attrs ? editor.isActive(name, attrs) : editor.isActive(name);

  return (
    <div className="mf-bar">
      <B icon="bold" title="加粗" on={isOn('bold')} run={() => editor.chain().focus().toggleBold().run()} />
      <B icon="italic" title="斜体" on={isOn('italic')} run={() => editor.chain().focus().toggleItalic().run()} />
      <B icon="underline" title="下划线" on={isOn('underline')} run={() => editor.chain().focus().toggleUnderline().run()} />
      <B icon="h1" title="大标题" on={isOn('heading', { level: 1 })} run={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} />
      <B icon="h2" title="小标题" on={isOn('heading', { level: 2 })} run={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} />
      <B icon="list" title="列表" on={isOn('bulletList')} run={() => editor.chain().focus().toggleBulletList().run()} />
      <B icon="quote" title="高亮" on={isOn('highlight')} run={() => editor.chain().focus().toggleHighlight().run()} />
      <span className="mf-sep" />
      <B icon="alignL" title="左对齐" on={editor.isActive({ textAlign: 'left' })} run={() => editor.chain().focus().setTextAlign('left').run()} />
      <B icon="alignC" title="居中" on={editor.isActive({ textAlign: 'center' })} run={() => editor.chain().focus().setTextAlign('center').run()} />
      <B icon="alignR" title="右对齐" on={editor.isActive({ textAlign: 'right' })} run={() => editor.chain().focus().setTextAlign('right').run()} />
      <span className="mf-sep" />
      <button title="插入图片" onClick={onImage}>
        <Icon name="image" size={19} />
      </button>
      <button title="内部链接" onClick={onLink}>
        <Icon name="link" size={19} />
      </button>
    </div>
  );
}
