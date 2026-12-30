import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { reportCrash } from '@/lib/crashReport';
import { tr } from '@/i18n';

interface Props {
  children: ReactNode;
  /** The crash message goes away when this changes, for example when another page is opened. */
  resetKey?: string;
}

/** Reports a crash in its children and shows a message in their place instead of a blank screen. */
export class CrashBoundary extends Component<Props, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    reportCrash(error, 'render', info.componentStack);
  }

  componentDidUpdate(previous: Props) {
    if (this.state.crashed && previous.resetKey !== this.props.resetKey) this.setState({ crashed: false });
  }

  render() {
    if (!this.state.crashed) return this.props.children;

    return (
      <div role="alert" className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">{tr('This page crashed')}</h1>
        <p className="mt-2 max-w-md text-sm text-gray-500 dark:text-gray-400">
          {tr('We have recorded the problem. If you were saving something, check whether it was saved before entering it again.')}
        </p>
        <div className="mt-6 flex gap-3">
          <Button onClick={() => this.setState({ crashed: false })}>{tr('Try again')}</Button>
          <Button variant="secondary" onClick={() => window.location.assign('/')}>{tr('Go to dashboard')}</Button>
        </div>
      </div>
    );
  }
}
