import { accessPath } from '/private/routes.js?v=9';
import { clearSession, readSession } from '/private/session.js?v=1';
import { verifyContentKey } from '/private/vault.js?v=4';
import { openEnvelope } from '/private/envelope.js?v=1';
import { readLocalVault, readPublishedVault } from '/private/vault-store.js?v=1';

const REPO_OWNER = 'jonathanzhuxh';
const REPO_NAME = 'app_newspaper';
const REPO_BRANCH = 'main';
const source = `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${REPO_BRANCH}/`;
const SOURCES_STORAGE_KEY = 'newspaper_sources_draft_v1';

const basePath = new URL('../', import.meta.url).pathname;
const editions = new Map([
  ['newspaper', { file: 'index', path: basePath }],
  ['newspaper-morning', { file: 'morning', path: basePath + 'morning.html' }],
  ['newspaper-evening', { file: 'evening', path: basePath + 'evening.html' }],
]);

const KIND_LABELS = {
  rss: 'RSS / Atom',
  api: 'JSON API',
  web: '官方网页',
  x: 'X',
  ig: 'Instagram',
  fb: 'Facebook',
};

const first = document.documentElement.dataset.project;
const view = document.getElementById('project-view');
const feedback = document.getElementById('project-state');
const menu = document.getElementById('project-editions');
const viewMenu = document.getElementById('project-views');
const bar = document.getElementById('project-bar');
const loading = document.getElementById('project-loading');
const lockBtn = document.getElementById('lock-btn');

let active = first;
let activeView = 'general'; // 'general' | 'special' | 'sources'
let expiryTimer;
let sessionExpiry;
let controller;
let authorized = false;
let concealed = false;
let bundle = null;
let sourcesState = null; // { version, sections, sources }
let sourcesDirty = false;
let filterSection = 'all';
let filterKind = 'all';
let filterQuery = '';

