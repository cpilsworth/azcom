/**
 * Email for Mailchimp — an Experience Workspace app (Prepare menu, or da.live/app/...) that
 * turns a press release into email HTML for Mailchimp's "Code your own" template.
 *
 * Page source: the previewed .plain.html (same origin as this app on *.preview.da.live, or
 * aem.page when run outside Experience Workspace). The conversion is in convert.js.
 */
import DA_SDK from 'https://da.live/nx/utils/sdk.js';
import { createContext, convert } from './convert.js';

const ADMIN = 'https://admin.hlx.page';
const DEFAULT = { org: 'cpilsworth', site: 'azcom' };

const root = document.querySelector('main.ee');
const state = {
  org: DEFAULT.org,
  site: DEFAULT.site,
  token: null,
  path: '',
  liveOrigin: '',
  utm: true,
  footer: true,
  preheader: null, // null = taken from the page
  result: null,
  status: null, // { live, preview }
  message: null,
  busy: false,
};

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  });
  children.flat().forEach((c) => {
    if (c == null || c === false) return;
    el.append(c.nodeType ? c : document.createTextNode(c));
  });
  return el;
}

/* ---------- paths ---------- */

// Accepts a path, a da.live/author.aem.live editor URL (#/org/site/path) or an aem.page/live URL.
function parseTarget(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.hash.startsWith('#/')) {
      const [org, site, ...rest] = url.hash.slice(2).split('/');
      return { org, site, path: `/${rest.join('/')}` };
    }
    const m = url.hostname.match(/^[^.]+--([^.]+)--([^.]+)\.(aem|hlx)\.(page|live)$/);
    if (m) return { org: m[2], site: m[1], path: url.pathname };
    return null;
  } catch {
    return raw.startsWith('/') ? { org: state.org, site: state.site, path: raw } : null;
  }
}

const cleanPath = (p) => p.replace(/\.(plain\.)?html$/, '').replace(/\/index$/, '/');
const liveOriginFor = (org, site) => `https://main--${site}--${org}.aem.live`;
const previewOriginFor = (org, site) => `https://main--${site}--${org}.aem.page`;

/* ---------- loading ---------- */

async function fetchPlain(path) {
  // inside Experience Workspace this app runs on main--site--org.preview.da.live, which
  // serves the previewed page to the signed-in author; outside it, aem.page does
  const local = /\.preview\.da\.live$/.test(window.location.hostname)
    && window.location.hostname.startsWith(`main--${state.site}--${state.org}.`);
  const origin = local ? window.location.origin : previewOriginFor(state.org, state.site);
  const res = await fetch(`${origin}${path}.plain.html`, { cache: 'no-store' });
  if (!res.ok) throw new Error(res.status === 404 ? 'the page has not been previewed yet' : `HTTP ${res.status}`);
  return res.text();
}

async function fetchLogo() {
  try {
    const nav = await fetchPlain('/nav');
    const img = new DOMParser().parseFromString(nav, 'text/html').querySelector('img');
    const src = img?.getAttribute('src');
    if (!src || !/\/media_[0-9a-f]+\.png/.test(src)) return null;
    const url = new URL(src, `${state.liveOrigin}/`);
    return { src: `${state.liveOrigin}${url.pathname}?width=320&format=png&optimize=medium`, alt: img.alt || 'AstraZeneca' };
  } catch {
    return null;
  }
}

// the page's meta description (from the rendered page), for the inbox preview text
async function fetchDescription(path) {
  try {
    const res = await fetch(`${previewOriginFor(state.org, state.site)}${path}`, { cache: 'no-store' });
    if (!res.ok) return '';
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    return doc.querySelector('meta[name="description"]')?.content?.replace(/\s*\.\.\.$/, '...') || '';
  } catch {
    return '';
  }
}

async function fetchStatus(path) {
  if (!state.token) return null;
  try {
    const res = await fetch(`${ADMIN}/status/${state.org}/${state.site}/main${path}`, { headers: { Authorization: `Bearer ${state.token}` } });
    if (!res.ok) return null;
    const j = await res.json();
    return { live: j.live?.status, preview: j.preview?.status, liveModified: j.live?.lastModified, previewModified: j.preview?.lastModified };
  } catch {
    return null;
  }
}

