import { Component, type ErrorInfo, type ReactElement, type ReactNode } from 'react';
import * as SplashScreen from 'expo-splash-screen';
import { Message } from '@/components/ui';
import { reportCrash } from '@/lib/crashReport';
import { tr } from '@/i18n';

/** Reports a crash in its children and shows a message in their place instead of closing the app. */
export class CrashBoundary extends Component<{ children: ReactNode; screen?: string }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    SplashScreen.hideAsync().catch(() => undefined); // a crash at startup would leave it covering the message
    reportCrash(error, 'render', info.componentStack, this.props.screen);
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <Message title={tr('This screen crashed')}
        detail={tr('We have recorded the problem. If you were saving something, check whether it was saved before entering it again.')}
        action={tr('Try again')} onAction={() => this.setState({ crashed: false })} />
    );
  }
}

/** For a navigator's screenLayout: each screen crashes alone, so the back button and tabs keep working. */
export const crashSafeScreen = ({ children, route }: { children: ReactElement; route: { name: string } }) =>
  <CrashBoundary screen={route.name}>{children}</CrashBoundary>;
