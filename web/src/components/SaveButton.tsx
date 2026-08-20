import { useState, type CSSProperties } from 'react';
import { useStore } from '../store';
import Icon from './Icon';

/**
 * 手动保存按钮：不等自动防抖，立即把当前内容保存到云端 / 本地。
 * 会先通知编辑器提交「还在防抖中」的正文，保存完成后弹出轻提示。
 */
export default function SaveButton({ label = '保存', className, style }: { label?: string; className?: string; style?: CSSProperties }) {
  const sync = useStore((s) => s.sync);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await useStore.getState().flushSave();
      useStore.getState().flash('已保存');
    } catch {
      useStore.getState().flash('保存失败，请检查网络');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      className={`btn sm${className ? ' ' + className : ''}`}
      style={style}
      onClick={run}
      disabled={busy || sync === 'saving'}
      title="手动保存：立即把当前内容保存，无需等待自动同步"
    >
      <Icon name="check" size={12} /> {busy ? '保存中…' : label}
    </button>
  );
}