let logoPromise;
async function build() {
  if (!state.path) return;
  state.busy = true;
  state.message = null;
  render();
  try {
    logoPromise ||= fetchLogo();
    const [plain, logo, status, description] = await Promise.all([
      fetchPlain(state.path), logoPromise, fetchStatus(state.path),
      state.preheader == null ? fetchDescription(state.path) : '',
    ]);
    const ctx = createContext({
      org: state.org, site: state.site, path: state.path, liveOrigin: state.liveOrigin, utm: state.utm,
    });
    state.result = convert(plain, ctx, {
      preheader: state.preheader,
      description,
      logoUrl: logo?.src,
      logoAlt: logo?.alt,
      mailchimpFooter: state.footer,
    });
    if (state.preheader == null) state.preheader = state.result.preheader;
    state.status = status;
  } catch (e) {
    state.result = null;
    state.message = { type: 'error', text: `Could not load ${state.path}: ${e.message}.` };
  }
  state.busy = false;
  render();
}

/* ---------- output ---------- */

async function copyHtml() {
  const { html } = state.result;
  try {
    await navigator.clipboard.writeText(html);
    state.message = { type: 'success', text: 'Copied. In Mailchimp: Create a template, choose Code your own, paste, then save.' };
  } catch {
    // clipboard access can be blocked inside the Experience Workspace frame
    const area = root.querySelector('.ee-code');
    area.hidden = false;
    area.focus();
    area.select();
    const ok = document.execCommand && document.execCommand('copy'); // eslint-disable-line
    state.message = ok
      ? { type: 'success', text: 'Copied. In Mailchimp: Create a template, choose Code your own, paste, then save.' }
      : { type: 'info', text: 'Copying is blocked here. The HTML is selected below: press Ctrl+C or Cmd+C.' };
  }
  renderMessage();
}

