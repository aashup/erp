/** What the Mac and Windows app adds to the page. Undefined in a browser. See electron/preload/index.cts. */
interface DesktopBridge {
  /** The ERP server this computer uses, e.g. https://erp.example.com */
  serverUrl: string;
  setServerUrl: (url: string) => Promise<'saved' | 'invalid' | 'unreachable'>;
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}

export const desktop = window.desktop;

/** Where links given to customers must point. The desktop app's own address works only on this computer. */
export const publicOrigin = () => desktop?.serverUrl || import.meta.env.VITE_API_URL || window.location.origin;
