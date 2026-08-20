/** 轻量线性图标集（描边风，统一 24 视图框） */
import type { CSSProperties } from 'react';
type P = { name: string; size?: number; className?: string; stroke?: number; style?: CSSProperties };

const PATHS: Record<string, string> = {
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5',
  plus: 'M12 5v14 M5 12h14',
  search: 'M11 11m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0 M21 21l-4.3-4.3',
  back: 'M15 18l-6-6 6-6',
  forward: 'M9 18l6-6-6-6',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  style: 'M4 20h16 M6 16l4-9 4 6 2-3 4 6',
  graph: 'M5 6m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M19 7m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M12 19m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M7 7l15 0 M7 17l4-1 M14 9l4 7',
  timeline: 'M4 6h16 M4 12h16 M4 18h16 M8 6v0 M14 12v0 M11 18v0',
  share: 'M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5 M12 3v11 M8 7l4-4 4 4',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  caret: 'M9 6l6 6-6 6',
  image: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M8.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3 M21 15l-5-5L5 21',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13',
  copy: 'M9 9h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  download: 'M12 3v12 M7 10l5 5 5-5 M5 21h14',
  chevron: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12 M18 6L6 18',
  check: 'M5 12l5 5L20 7',
  lock: 'M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z M8 11V8a4 4 0 0 1 8 0v3',
  rename: 'M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  undo: 'M9 14l-4-4 4-4 M4 10h9a5 5 0 0 1 0 10h-3',
  redo: 'M15 14l4-4-4-4 M20 10h-9a5 5 0 0 0 0 10h3',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7z M7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 4h8 M6 20h8 M14 4l-4 16',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4 M5 21h14',
  strike: 'M5 12h14 M7 7a4 3 0 0 1 4-3h2a4 3 0 0 1 4 3 M7 17a4 3 0 0 0 4 3h2a4 3 0 0 0 4-3',
  code: 'M8 8l-4 4 4 4 M16 8l4 4-4 4',
  quote: 'M7 7H5a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h2v-2M7 7v9 M19 7h-2a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h2v-2M19 7v9',
  list: 'M9 6h12 M9 12h12 M9 18h12 M4 6h.01 M4 12h.01 M4 18h.01',
  alignL: 'M4 6h16 M4 12h10 M4 18h13',
  alignC: 'M4 6h16 M7 12h10 M5 18h14',
  alignR: 'M4 6h16 M10 12h10 M7 18h13',
  h1: 'M4 6v12 M12 6v12 M4 12h8 M17 18v-7l3-3 M17 11h3',
  h2: 'M4 6v12 M12 6v12 M4 12h8 M17 18v-7l3-3 M17 11h3',
  hr: 'M4 12h16',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3a14 14 0 0 1 0 18 M12 3a14 14 0 0 0 0 18',
  panel: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M15 3v18',
  plus2: 'M12 5v14 M5 12h14',
  tag: 'M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9z M7.5 7.5h.01',
  x: 'M6 6l12 12 M18 6L6 18',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 8h.01',
  edit: 'M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M22 21v-2a4 4 0 0 0-3-3.87 M15 3.13a4 4 0 0 1 0 7.75',
  home: 'M3 11l9-8 9 8 M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M19 12a7 7 0 0 0-.1-1l2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.7-1l-.4-2.5h-4l-.4 2.5a7 7 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7 7 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6a7 7 0 0 0 .1-1z',
};

export default function Icon({ name, size = 18, className, stroke = 1.7, style }: P) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden
    >
      <path d={PATHS[name] || ''} />
    </svg>
  );
}