function downloadHtml() {
  const name = `${state.path.split('/').filter(Boolean).pop() || 'email'}-mailchimp.html`;
  const a = h('a', { href: URL.createObjectURL(new Blob([state.result.html], { type: 'text/html' })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

/* ---------- render ---------- */

function renderMessage() {
  const box = root.querySelector('.ee-msg-slot');
  if (!box) return;
  box.replaceChildren(state.message ? h('p', { class: `ee-msg ee-msg-${state.message.type}`, role: state.message.type === 'error' ? 'alert' : 'status' }, state.message.text) : '');
}

function renderChecks() {
  const r = state.result.report;
  const items = [];
  const st = state.status;
  if (st && st.live !== 200) items.push(['warn', 'The page is not published on aem.live, so "View online" and "Read the full press release" will be broken until it is.']);
  else if (st && st.previewModified && st.liveModified && new Date(st.previewModified) > new Date(st.liveModified)) items.push(['warn', 'Preview is newer than the published page: the email shows the preview, the online links show the older published version.']);
  if (r.missingAlt) items.push(['warn', `${r.missingAlt} image${r.missingAlt > 1 ? 's have' : ' has'} no alt text.`]);
  if (r.unsafeLinks) items.push(['warn', `${r.unsafeLinks} link${r.unsafeLinks > 1 ? 's were' : ' was'} removed (not http, https or mailto).`]);
  if (r.generic.length) items.push(['info', `Shown as plain text (no email layout yet): ${[...new Set(r.generic)].join(', ')}.`]);
  if (r.dropped.length) items.push(['info', `Left out (web only): ${[...new Set(r.dropped)].join(', ')}.`]);
  items.push(['ok', `${r.links} links, ${r.images} image${r.images === 1 ? '' : 's'}; inline styles only; no scripts, forms or classes.`]);
  if (state.footer) items.push(['ok', 'Includes the unsubscribe link and *|LIST:ADDRESSLINE|* that Mailchimp requires.']);
  else items.push(['warn', 'No footer: Mailchimp needs an unsubscribe link and your address in the campaign, so add them there.']);
  return h('ul', { class: 'ee-checks' }, items.map(([t, text]) => h('li', { class: `ee-check ee-check-${t}` }, text)));
}

function render() {
  const pathInput = h('input', {
    type: 'text', value: state.path, placeholder: '/media-centre/press-releases/2026/…  or an editor URL', 'aria-label': 'Page',
  });
  const preheader = h('input', {
    type: 'text', value: state.preheader ?? '', placeholder: 'Shown after the subject line in the inbox', 'aria-label': 'Preview text',
    onchange: (e) => { state.preheader = e.target.value; build(); },
  });
  const form = h(
    'form',
    {
      class: 'ee-form',
      onsubmit: (e) => {
        e.preventDefault();
        const t = parseTarget(pathInput.value);
        if (!t) {
          state.message = { type: 'error', text: 'Enter a page path, or paste the page or editor URL.' };
          renderMessage();
          return;
        }
        Object.assign(state, { org: t.org, site: t.site, path: cleanPath(t.path), preheader: null });
        state.liveOrigin = liveOriginFor(state.org, state.site);
        build();
      },
    },
    h('label', {}, 'Page', h('span', { class: 'ee-row' }, pathInput, h('button', { type: 'submit', class: 'ee-primary' }, state.result ? 'Reload' : 'Convert'))),
  );
  const opts = h(
    'div',
    { class: 'ee-opts' },
    h('label', {}, 'Preview text', preheader),
    h('label', { class: 'ee-check-label' }, h('input', { type: 'checkbox', checked: state.utm, onchange: (e) => { state.utm = e.target.checked; build(); } }), ' Add UTM tags to AstraZeneca links'),
    h('label', { class: 'ee-check-label' }, h('input', { type: 'checkbox', checked: state.footer, onchange: (e) => { state.footer = e.target.checked; build(); } }), ' Mailchimp footer (unsubscribe, address)'),
  );

  const children = [
    h('header', { class: 'ee-head' }, h('h1', {}, 'Email for Mailchimp'), h('p', {}, `${state.org}/${state.site}`)),
    form,
    h('div', { class: 'ee-msg-slot' }),
  ];
  if (state.busy) children.push(h('p', { class: 'ee-hint' }, 'Converting…'));
  if (state.result && !state.busy) {
    const frame = h('iframe', {
      class: 'ee-preview', title: 'Email preview', sandbox: '', referrerpolicy: 'no-referrer',
    });
    frame.srcdoc = state.result.html;
    children.push(
      opts,
      h('div', { class: 'ee-actions' }, h('button', { type: 'button', class: 'ee-primary', onclick: copyHtml }, 'Copy HTML'), h('button', { type: 'button', onclick: downloadHtml }, 'Download .html')),
      h('section', { class: 'ee-report' }, h('h2', {}, 'Checks'), renderChecks()),
      h('section', {}, h('h2', {}, 'Preview'), h('p', { class: 'ee-hint' }, `Subject suggestion: ${state.result.title}`), frame),
      h('textarea', {
        class: 'ee-code', readonly: true, rows: 10, hidden: true, 'aria-label': 'Email HTML',
      }, state.result.html),
    );
  }
  root.replaceChildren(...children);
  renderMessage();
}

/* ---------- start ---------- */

(async function init() {
  const timeout = new Promise((ok) => { setTimeout(() => ok(null), 2500); });
  const sdk = await Promise.race([DA_SDK, timeout]);
  const context = sdk?.context || {};
  state.token = sdk?.token || null;
  state.org = context.org || DEFAULT.org;
  state.site = context.repo || DEFAULT.site;
  state.liveOrigin = liveOriginFor(state.org, state.site);
  // Prepare menu: the open document. Fullscreen app: #/path, ?path= or the editor's hash.
  const query = new URLSearchParams(window.location.search).get('path');
  const hash = (window.location.hash || context.hash || '').replace(/^#/, '');
  // context.path is the open document in the Prepare menu, but this app's own path when it
  // runs fullscreen (da.live/app/...), with or without a leading slash
  const own = (p) => /(^|\/)tools\/email-export(\/|$)/.test(p || '');
  const asPath = (p) => (p && !own(p) ? `/${p.replace(/^\/+/, '')}` : '');
  const start = asPath(context.path) || asPath(query) || (hash.startsWith('/') ? asPath(hash) : '');
  if (start) state.path = cleanPath(start);
  render();
  if (state.path) build();
}());
