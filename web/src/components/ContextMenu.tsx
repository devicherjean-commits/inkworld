import { useEffect, useRef } from 'react';

export interface CtxItem {
  label: string;
  icon?: string;
  danger?: boolean;
  onClick: () => void;
}

export function ContextMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: (CtxItem | 'sep')[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    // 延迟挂载「外部点击关闭」，避免移动端长按松手时合成 mousedown 立即关闭菜单
    const t = setTimeout(() => window.addEventListener('mousedown', onDown), 260);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
      clearTimeout(t);
    };
  }, [onClose]);

  // 防止超出视口
  const left = Math.min(x, window.innerWidth - 190);
  const top = Math.min(y, window.innerHeight - items.length * 34 - 16);

  return (
    <div className="ctx-menu" ref={ref} style={{ left, top }}>
      {items.map((it, i) =>
        it === 'sep' ? (
          <div className="ctx-sep" key={i} />
        ) : (
          <div key={i} className={`ctx-item${it.danger ? ' danger' : ''}`} onClick={() => { it.onClick(); onClose(); }}>
            {it.icon && <span style={{ display: 'grid', placeItems: 'center', width: 16 }}>{it.icon}</span>}
            {it.label}
          </div>
        )
      )}
    </div>
  );
}
