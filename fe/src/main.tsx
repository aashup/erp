import '@/lib/crashReportStart'; // must stay first
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts.css';
import './index.css';
import App from './App';
import { currentLanguage } from '@/i18n';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { CrashBoundary } from '@/components/CrashBoundary';
import { desktop } from '@/lib/desktop';
import { registerSW } from 'virtual:pwa-register';

// The desktop app keeps its files and answers itself, so it needs no service worker
if (!desktop) {
  registerSW({ immediate: false });
}

document.documentElement.lang = currentLanguage();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrashBoundary>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </CrashBoundary>
  </StrictMode>
);
