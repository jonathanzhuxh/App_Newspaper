import { accessPath } from '/private/routes.js?v=9';
import { clearSession, readSession } from '/private/session.js?v=1';
import { verifyContentKey } from '/private/vault.js?v=4';
import { loadArchive } from '/private/envelope.js?v=1';
import { readLocalVault, readPublishedVault } from '/private/vault-store.js?v=1';

const source = 'https://raw.githubusercontent.com/jonathanzhuxh/app_newspaper/main/';
const basePath = new URL("../", import.meta.url).pathname;
const editions = new Map([
  ['newspaper', { file: 'index', path: basePath }],
  ['newspaper-morning', { file: 'morning', path: basePath + 'morning.html' }],
  ['newspaper-evening', { file: 'evening', path: basePath + 'evening.html' }],
]);
const first = document.documentElement.dataset.project;
const view = document.getElementById('project-view');
const feedback = document.getElementById('project-state');
const menu = document.getElementById('project-editions');
const bar = document.getElementById('project-bar');
const loading = document.getElementById('project-loading');
const lockBtn = document.getElementById('lock-btn');
let active = first;
let expiryTimer;
let sessionExpiry;
let controller;
let authorized = false;
let concealed = false;
let bundle = null;

async function verify(key) {
  const local = readLocalVault();
  if (local && await verifyContentKey(local.vault, key)) return true;
  const published = await readPublishedVault();
  return Boolean(published && await verifyContentKey(published, key));
}

function fail(message) {
  loading.hidden = true;
  feedback.textContent = message;
}

function conceal() {
  clearTimeout(expiryTimer);
  controller?.abort();
  authorized = false;
  concealed = true;
  bar.hidden = true;
  loading.hidden = false;
  feedback.textContent = '';
  view.replaceChildren();
  bundle = null;
}

function lock() {
  clearSession();
  conceal();
  location.replace(accessPath(active));
}

function markEdition(route) {
  for (const link of menu.querySelectorAll('[data-edition]')) {
    if (link.dataset.edition === route) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

async function renderEdition(route, signal) {
  const html = bundle?.[editions.get(route).file];
  if (typeof html !== 'string') throw new Error('Newspaper source unavailable');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const title = doc.querySelector('h1.masthead-title')?.textContent ?? doc.title;
  const indicated = title.match(/morning|evening/i)?.[0].toLowerCase();

  for (const node of doc.querySelectorAll('script, base, meta[http-equiv], iframe, object, embed, link[rel="preconnect"], .edition-bar, .edition-tab, .edition-brand')) {
    node.remove();
  }
  for (const anchor of doc.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href');
    if (href.startsWith('#')) continue;
    try {
      const url = new URL(href);
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Unsupported URL');
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    } catch {
      anchor.removeAttribute('href');
    }
  }

  const csp = doc.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content = "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; form-action 'none'; base-uri 'none'";
  doc.head.prepend(csp);
  const frame = document.createElement('iframe');
  frame.title = 'Newspaper';
  frame.referrerPolicy = 'no-referrer';
  frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
  frame.srcdoc = '<!doctype html>\n' + doc.documentElement.outerHTML;
  return { frame, selection: route === 'newspaper' && indicated ? 'newspaper-' + indicated : route };
}

async function show(route) {
  controller?.abort();
  const { signal } = controller = new AbortController();
  active = route;
  markEdition(route);
  feedback.textContent = '';
  try {
    const { frame, selection } = await renderEdition(route, signal);
    if (signal.aborted || !authorized) return;
    frame.addEventListener('load', () => {
      if (signal.aborted || !authorized) return;
      if (sessionExpiry <= Date.now()) { lock(); return; }
      markEdition(selection);
      loading.hidden = true;
      bar.hidden = false;
    }, { once: true });
    view.replaceChildren(frame);
  } catch {
    if (!signal.aborted) fail('暂时无法读取报纸，请稍后刷新。');
  }
}

lockBtn.addEventListener('click', lock);
menu.addEventListener('click', event => {
  const link = event.target.closest('a[data-edition]');
  if (!link || !authorized || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const route = link.dataset.edition;
  if (!editions.has(route)) return;
  event.preventDefault();
  if (route === active) return;
  history.pushState({ route }, '', editions.get(route).path);
  show(route);
});

window.addEventListener('popstate', event => {
  const route = event.state?.route ?? first;
  if (authorized && editions.has(route) && route !== active) show(route);
});
window.addEventListener('pagehide', conceal);
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});

async function start() {
  if (!editions.has(first)) {
    fail('无法识别报纸期次，请从私人领域重新打开。');
    return;
  }
  const session = await readSession();
  try {
    if (!session || !await verify(session.rawKey) || session.expires <= Date.now()) {
      if (!concealed) lock();
      return;
    }
    if (concealed) return;
    const opened = await loadArchive(session.rawKey, 'newspaper', source);
    if (concealed) return;
    if (opened.status !== 'ready') {
      fail(opened.status === 'missing-key'
        ? '尚未配置报纸加密密钥（请在私人领域「Profile」生成 newspaper-key.json）。'
        : '加密报纸尚未发布。');
      return;
    }
    bundle = JSON.parse(opened.text);
  } catch {
    if (!concealed) fail('暂时无法验证私人档案，请刷新后重试。');
    return;
  } finally {
    session?.rawKey.fill(0);
  }

  if (session.expires <= Date.now()) { lock(); return; }
  authorized = true;
  sessionExpiry = session.expires;
  expiryTimer = setTimeout(lock, Math.max(0, sessionExpiry - Date.now()));
  const url = new URL(location.href);
  url.searchParams.delete('entry');
  history.replaceState({ route: first }, '', url);
  show(first);
}
start();
