/**
 * New site from profile — an Experience Workspace app (da.live/app/...) that lists the
 * configuration profiles of the org and creates a Helix 6 site that extends the chosen
 * profile.
 *
 * The site gets `extends.profile` and keeps its content in Source Bus (api.aem.live), still
 * edited in Experience Workspace; code, access and everything else come from the profile.
 * Editing Source Bus content is guarded by the Admin API roles themselves
 * (preview:read/write/delete), so the profile's users can edit the site as soon as it
 * exists and later changes to the profile apply to it. Calls the Admin API with the
 * signed-in author's token, so the author needs a role in the org that can read and write
 * config.
 */
// eslint-disable-next-line import/no-unresolved
import DA_SDK from 'https://da.live/nx/utils/sdk.js';

const ADMIN = 'https://admin.hlx.page';
const AEM_API = 'https://api.aem.live';
const DEFAULT = { org: 'cpilsworth', site: 'azcom' };
const APP_PATH = 'tools/site-from-profile/site-from-profile';

const root = document.querySelector('main.sfp');
const state = {
  org: DEFAULT.org,
  site: DEFAULT.site, // the site this app runs from
  token: null,
  profiles: null, // [{ name, config, error }]
  loading: false,
  selected: '',
  name: '',
  busy: false,
  message: null, // { type, text }
  created: null, // { site, profile }
};

// handlers the view calls; set at the end, once they are defined
const actions = { loadProfiles: () => {}, create: (e) => e.preventDefault() };

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  });
  children.flat().forEach((c) => {
    if (c == null || c === false) return;
    el.append(c.nodeType ? c : document.createTextNode(c));
  });
  return el;
}

/* ---------- admin api ---------- */

class AdminError extends Error {
  constructor(status, detail) {
    super(detail || `HTTP ${status}`);
    this.status = status;
    this.detail = detail;
  }
}

async function admin(path, { method = 'GET', body, base = ADMIN } = {}) {
  const headers = { Authorization: `Bearer ${state.token}` };
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`${base}${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
  });
  if (!res.ok) throw new AdminError(res.status, res.headers.get('x-error'));
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function explain(err, what) {
  if (!(err instanceof AdminError)) return `Could not ${what}: ${err.message}`;
  const detail = err.detail ? ` (${err.detail})` : '';
  if (err.status === 401) return `Could not ${what}: you are not signed in to the Admin API. Reload Experience Workspace and try again.`;
  if (err.status === 403) return `Could not ${what}: your account has no role in ${state.org} that allows it. An org admin can grant you the admin or config role.`;
  if (err.status === 429) return `Could not ${what}: the Admin API is rate limiting requests. Wait a few seconds and try again.`;
  return `Could not ${what}: HTTP ${err.status}${detail}.`;
}

// read-only members kept in the profile's metadata; no Admin API role is read-only, so
// they get no access to Helix 6 sites
const profileReaders = (profile) => profile?.config?.editor?.['site-from-profile']?.readers || [];

/* ---------- names ---------- */

const previewHost = (site) => `main--${site}--${state.org}.aem.page`;

// Helix 6 sites are created and read through the Admin API at api.aem.live.
const siteConfigPath = (site) => `/${state.org}/sites/${site}/config.json`;

// A site name is part of the hostname main--{site}--{org}.aem.page: lowercase letters,
// digits and single hyphens, and the whole label at most 63 characters.
function nameProblem(name) {
  if (!name) return 'Enter a name for the site.';
  if (/[A-Z]/.test(name)) return 'Use lowercase letters only.';
  if (name.includes('--')) return 'A site name cannot contain two hyphens in a row.';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return 'Use lowercase letters, digits and single hyphens, starting and ending with a letter or digit.';
  if (`main--${name}--${state.org}`.length > 63) return `The name is too long: main--${name}--${state.org} must stay within 63 characters.`;
  return null;
}

/* ---------- view ---------- */

function describeCode(code) {
  if (!code) return 'No code repository (sites must set their own)';
  const url = code.source?.url || `https://github.com/${code.owner}/${code.repo}`;
  return h('a', { href: url, target: '_blank', rel: 'noopener' }, `${code.owner}/${code.repo}`);
}

// Everyone with access to sites made from the profile, one entry per user or group,
// with all of their roles; readers are the read-only da.live users from the app's metadata.
function profileUsers(p) {
  const users = new Map();
  const add = (member, role) => {
    if (!users.has(member)) users.set(member, []);
    if (!users.get(member).includes(role)) users.get(member).push(role);
  };
  Object.entries(p.config?.access?.admin?.role || {}).forEach(([role, members]) => {
    [].concat(members || []).forEach((m) => add(m, role));
  });
  profileReaders(p).forEach((m) => add(m, 'read-only, not applied: Helix 6 has no read-only role'));
  return [...users].map(([member, roles]) => ({ member, roles }));
}

