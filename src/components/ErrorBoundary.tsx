import React from 'react';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import { recordRemoteDebugLog } from '../utils/remoteDebugLog';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scope?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[ErrorBoundary${this.props.scope ? `:${this.props.scope}` : ''}]`, error, info.componentStack);
    recordRemoteDebugLog(
      'error',
      `ErrorBoundary:${this.props.scope || 'root'}`,
      error?.message || 'Unexpected rendering error',
      info.componentStack || error?.stack
    );
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const locale = getCachedAppConfig().uiLocale ?? 'ko';
    const title =
      locale === 'ja'
        ? '表示中にエラーが発生しました'
        : locale === 'en'
          ? 'Something went wrong while rendering'
          : '화면을 표시하는 중 오류가 발생했습니다';
    const retryLabel =
      locale === 'ja' ? '再試行' : locale === 'en' ? 'Retry' : '다시 시도';
    const reloadLabel =
      locale === 'ja' ? 'ページを再読み込み' : locale === 'en' ? 'Reload Page' : '새로고침';

    return (
      <div
        role="alert"
        className="flex min-h-[160px] w-full flex-col items-center justify-center gap-3 rounded-2xl border border-rose-500/40 bg-slate-950/95 p-6 text-center text-slate-100"
      >
        <div className="text-sm font-bold text-rose-300">{title}</div>
        {this.state.message && (
          <div className="max-w-md truncate text-xs text-slate-400 font-mono">
            {this.state.message}
          </div>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={this.handleReload}
            className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition cursor-pointer"
          >
            {retryLabel}
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition cursor-pointer"
          >
            {reloadLabel}
          </button>
        </div>
      </div>
    );
  }
}
