/**
 * Answers every request the window makes to app://erp: the built web app from disk, and /api from
 * the ERP server. The page sees one address, so the web app needs no CORS or separate API address.
 * Nothing here imports Electron, so tests can run it with Node.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const APP_ORIGIN = 'app://erp';
/** Used until the user picks another server on the sign-in screen. */
export const DEFAULT_SERVER_URL = 'https://api.xtrox.com';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)$/;

/** The server's origin, or null if it is not an address we may send passwords to. */
export function normalizeServerUrl(input: string): string | null {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  // Plain http only inside the shop's own network
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOST.test(url.hostname))) return null;
  return url.origin;
}

interface Options {
  distDir: string;
  serverUrl: () => string;
  /** Rejects when the server cannot be reached. */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

export function createHandler({ distDir, serverUrl, fetch }: Options) {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (`${url.protocol}//${url.host}` !== APP_ORIGIN) return new Response('Not found', { status: 404 });
    if (url.pathname.startsWith('/api/') || url.pathname === '/up') {
      return forward(request, serverUrl() + url.pathname + url.search, fetch);
    }
    return file(distDir, url.pathname);
  };
}

async function forward(request: Request, target: string, fetch: Options['fetch']): Promise<Response> {
  const headers = new Headers(request.headers);
  for (const name of ['origin', 'referer', 'host', 'cookie', 'content-length']) headers.delete(name);
  // Read whole, because PHP's own server does not accept a body of unknown length
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer();

  let answer: Response;
  try {
    answer = await fetch(target, { method: request.method, headers, body, credentials: 'omit' });
  } catch {
    return Response.error(); // the page sees a network error and saves offline
  }
  const answerHeaders = new Headers(answer.headers);
  // The body is already unpacked, and the app signs in with a token rather than cookies
  for (const name of ['content-encoding', 'content-length', 'transfer-encoding', 'set-cookie']) answerHeaders.delete(name);
  const empty = [204, 205, 304].includes(answer.status);
  return new Response(empty ? null : answer.body, { status: answer.status, statusText: answer.statusText, headers: answerHeaders });
}

async function file(distDir: string, pathname: string): Promise<Response> {
  let relative: string;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return new Response('Bad address', { status: 400 });
  }
  const full = path.join(distDir, path.normalize(relative));
  if (!full.startsWith(distDir + path.sep)) return new Response('Not found', { status: 404 });

  const type = TYPES[path.extname(full).toLowerCase()];
  if (type && !full.endsWith('.html')) {
    try {
      return new Response(new Uint8Array(await readFile(full)), { headers: { 'Content-Type': type } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  }
  // Every other path is a screen of the app, such as /sales/invoices
  const html = await readFile(path.join(distDir, 'index.html'), 'utf8');
  return new Response(html, { headers: { 'Content-Type': TYPES['.html'], 'Content-Security-Policy': contentPolicy(html) } });
}

/** Only the app's own scripts may run, also inside print windows and invoice templates. */
export function contentPolicy(html: string): string {
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);
  return [
    "default-src 'self'",
    `script-src 'self' ${inline.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http:", // logos and photos come from the server
    "font-src 'self' data:",
    "frame-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}