function describeUsers(p) {
  const users = profileUsers(p);
  if (!users.length) return 'No roles (anyone can preview and publish)';
  return h(
    'ul',
    { class: 'sfp-users' },
    users.map(({ member, roles }) => h('li', {}, member, h('span', { class: 'sfp-muted' }, ` — ${roles.join(', ')}`))),
  );
}

function renderProfile(p, onSelect) {
  const id = `sfp-profile-${p.name}`;
  const cfg = p.config || {};
  return h(
    'li',
    { class: `sfp-profile${p.error ? ' is-broken' : ''}${state.selected === p.name ? ' is-selected' : ''}` },
    h('input', {
      type: 'radio',
      name: 'profile',
      id,
      value: p.name,
      checked: state.selected === p.name,
      disabled: !!p.error || state.busy,
      onchange: () => onSelect(p.name),
    }),
    h(
      'label',
      { for: id },
      h('span', { class: 'sfp-profile-name' }, p.name, cfg.title && cfg.title !== p.name ? h('span', { class: 'sfp-muted' }, ` — ${cfg.title}`) : null),
      cfg.description ? h('span', { class: 'sfp-profile-desc' }, cfg.description) : null,
      p.error ? h('span', { class: 'sfp-profile-desc' }, p.error) : h(
        'dl',
        {},
        h('dt', {}, 'Code'),
        h('dd', {}, describeCode(cfg.code)),
        h('dt', {}, 'Users'),
        h('dd', {}, describeUsers(p)),
      ),
    ),
  );
}

function nameHint(name, problem) {
  if (problem) return [problem];
  if (!name) return ['Lowercase letters, digits and hyphens. The name becomes part of the preview URL.'];
  return ['Preview: ', h('code', {}, `https://${previewHost(name)}/`), ' · Edit: ', h('code', {}, `da.live/#/${state.org}/${name}`)];
}

function renderCreated() {
  const { site, profile } = state.created;
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  return h(
    'section',
    { class: 'sfp-created' },
    h('h2', {}, 'Next steps'),
    h(
      'ol',
      {},
      h('li', {}, 'Create the home page, nav and footer in the site\'s folder: ', link(`https://da.live/#/${state.org}/${site}`, `da.live/#/${state.org}/${site}`)),
      h('li', {}, 'Preview them, then open the site: ', link(`https://${previewHost(site)}/`, previewHost(site)), h('span', { class: 'sfp-muted' }, ' (shows the 404 page until something is previewed)')),
    ),
    h('p', { class: 'sfp-hint' }, `Who can edit, preview and publish comes from the roles in ${profile}; change them there and they apply to this site too.`),
  );
}

