/**
 * Email for Mailchimp — an Experience Workspace app (Prepare menu, or da.live/app/...) that
 * turns a press release into email HTML for Mailchimp's "Code your own" template.
 *
 * Page source: the previewed .plain.html (same origin as this app on *.preview.da.live, or
 * aem.page when run outside Experience Workspace). The conversion is in convert.js.
 */
import DA_SDK from 'https://da.live/nx/utils/sdk.js';
import {
  createContext, convert, GMAIL_CLIP, SIZE_WARN,
} from './convert.js';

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
  mode: 'template', // template | block
  mcPreview: false, // use Mailchimp's own Preview text field
  preheader: null, // null = taken from the page
  view: 'desktop', // preview: desktop | phone | dark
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
    // the white logo for dark mode ships with the site code
    const dark = `${state.liveOrigin}/icons/logo-az-white.png`;
    const darkOk = await fetch(dark, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    return {
      src: `${state.liveOrigin}${url.pathname}?width=320&format=png&optimize=medium`,
      dark: darkOk ? dark : null,
      alt: img.alt || 'AstraZeneca',
    };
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
      org: state.org, site: state.site, path: state.path, liveOrigin: state.liveOrigin, utm: state.utm, mode: state.mode,
    });
    state.result = convert(plain, ctx, {
      previewText: state.preheader,
      description,
      mcPreviewText: state.mcPreview,
      logoUrl: logo?.src,
      darkLogoUrl: logo?.dark,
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

const PASTE_HINT = {
  template: 'Copied. In Mailchimp: Content, Email templates, Create template, Code your own, Paste in code, then save.',
  block: 'Copied. In a Mailchimp email: add a Code block (Content, then Code), paste, then save.',
};

async function copyHtml() {
  const { html } = state.result;
  const hint = PASTE_HINT[state.mode];
  try {
    await navigator.clipboard.writeText(html);
    state.message = { type: 'success', text: hint };
  } catch {
    // clipboard access can be blocked inside the Experience Workspace frame
    const area = root.querySelector('.ee-code');
    area.hidden = false;
    area.focus();
    area.select();
    const ok = document.execCommand && document.execCommand('copy'); // eslint-disable-line
    state.message = ok
      ? { type: 'success', text: hint }
      : { type: 'info', text: 'Copying is blocked here. The HTML is selected below: press Ctrl+C or Cmd+C.' };
  }
  renderMessage();
}

function downloadHtml() {
  const name = `${state.path.split('/').filter(Boolean).pop() || 'email'}-mailchimp${state.mode === 'block' ? '-block' : ''}.html`;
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

const kb = (n) => `${Math.round(n / 1024)} KB`;

function renderChecks() {
  const r = state.result.report;
  const items = [];
  const st = state.status;
  if (st && st.live !== 200) items.push(['warn', 'The page is not published on aem.live, so the links to it will be broken until it is.']);
  else if (st && st.previewModified && st.liveModified && new Date(st.previewModified) > new Date(st.liveModified)) items.push(['warn', 'Preview is newer than the published page: the email shows the preview, the links show the older published version.']);
  if (r.bytes > GMAIL_CLIP) items.push(['warn', `${kb(r.bytes)}: over Gmail's 102 KB limit, so Gmail will cut the email off and hide the footer. Shorten the content.`]);
  else if (r.bytes > SIZE_WARN) items.push(['warn', `${kb(r.bytes)}: close to Gmail's 102 KB limit once Mailchimp adds tracked links.`]);
  else items.push(['ok', `${kb(r.bytes)}, well under Gmail's 102 KB limit.`]);
  if (r.missingAlt) items.push(['warn', `${r.missingAlt} image${r.missingAlt > 1 ? 's have' : ' has'} no alt text, so ${r.missingAlt > 1 ? 'they show' : 'it shows'} nothing when images are blocked.`]);
  r.externalImages.forEach((i) => items.push(['warn', `Image from another site: ${i.issue} (${i.url}).`]));
  if (r.embeds) items.push(['info', `${r.embeds} video${r.embeds > 1 ? 's' : ''} replaced with a link to the page: email cannot play video.`]);
  const removed = Object.entries(r.removed).map(([tag, n]) => `${n} ${tag}`);
  if (removed.length) items.push(['info', `Removed (not supported in email): ${removed.join(', ')}.`]);
  if (r.unsafeLinks) items.push(['warn', `${r.unsafeLinks} link${r.unsafeLinks > 1 ? 's were' : ' was'} removed (not http, https or mailto).`]);
  if (r.generic.length) items.push(['info', `Shown as plain text (no email layout yet): ${[...new Set(r.generic)].join(', ')}.`]);
  if (r.dropped.length) items.push(['info', `Left out (web only): ${[...new Set(r.dropped)].join(', ')}.`]);
  items.push(['ok', `${r.links} links, ${r.images} image${r.images === 1 ? '' : 's'}; no scripts, forms or embeds.`]);
  if (state.mode === 'template') {
    items.push(['ok', 'Stacks to one column on phones; dark mode colours; Outlook-safe layout and button.']);
    if (state.footer) items.push(['ok', 'Includes the unsubscribe link and *|LIST:ADDRESSLINE|* that Mailchimp requires.']);
    else items.push(['warn', 'No footer: Mailchimp needs an unsubscribe link and your address in the campaign, so add them there.']);
    if (state.mcPreview) items.push(['info', 'Preview text comes from the Preview text field in Mailchimp\'s campaign settings.']);
  } else {
    items.push(['info', 'Code block: inline styles only, so phones scale the layout down rather than stacking it, and there is no dark-mode styling. The drag-and-drop template provides the header, footer and preview text.']);
  }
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
  const radio = (value, label) => h('label', { class: 'ee-check-label' }, h('input', {
    type: 'radio', name: 'mode', value, checked: state.mode === value, onchange: () => { state.mode = value; build(); },
  }), ` ${label}`);
  const template = state.mode === 'template';
  const opts = h(
    'div',
    { class: 'ee-opts' },
    h('fieldset', { class: 'ee-mode' }, h('legend', {}, 'Paste into'), radio('template', 'A new "Code your own" template (full email)'), radio('block', 'A Code block in a drag-and-drop email (content only)')),
    template && !state.mcPreview ? h('label', {}, 'Preview text', preheader) : null,
    template ? h('label', { class: 'ee-check-label' }, h('input', { type: 'checkbox', checked: state.mcPreview, onchange: (e) => { state.mcPreview = e.target.checked; build(); } }), " Use Mailchimp's Preview text field instead") : null,
    h('label', { class: 'ee-check-label' }, h('input', { type: 'checkbox', checked: state.utm, onchange: (e) => { state.utm = e.target.checked; build(); } }), ' Add UTM tags to AstraZeneca links'),
    template ? h('label', { class: 'ee-check-label' }, h('input', { type: 'checkbox', checked: state.footer, onchange: (e) => { state.footer = e.target.checked; build(); } }), ' Mailchimp footer (unsubscribe, address)') : null,
  );

  const children = [
    h('header', { class: 'ee-head' }, h('h1', {}, 'Email for Mailchimp'), h('p', {}, `${state.org}/${state.site}`)),
    form,
    h('div', { class: 'ee-msg-slot' }),
  ];
  if (state.busy) children.push(h('p', { class: 'ee-hint' }, 'Converting…'));
  if (state.result && !state.busy) {
    // the preview frame applies the email's own media queries: a 380px frame shows the
    // phone layout, and a color-scheme of dark switches prefers-color-scheme inside it
    const phone = state.view === 'phone';
    const frame = h('iframe', {
      class: `ee-preview${phone ? ' ee-preview-phone' : ''}`,
      title: `Email preview (${state.view})`,
      sandbox: '',
      referrerpolicy: 'no-referrer',
      // the frame's color-scheme sets prefers-color-scheme inside it, whatever the author's OS
      style: `color-scheme: ${state.view === 'dark' ? 'dark' : 'light'};`,
    });
    frame.srcdoc = state.result.html;
    const tab = (v, label) => h('button', {
      type: 'button', class: state.view === v ? 'is-active' : null, 'aria-pressed': String(state.view === v), onclick: () => { state.view = v; render(); },
    }, label);
    const tabs = h('div', { class: 'ee-tabs' }, tab('desktop', 'Desktop'), tab('phone', 'Phone'), state.mode === 'template' ? tab('dark', 'Dark mode') : null);
    if (state.mode !== 'template' && state.view === 'dark') state.view = 'desktop';
    children.push(
      opts,
      h('div', { class: 'ee-actions' }, h('button', { type: 'button', class: 'ee-primary', onclick: copyHtml }, 'Copy HTML'), h('button', { type: 'button', onclick: downloadHtml }, 'Download .html')),
      h('section', { class: 'ee-report' }, h('h2', {}, 'Checks'), renderChecks()),
      h('section', {}, h('h2', {}, 'Preview'), h('p', { class: 'ee-hint' }, `Subject suggestion: ${state.result.title}. The preview is a browser rendering: test real clients with Mailchimp's Inbox Preview.`), tabs, frame),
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
