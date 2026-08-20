import { Component, type ReactNode } from 'react';
import { useStore } from '../store';
import { DEFAULT_PAGE_STYLE } from '../types';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * 全局错误边界：防止关系网 / 时间轴等复杂视图里的未捕获异常把整个 App 渲染成白屏。
 * 捕获后显示可点击重试的兜底卡片，而不是让 React 卸载整棵树。
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string }) {
    // eslint-disable-next-line no-console
    console.error('[InkWorld ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      if (this.props.fallback) return this.props.fallback;
      const err = this.state.error;
      const stack = (err && (err.stack || err.message)) || String(err);
      // 兜底页背景跟随页面样式底色（默认白），避免暗色模式下用 var(--bg) 渲染成一片纯黑、误以为页面崩了
      const pageBg = useStore.getState().db.pageStyle?.background || DEFAULT_PAGE_STYLE.background;
      return (
        <div style={{ minHeight: '100%', display: 'grid', placeItems: 'center', padding: 24, background: pageBg }}>
          <div style={{ maxWidth: 460, textAlign: 'center' }}>
            <h2 style={{ fontFamily: 'var(--serif)', fontSize: 20, margin: '0 0 8px' }}>页面渲染出错了</h2>
            <p style={{ color: 'var(--ink-2)', fontSize: 13, lineHeight: 1.7, margin: '0 0 12px' }}>
              当前模块遇到意外错误。点击「重试」刷新该视图；如果问题持续，请从侧栏切换到其他页面后再回来。
            </p>
            <pre
              style={{
                textAlign: 'left',
                fontSize: 11,
                lineHeight: 1.5,
                color: 'var(--ink-3)',
                background: 'var(--panel-2)',
                border: '1px solid var(--line)',
                borderRadius: 8,
                padding: 10,
                maxHeight: 180,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                margin: '0 0 16px',
              }}
            >{String(err && err.message ? err.message : err)}\n\n{stack}</pre>
            <button
              className="btn primary"
              onClick={() => this.setState({ error: null })}
            >
              重试
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
