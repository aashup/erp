// Runs in the app window before the web app. Gives it `window.desktop` (fe/src/lib/desktop.ts), and
// makes the browser features it uses work in a native window. __IS_MAC__ and __SERVER_URL__ are
// filled in by main.rs.
(() => {
  const isMac = __IS_MAC__;
  const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);

  window.desktop = {
    // The page itself carries the address, so it is right after a change and reload
    get serverUrl() { return document.documentElement?.dataset.serverUrl || __SERVER_URL__; },
    setServerUrl: (url) => invoke('set_server_url', { url }),
    setTheme: (theme) => { void invoke('set_theme', { theme }); },
  };

  // The app menu follows the language chosen in the app
  addEventListener('DOMContentLoaded', () => { void invoke('set_language', { language: document.documentElement.lang }); });

  // Ask the system not to clear offline data, such as unsent bills, when the disk is full
  void navigator.storage?.persist?.().catch(() => undefined);

  // The native web view on a Mac has no confirm() and alert(), and answers "no" by itself.
  // The page has to wait for the answer, so this must be a synchronous request.
  if (isMac) {
    const ask = (kind, message) => {
      const request = new XMLHttpRequest();
      request.open('POST', `/__desktop/${kind}`, false);
      request.send(String(message ?? ''));
      return request.responseText === 'yes';
    };
    window.confirm = (message) => ask('confirm', message);
    window.alert = (message) => { ask('alert', message); };
  }

  // An uploaded file does not always reach a native request handler, but plain bytes do
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (body) {
    if (!(body instanceof FormData || body instanceof Blob)) return send.call(this, body);
    const encoded = new Response(body);
    encoded.arrayBuffer().then((bytes) => {
      if (this.readyState !== XMLHttpRequest.OPENED) return; // cancelled meanwhile
      if (body instanceof FormData) this.setRequestHeader('Content-Type', encoded.headers.get('Content-Type'));
      send.call(this, bytes);
    }, () => this.dispatchEvent(new ProgressEvent('error')));
  };

  // A native handler cannot fail like a lost connection does, so it marks its answer instead
  const nativeFetch = window.fetch;
  window.fetch = async (...args) => {
    const answer = await nativeFetch(...args);
    if (answer.headers.get('X-Desktop-Unreachable')) throw new TypeError('Failed to fetch');
    return answer;
  };

  // The app prints invoices, receipts and labels by filling an empty window. Here that window is a
  // native one with the finished page. It stays open after printing, and the user closes it.
  const nativeOpen = window.open;
  window.open = (url, target, features = '') => {
    if (url && url !== 'about:blank') return nativeOpen.call(window, url, target, features);
    const size = (name) => Number(new RegExp(`${name}=(\\d+)`).exec(features)?.[1]) || null;
    let html = '';
    let opened;
    const page = {
      onload: null,
      document: {
        write: (text) => { html += text; },
        close: () => {
          opened ??= invoke('open_print_window', { html, width: size('width'), height: size('height') });
          opened.then(() => page.onload?.(), (error) => console.error(error));
        },
      },
      focus() {},
      close() {},
      print: () => { opened?.then((label) => invoke('print_window', { label })).catch((error) => console.error(error)); },
    };
    return page;
  };
})();