function render() {
  const name = state.name.trim();
  const problem = name ? nameProblem(name) : null;
  const usable = (state.profiles || []).filter((p) => !p.error);
  const select = (profile) => {
    state.selected = profile;
    state.created = null;
    render();
  };

  const children = [
    h('header', { class: 'sfp-head' }, h('h1', {}, 'New site from profile'), h('p', {}, `Organization ${state.org}`)),
  ];

  if (!state.token) {
    children.push(h('p', { class: 'sfp-msg sfp-msg-error' }, 'Open this app from Experience Workspace so it can act as you: ', h('a', { href: `https://da.live/app/${state.org}/${state.site}/${APP_PATH}`, target: '_top' }, `da.live/app/${state.org}/${state.site}/${APP_PATH}`)));
    root.replaceChildren(...children);
    return;
  }

  const list = h(
    'fieldset',
    { class: 'sfp-profiles' },
    h('legend', {}, '1. Choose a profile'),
    state.loading ? h('p', { class: 'sfp-hint' }, 'Loading profiles…') : null,
    state.profiles && !state.profiles.length ? h('p', { class: 'sfp-hint' }, `${state.org} has no profiles yet.`) : null,
    state.profiles?.length ? h('ul', {}, state.profiles.map((p) => renderProfile(p, select))) : null,
    h('button', {
      type: 'button',
      class: 'sfp-link',
      onclick: () => actions.loadProfiles(),
      disabled: state.loading || state.busy,
    }, 'Reload profiles'),
  );

  const input = h('input', {
    type: 'text',
    id: 'sfp-name',
    value: state.name,
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: 'e.g. azcom-uk',
    'aria-invalid': problem ? 'true' : null,
    'aria-describedby': 'sfp-name-hint',
    disabled: state.busy,
    oninput: (ev) => {
      state.name = ev.target.value;
      if (state.created || state.message) {
        state.created = null;
        state.message = null;
        document.querySelectorAll('.sfp-msg, .sfp-created').forEach((el) => el.remove());
      }
      const hint = document.getElementById('sfp-name-hint');
      const p = state.name.trim() ? nameProblem(state.name.trim()) : null;
      ev.target.setAttribute('aria-invalid', p ? 'true' : 'false');
      hint.replaceChildren(...nameHint(state.name.trim(), p));
      hint.className = `sfp-hint${p ? ' sfp-hint-error' : ''}`;
      document.getElementById('sfp-create').disabled = !!p || !state.name.trim() || !state.selected;
    },
  });

  const form = h(
    'form',
    { class: 'sfp-form', onsubmit: (e) => actions.create(e) },
    list,
    h(
      'div',
      { class: 'sfp-field' },
      h('label', { for: 'sfp-name' }, '2. Name the new site'),
      input,
      h('p', { id: 'sfp-name-hint', class: `sfp-hint${problem ? ' sfp-hint-error' : ''}` }, ...nameHint(name, problem)),
    ),
    h('p', { class: 'sfp-hint' }, 'The site is a Helix 6 site: its content lives in Source Bus and is edited in da.live, and the profile\'s users can edit, preview and publish it as soon as it exists.'),
    h(
      'div',
      { class: 'sfp-actions' },
      h('button', {
        type: 'submit',
        id: 'sfp-create',
        class: 'sfp-primary',
        disabled: state.busy || !usable.length || !state.selected || !name || !!problem,
      }, state.busy ? 'Creating…' : 'Create site'),
    ),
  );

  children.push(form);
  if (state.message) children.push(h('p', { class: `sfp-msg sfp-msg-${state.message.type}`, role: state.message.type === 'error' ? 'alert' : 'status' }, state.message.text));
  if (state.created) children.push(renderCreated());
  root.replaceChildren(...children);
}

/* ---------- profiles ---------- */

async function loadProfiles() {
  state.loading = true;
  state.message = null;
  render();
  try {
    const list = await admin(`/config/${state.org}/profiles.json`);
    const names = (list?.profiles || []).map((p) => p.name).sort();
    state.profiles = await Promise.all(names.map(async (name) => {
      try {
        return { name, config: await admin(`/config/${state.org}/profiles/${name}.json`) };
      } catch (err) {
        return { name, error: explain(err, `read profile ${name}`) };
      }
    }));
    const usable = state.profiles.filter((p) => !p.error);
    if (!usable.some((p) => p.name === state.selected)) state.selected = usable[0]?.name || '';
  } catch (err) {
    state.profiles = null;
    state.message = { type: 'error', text: explain(err, `list the profiles of ${state.org}`) };
  }
  state.loading = false;
  render();
}

/* ---------- create ---------- */

async function siteExists(name) {
  try {
    await admin(siteConfigPath(name), { base: AEM_API });
    return true;
  } catch (err) {
    if (err instanceof AdminError && err.status === 404) return false;
    throw err;
  }
}

async function create(e) {
  e.preventDefault();
  const name = state.name.trim();
  const problem = nameProblem(name);
  const profile = state.profiles?.find((p) => p.name === state.selected);
  if (problem || !profile) {
    state.message = { type: 'error', text: problem || 'Choose a profile.' };
    render();
    return;
  }
  state.busy = true;
  state.created = null;
  state.message = { type: 'info', text: `Creating ${name}…` };
  render();
  try {
    if (await siteExists(name)) {
      state.message = { type: 'error', text: `A site named ${name} already exists in ${state.org}. Choose another name.` };
      return;
    }
    const body = {
      extends: { profile: profile.name },
      content: { source: { type: 'sourcebus' } },
    };
    await admin(siteConfigPath(name), { method: 'PUT', body, base: AEM_API });
    state.created = { site: name, profile: profile.name };
    state.name = '';
    state.message = { type: 'success', text: `Created ${state.org}/${name} from profile ${profile.name}.` };
  } catch (err) {
    state.message = { type: 'error', text: explain(err, `create ${name}`) };
  } finally {
    state.busy = false;
    render();
  }
}

/* ---------- start ---------- */

actions.loadProfiles = loadProfiles;
actions.create = create;

(async function init() {
  const timeout = new Promise((ok) => { setTimeout(() => ok(null), 2500); });
  const sdk = await Promise.race([DA_SDK, timeout]);
  const context = sdk?.context || {};
  state.token = sdk?.token || null;
  state.org = context.org || DEFAULT.org;
  state.site = context.repo || DEFAULT.site;
  render();
  if (state.token) loadProfiles();
}());