function publicHttpUrl(value) {
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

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
  sourcesState = null;
  document.getElementById('sm-modal-backdrop')?.remove();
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

function markView(v) {
  if (!viewMenu) return;
  for (const btn of viewMenu.querySelectorAll('[data-view]')) {
    if (btn.dataset.view === v) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
}

async function renderEdition(route, partView) {
  const html = bundle?.[editions.get(route).file];
  if (typeof html !== 'string') throw new Error('Newspaper source unavailable');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const title = doc.querySelector('h1.masthead-title')?.textContent ?? doc.title;
  const indicated = title.match(/morning|evening/i)?.[0].toLowerCase();

  for (const node of doc.querySelectorAll('script, base, meta[http-equiv], iframe, object, embed, link[rel="preconnect"], .edition-bar, .edition-tab, .edition-brand')) {
    node.remove();
  }

  // Split 常规新闻 / 专题新闻 cleanly when unified template markers exist.
  const hasGeneral = Boolean(doc.querySelector('[data-part="general"]'));
  const hasSpecial = Boolean(doc.querySelector('[data-part="special"]'));
  if (hasGeneral && hasSpecial) {
    if (partView === 'general') {
      doc.querySelector('[data-part="special"]')?.remove();
    } else if (partView === 'special') {
      doc.querySelector('[data-part="general"]')?.remove();
    }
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

/* ==================== 消息源管理 ==================== */

async function loadRemoteSources() {
  try {
    const res = await fetch(`${source}sources.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) return await res.json();
  } catch { /* fall back to bundle.sources */ }
  if (bundle?.sources && Array.isArray(bundle.sources.sources)) {
    return structuredClone(bundle.sources);
  }
  return { version: 1, sections: [], sources: [] };
}

async function ensureSourcesLoaded(forceRemote = false) {
  if (!forceRemote && sourcesState) return sourcesState;
  if (!forceRemote) {
    try {
      const saved = localStorage.getItem(SOURCES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.sources)) {
          sourcesState = parsed;
          sourcesDirty = true;
          return sourcesState;
        }
      }
    } catch { /* ignore broken localStorage */ }
  }
  sourcesState = await loadRemoteSources();
  sourcesDirty = false;
  return sourcesState;
}

function persistLocalSources() {
  sourcesDirty = true;
  try {
    localStorage.setItem(SOURCES_STORAGE_KEY, JSON.stringify(sourcesState));
  } catch { /* quota exceeded */ }
}

function downloadSourcesJson() {
  const blob = new Blob([JSON.stringify(sourcesState, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'sources.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function openSourceModal(existing = null, defaultSection = '') {
  document.getElementById('sm-modal-backdrop')?.remove();
  if (!authorized || activeView !== 'sources' || sessionExpiry <= Date.now()) return;
  const sections = sourcesState?.sections || [];
  const isEdit = Boolean(existing);
  const secOptions = sections.map(s => {
    const partLabel = s.part === 'general' ? '常规' : '专题';
    const selected = (existing?.section || defaultSection || sections[0]?.id) === s.id ? 'selected' : '';
    return `<option value="${esc(s.id)}" ${selected}>[${partLabel}] ${esc(s.title)}</option>`;
  }).join('');

  const kindOptions = Object.entries(KIND_LABELS).map(([k, label]) => {
    const selected = (existing?.kind || 'rss') === k ? 'selected' : '';
    return `<option value="${esc(k)}" ${selected}>${esc(label)}</option>`;
  }).join('');

  const backdrop = document.createElement('div');
  backdrop.id = 'sm-modal-backdrop';
  backdrop.className = 'sm-modal-backdrop';
  backdrop.innerHTML = `
    <div class="sm-modal" role="dialog" aria-modal="true" aria-labelledby="sm-modal-title">
      <div class="sm-modal-head">
        <h3 id="sm-modal-title">${isEdit ? '编辑消息源' : '新增消息源'}</h3>
        <button type="button" class="sm-icon-btn" data-close aria-label="关闭">✕</button>
      </div>
      <div class="sm-form">
        <label>所属板块
          <select id="sm-f-section">${secOptions}</select>
        </label>
        <div class="sm-form-row">
          <label>名称
            <input id="sm-f-name" type="text" placeholder="如：CNA 新加坡 RSS" value="${esc(existing?.name || '')}" required>
          </label>
          <label>类型
            <select id="sm-f-kind">${kindOptions}</select>
          </label>
        </div>
        <label>链接 URL
          <input id="sm-f-url" type="url" placeholder="https://..." value="${esc(existing?.url || '')}" required>
        </label>
        <div class="sm-form-row">
          <label>备用链接（可选）
            <input id="sm-f-fallback" type="url" placeholder="RSS 失败回退地址或跨平台链接" value="${esc(existing?.fallback_url || '')}">
          </label>
          <label>抓取条数上限（RSS/API）
            <input id="sm-f-limit" type="number" min="0" max="30" value="${esc(existing?.limit ?? 5)}">
          </label>
        </div>
        <label>备注说明（可选）
          <input id="sm-f-note" type="text" placeholder="用途或筛选规则" value="${esc(existing?.note || '')}">
        </label>
        <label class="sm-check-row">
          <input id="sm-f-enabled" type="checkbox" ${existing?.enabled !== false ? 'checked' : ''}>
          <span>启用该消息源</span>
        </label>
        <p id="sm-f-err" class="sm-status err" hidden></p>
      </div>
      <div class="sm-modal-foot">
        <button type="button" class="sm-btn" data-close>取消</button>
        <button type="button" class="sm-btn primary" id="sm-f-save">保存</button>
      </div>
    </div>
  `;

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop || e.target.closest('[data-close]')) backdrop.remove();
  });

  backdrop.querySelector('#sm-f-save').addEventListener('click', () => {
    if (!authorized || activeView !== 'sources' || sessionExpiry <= Date.now()) return;
    const section = backdrop.querySelector('#sm-f-section').value;
    const name = backdrop.querySelector('#sm-f-name').value.trim();
    const kind = backdrop.querySelector('#sm-f-kind').value;
    const url = backdrop.querySelector('#sm-f-url').value.trim();
    const fallback_url = backdrop.querySelector('#sm-f-fallback').value.trim();
    const limit = Math.max(0, parseInt(backdrop.querySelector('#sm-f-limit').value || '0', 10) || 0);
    const note = backdrop.querySelector('#sm-f-note').value.trim();
    const enabled = backdrop.querySelector('#sm-f-enabled').checked;
    const errEl = backdrop.querySelector('#sm-f-err');

    if (!name || !url) {
      errEl.textContent = '请填写名称和链接 URL。';
      errEl.hidden = false;
      return;
    }
    try {
      if (!publicHttpUrl(url) || (fallback_url && !publicHttpUrl(fallback_url))) throw new Error('protocol');
    } catch {
      errEl.textContent = '请输入不含用户名或密码的有效 http/https 链接。';
      errEl.hidden = false;
      return;
    }

    if (isEdit) {
      Object.assign(existing, { section, name, kind, url, fallback_url, limit, note, enabled });
    } else {
      const slug = `${kind}_${section}_${Date.now().toString(36)}`;
      sourcesState.sources.push({ id: slug, section, name, kind, url, fallback_url, limit, note, enabled });
    }
    persistLocalSources();
    backdrop.remove();
    renderSourcesManager();
  });

  document.body.appendChild(backdrop);
  backdrop.querySelector('#sm-f-name').focus();
}

async function renderSourcesManager() {
  const signal = controller?.signal;
  await ensureSourcesLoaded();
  if (signal?.aborted || !authorized || activeView !== 'sources' || sessionExpiry <= Date.now()) return;
  loading.hidden = true;
  bar.hidden = false;
  feedback.textContent = '';
  const sections = sourcesState.sections || [];
  const allSources = sourcesState.sources || [];
  const enabledCount = allSources.filter(s => s.enabled !== false).length;

  const wrapper = document.createElement('div');
  wrapper.className = 'sm-wrap';

  const secOptions = [
    `<option value="all" ${filterSection === 'all' ? 'selected' : ''}>全部板块（12）</option>`,
    `<option value="part:general" ${filterSection === 'part:general' ? 'selected' : ''}>第一部分：常规新闻</option>`,
    `<option value="part:special" ${filterSection === 'part:special' ? 'selected' : ''}>第二部分：专题新闻</option>`,
    ...sections.map(s => `<option value="${esc(s.id)}" ${filterSection === s.id ? 'selected' : ''}>${esc(s.title)}</option>`),
  ].join('');

  const kindOptions = [
    `<option value="all" ${filterKind === 'all' ? 'selected' : ''}>全部类型</option>`,
    ...Object.entries(KIND_LABELS).map(([k, label]) => `<option value="${esc(k)}" ${filterKind === k ? 'selected' : ''}>${esc(label)}</option>`),
  ].join('');

  wrapper.innerHTML = `
    <div class="sm-sheet">
      <div class="sm-header">
        <div>
          <h2 class="sm-title">消息源管理</h2>
          <p class="sm-sub">共 ${allSources.length} 个固定数据源（已启用 ${enabledCount} 个）· 修改仅保存在此浏览器。可导出 <code>sources.json</code> ，再审核更新生成器配置。请勿填写凭据。</p>
        </div>
        <div class="sm-actions">
          <button type="button" class="sm-btn primary" id="sm-add-btn">+ 新增消息源</button>
          <button type="button" class="sm-btn" id="sm-export-btn">导出 sources.json</button>
          ${sourcesDirty ? '<button type="button" class="sm-btn danger-ghost" id="sm-reset-btn">放弃本地修改</button>' : ''}
        </div>
      </div>

      <p id="sm-status" class="sm-status">${sourcesDirty ? '有本地草稿，尚未应用到日报生成器。' : ''}</p>

      <div class="sm-filters">
        <select id="sm-filter-sec" aria-label="按板块筛选">${secOptions}</select>
        <select id="sm-filter-kind" aria-label="按类型筛选">${kindOptions}</select>
        <input id="sm-filter-q" type="search" placeholder="搜索名称、URL 或备注…" value="${esc(filterQuery)}">
      </div>

      <div id="sm-groups" class="sm-groups"></div>
    </div>
  `;

  const groupsEl = wrapper.querySelector('#sm-groups');
  const q = filterQuery.trim().toLowerCase();

  for (const sec of sections) {
    if (filterSection === 'part:general' && sec.part !== 'general') continue;
    if (filterSection === 'part:special' && sec.part !== 'special') continue;
    if (filterSection !== 'all' && !filterSection.startsWith('part:') && filterSection !== sec.id) continue;

    const items = allSources.filter(src => {
      if (src.section !== sec.id) return false;
      if (filterKind !== 'all' && src.kind !== filterKind) return false;
      if (q) {
        const hay = `${src.name} ${src.url} ${src.note || ''} ${src.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (q && items.length === 0) continue;

    const card = document.createElement('section');
    card.className = 'sm-group';
    const partBadge = sec.part === 'general' ? '<span class="sm-part general">常规</span>' : '<span class="sm-part special">专题</span>';
    card.innerHTML = `
      <div class="sm-group-head">
        <div class="sm-group-title-wrap">
          ${partBadge}
          <h3>${esc(sec.title)}</h3>
          <span class="sm-group-sub">${esc(sec.subtitle || '')}</span>
        </div>
        <button type="button" class="sm-mini-btn" data-add-sec="${esc(sec.id)}">+ 添加到本栏</button>
      </div>
      <div class="sm-list"></div>
    `;
    const listEl = card.querySelector('.sm-list');

    if (items.length === 0) {
      listEl.innerHTML = '<div class="sm-empty">当前筛选条件下无消息源。</div>';
    } else {
      for (const src of items) {
        const row = document.createElement('div');
        row.className = `sm-row ${src.enabled === false ? 'disabled' : ''}`;
        const kindLabel = KIND_LABELS[src.kind] || src.kind;
        const limitTag = (src.kind === 'rss' || src.kind === 'api') && src.limit ? `<span class="sm-badge mute">Top ${esc(src.limit)}</span>` : '';
        row.innerHTML = `
          <label class="sm-toggle" title="启用/停用">
            <input type="checkbox" data-toggle="${esc(src.id)}" ${src.enabled !== false ? 'checked' : ''}>
          </label>
          <div class="sm-row-main">
            <div class="sm-row-top">
              <a href="${esc(publicHttpUrl(src.url) || '#')}" target="_blank" rel="noopener noreferrer" class="sm-name">${esc(src.name)}</a>
              <span class="sm-badge kind-${esc(src.kind)}">${esc(kindLabel)}</span>
              ${limitTag}
            </div>
            <div class="sm-row-meta">
              <span class="sm-url">${esc(src.url)}</span>
              ${src.note ? `<span class="sm-note">· ${esc(src.note)}</span>` : ''}
            </div>
          </div>
          <div class="sm-row-ops">
            <button type="button" class="sm-mini-btn" data-edit="${esc(src.id)}">编辑</button>
            <button type="button" class="sm-mini-btn danger" data-del="${esc(src.id)}">删除</button>
          </div>
        `;
        listEl.appendChild(row);
      }
    }
    groupsEl.appendChild(card);
  }

  wrapper.querySelector('#sm-add-btn').addEventListener('click', () => openSourceModal(null, filterSection.startsWith('part:') || filterSection === 'all' ? '' : filterSection));
  wrapper.querySelector('#sm-export-btn').addEventListener('click', downloadSourcesJson);
  wrapper.querySelector('#sm-reset-btn')?.addEventListener('click', async () => {
    if (!confirm('确定放弃所有本地修改，重新载入仓库中的 sources.json？')) return;
    localStorage.removeItem(SOURCES_STORAGE_KEY);
    await ensureSourcesLoaded(true);
    renderSourcesManager();
  });

  wrapper.querySelector('#sm-filter-sec').addEventListener('change', e => {
    filterSection = e.target.value;
    renderSourcesManager();
  });
  wrapper.querySelector('#sm-filter-kind').addEventListener('change', e => {
    filterKind = e.target.value;
    renderSourcesManager();
  });
  wrapper.querySelector('#sm-filter-q').addEventListener('input', e => {
    filterQuery = e.target.value;
    renderSourcesManager();
  });

  groupsEl.addEventListener('click', e => {
    const addSec = e.target.closest('[data-add-sec]')?.dataset.addSec;
    if (addSec) { openSourceModal(null, addSec); return; }

    const editId = e.target.closest('[data-edit]')?.dataset.edit;
    if (editId) {
      const target = sourcesState.sources.find(s => s.id === editId);
      if (target) openSourceModal(target);
      return;
    }

    const delId = e.target.closest('[data-del]')?.dataset.del;
    if (delId) {
      const target = sourcesState.sources.find(s => s.id === delId);
      if (target && confirm(`确定删除消息源「${target.name}」？`)) {
        sourcesState.sources = sourcesState.sources.filter(s => s.id !== delId);
        persistLocalSources();
        renderSourcesManager();
      }
    }
  });

  groupsEl.addEventListener('change', e => {
    const toggleId = e.target.dataset?.toggle;
    if (!toggleId) return;
    const target = sourcesState.sources.find(s => s.id === toggleId);
    if (target) {
      target.enabled = e.target.checked;
      persistLocalSources();
      renderSourcesManager();
    }
  });

  view.replaceChildren(wrapper);
}

/* ==================== 主视图切换 ==================== */

async function show(route) {
  controller?.abort();
  const { signal } = controller = new AbortController();
  active = route;
  markEdition(route);
  markView(activeView);
  feedback.textContent = '';

  if (activeView === 'sources') {
    await renderSourcesManager();
    return;
  }

  try {
    const { frame, selection } = await renderEdition(route, activeView);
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

viewMenu?.addEventListener('click', event => {
  const btn = event.target.closest('button[data-view]');
  if (!btn || !authorized) return;
  const nextView = btn.dataset.view;
  if (!['general', 'special', 'sources'].includes(nextView) || nextView === activeView) return;
  activeView = nextView;
  show(active);
});

menu.addEventListener('click', event => {
  const link = event.target.closest('a[data-edition]');
  if (!link || !authorized || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const route = link.dataset.edition;
  if (!editions.has(route)) return;
  event.preventDefault();
  if (activeView === 'sources') activeView = 'general';
  if (route === active && activeView !== 'sources') { show(route); return; }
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


async function fetchArchiveFile(file, signal) {
  const response = await fetch(new URL(file, source), {
    credentials: 'omit', cache: 'no-store', signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Unable to fetch encrypted newspaper');
  return response.json();
}

function editionTime(html) {
  if (typeof html !== 'string') return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const match = [...doc.querySelectorAll('.dateline-val')]
    .map(node => node.textContent.trim())
    .find(value => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} SGT$/.test(value));
  return match || '';
}

async function loadNewspaper(rawKey, signal) {
  const config = await fetchArchiveFile('newspaper-key.json', signal);
  if (!config) return { status: 'missing-key' };
  const decrypt = async file => {
    const archive = await fetchArchiveFile(file, signal);
    return archive && JSON.parse(await openEnvelope(rawKey, 'newspaper', config, archive));
  };
  const files = ['editions.enc.json', 'editions/morning.enc.json', 'editions/evening.enc.json'];
  const results = await Promise.allSettled(files.map(decrypt));
  const value = idx => results[idx].status === 'fulfilled' ? results[idx].value : null;
  const legacy = value(0);
  const merged = { ...legacy };
  for (const [idx, slot] of [[1, 'morning'], [2, 'evening']]) {
    const entry = value(idx);
    const stamp = editionTime(entry?.html);
    if (entry?.edition === slot && stamp && stamp > editionTime(merged[slot])) {
      merged[slot] = entry.html;
    }
  }
  for (const slot of ['morning', 'evening']) {
    if (typeof merged[slot] === 'string' && (
      typeof merged.index !== 'string' || editionTime(merged[slot]) > editionTime(merged.index)
    )) merged.index = merged[slot];
  }
  if (typeof merged.index !== 'string') {
    if (results.some(r => r.status === 'rejected')) throw new Error('Unable to decrypt newspaper');
    return { status: 'pending' };
  }
  return { status: 'ready', bundle: merged };
}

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
    const { signal } = controller = new AbortController();
    const opened = await loadNewspaper(session.rawKey, signal);
    if (concealed) return;
    if (opened.status !== 'ready') {
      fail(opened.status === 'missing-key'
        ? '尚未配置报纸加密密钥（请在私人领域「Profile」生成 newspaper-key.json）。'
        : '加密报纸尚未发布。');
      return;
    }
    bundle = opened.bundle;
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
