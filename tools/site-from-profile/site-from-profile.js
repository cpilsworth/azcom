/**
 * New site from profile — an Experience Workspace app (da.live/app/...) that lists the
 * configuration profiles of the org and creates a site that extends the chosen profile.
 *
 * The site gets `extends.profile` and its own content folder in Experience Workspace
 * (https://content.da.live/{org}/{site}/); code, access and everything else come from the
 * profile. Calls the Admin API (admin.hlx.page) with the signed-in author's token, so the
 * author needs a role in the org that can read and write config.
 *
 * Profile roles only cover preview and publish. Editing in Experience Workspace is
 * controlled by the `permissions` sheet of the org config (admin.da.live), so the app also
 * adds rows there giving the profile's users matching access to the new site.
 *
 * Sites can instead keep their content in Source Bus (Helix 6, api.aem.live). Those are
 * created through the newer Admin API at api.aem.live, and editing their content is
 * guarded by the Admin API roles themselves (preview:read/write/delete), so the profile's
 * users can edit them without any da.live permission rows.
 */
// eslint-disable-next-line import/no-unresolved
import DA_SDK from 'https://da.live/nx/utils/sdk.js';
import { permissionRows, mergePermissions } from './da-permissions.js';

const ADMIN = 'https://admin.hlx.page';
const AEM_API = 'https://api.aem.live';
const DA_ADMIN = 'https://admin.da.live';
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
  store: 'da', // where the site's content lives: da (Experience Workspace folder) | sourcebus
  daPermissions: true, // also add Experience Workspace permissions for the profile's users
  created: null, // { site, profile, permissions: { status, rows, skipped, error } }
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

/* ---------- experience workspace config ---------- */

const orgConfigUrl = () => `${DA_ADMIN}/config/${state.org}/`;

// The org config holds every sheet (data, permissions, …); null when the org has none yet.
async function readOrgConfig() {
  const res = await fetch(orgConfigUrl(), { headers: { Authorization: `Bearer ${state.token}` }, cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new AdminError(res.status, res.headers.get('x-error'));
  return res.json();
}

// Same request the da.live config editor makes: the whole config as one form field.
async function writeOrgConfig(config) {
  const body = new FormData();
  body.append('config', JSON.stringify(config));
  const res = await fetch(orgConfigUrl(), { method: 'PUT', headers: { Authorization: `Bearer ${state.token}` }, body });
  if (!res.ok) throw new AdminError(res.status, res.headers.get('x-error'));
}

function explainDa(err) {
  if (!(err instanceof AdminError)) return err.message;
  if (err.status === 401 || err.status === 403) return `your account cannot edit the Experience Workspace config of ${state.org} (it needs write access to CONFIG)`;
  return `HTTP ${err.status}${err.detail ? ` (${err.detail})` : ''}`;
}

const permissionComment = (profile) => `Added by New site from profile (${profile})`;

// da.live permission rows for the profile's Admin API roles
// read-only da.live members kept in the profile (no Admin API role is read-only)
const profileReaders = (profile) => profile?.config?.editor?.['site-from-profile']?.readers || [];

const rowsFor = (site, profile) => permissionRows(
  site,
  profile.config?.access?.admin?.role,
  permissionComment(profile.name),
  profileReaders(profile),
);

/* ---------- names ---------- */

const previewHost = (site) => `main--${site}--${state.org}.aem.page`;
const contentUrl = (site) => `https://content.da.live/${state.org}/${site}/`;
const isSourceBus = () => state.store === 'sourcebus';

// Site config endpoint: Source Bus sites use the Helix 6 Admin API at api.aem.live.
const siteConfig = (site) => (isSourceBus()
  ? { base: AEM_API, path: `/${state.org}/sites/${site}/config.json` }
  : { base: ADMIN, path: `/config/${state.org}/sites/${site}.json` });

const contentSource = (site) => (isSourceBus()
  ? { type: 'sourcebus' }
  : { type: 'markup', url: contentUrl(site) });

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

function describeAccess(access) {
  const roles = access?.admin?.role;
  if (!roles || !Object.keys(roles).length) return 'No roles (anyone can preview and publish)';
  return Object.entries(roles).map(([role, users]) => `${role}: ${users.join(', ')}`).join(' · ');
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
        h('dt', {}, 'Access'),
        h('dd', {}, describeAccess(cfg.access)),
        profileReaders(p).length ? h('dt', {}, 'Readers') : null,
        profileReaders(p).length ? h('dd', {}, `${profileReaders(p).join(', ')} (read-only in da.live)`) : null,
      ),
    ),
  );
}

function nameHint(name, problem) {
  if (problem) return [problem];
  if (!name) return ['Lowercase letters, digits and hyphens. The name becomes part of the preview URL.'];
  const where = isSourceBus() ? `Source Bus, edited at da.live/#/${state.org}/${name}` : `da.live/#/${state.org}/${name}`;
  return ['Preview: ', h('code', {}, `https://${previewHost(name)}/`), ' · Content: ', h('code', {}, where)];
}

function renderRows(rows) {
  return h(
    'table',
    { class: 'sfp-rows' },
    h('thead', {}, h('tr', {}, h('th', {}, 'path'), h('th', {}, 'groups'), h('th', {}, 'actions'))),
    h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, h('code', {}, r.path)), h('td', {}, r.groups), h('td', {}, r.actions)))),
  );
}

function renderSkipped(skipped) {
  if (!skipped.length) return null;
  return h('p', { class: 'sfp-hint' }, 'Not copied: ', skipped.map((s) => `${s.member} (${s.role}: ${s.reason})`).join('; '), '.');
}

// What step 3 will add, for the chosen profile and the name typed so far.
function permissionPreview() {
  const profile = state.profiles?.find((p) => p.name === state.selected);
  const name = state.name.trim();
  if (isSourceBus()) return [h('p', { class: 'sfp-hint' }, 'Nothing to add: on Source Bus, editing is controlled by the Admin API roles, so the profile\'s authors, publishers and admins can edit the site in da.live as soon as it exists, and changes to the profile apply to it.')];
  if (!state.daPermissions) return [h('p', { class: 'sfp-hint' }, 'Nothing will be added: only the profile\'s users can preview and publish, and nobody new can edit the site in da.live until someone adds permissions.')];
  if (!profile) return [];
  const site = name && !nameProblem(name) ? name : '{site}';
  const { rows, skipped } = rowsFor(site, profile);
  if (!rows.length) return [h('p', { class: 'sfp-hint' }, `${profile.name} has no users to add.`), renderSkipped(skipped)];
  return [
    h('p', { class: 'sfp-hint' }, `Rows added to the permissions sheet of the ${state.org} org config, so the profile's users can also open and edit the site in da.live:`),
    renderRows(rows),
    renderSkipped(skipped),
  ];
}

function renderPermissionResult(perm) {
  const link = h('a', { href: `https://da.live/config#/${state.org}/`, target: '_blank', rel: 'noopener' }, `da.live/config#/${state.org}/`);
  switch (perm?.status) {
    case 'sourcebus':
      return h('p', {}, 'Editing access comes from the profile\'s roles (Source Bus), so no da.live permissions were needed.');
    case 'added':
      return h('div', {}, h('p', {}, `Experience Workspace permissions added to ${state.org}'s permissions sheet:`), renderRows(perm.rows), renderSkipped(perm.skipped));
    case 'present':
      return h('p', {}, 'Experience Workspace permissions for this site were already in the permissions sheet.');
    case 'no-users':
      return h('p', {}, 'The profile has no users, so no Experience Workspace permissions were added.');
    case 'no-sheet':
      return h('p', {}, `${state.org}'s org config has no permissions sheet, so Experience Workspace access isn't restricted and nothing was added.`);
    case 'off':
      return h('p', {}, 'No Experience Workspace permissions were added (you turned this off).');
    case 'failed':
      return h(
        'div',
        { class: 'sfp-msg sfp-msg-warning' },
        h('p', {}, `The site was created, but the Experience Workspace permissions could not be added: ${perm.error}. Ask an org admin to add these rows to the permissions sheet at `, link, ':'),
        renderRows(perm.rows),
      );
    default:
      return null;
  }
}

function renderCreated() {
  const { site, permissions } = state.created;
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
    renderPermissionResult(permissions),
  );
}

function storeOption(value, label, hint, onSelect) {
  const id = `sfp-store-${value}`;
  return h(
    'div',
    { class: 'sfp-store' },
    h('input', {
      type: 'radio',
      name: 'store',
      id,
      value,
      checked: state.store === value,
      disabled: state.busy,
      onchange: () => onSelect(value),
    }),
    h('label', { for: id }, h('span', { class: 'sfp-store-name' }, label), h('span', { class: 'sfp-hint' }, hint)),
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
  const selectStore = (store) => {
    state.store = store;
    state.created = null;
    state.message = null;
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
      document.getElementById('sfp-perm-preview')?.replaceChildren(...permissionPreview().filter(Boolean));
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
    h(
      'fieldset',
      { class: 'sfp-perms' },
      h('legend', {}, '3. Content store'),
      storeOption('da', 'Experience Workspace folder', `Content in da.live at content.da.live/${state.org}/{site}. Editing needs rows in the org's permissions sheet (step 4).`, selectStore),
      storeOption('sourcebus', 'Source Bus (Helix 6)', 'Content in api.aem.live, still edited in da.live. Editing is controlled by the profile\'s roles.', selectStore),
    ),
    h(
      'fieldset',
      { class: 'sfp-perms' },
      h('legend', {}, '4. Experience Workspace access'),
      isSourceBus() ? null : h(
        'label',
        { class: 'sfp-check' },
        h('input', {
          type: 'checkbox',
          checked: state.daPermissions,
          disabled: state.busy,
          onchange: (ev) => { state.daPermissions = ev.target.checked; render(); },
        }),
        ' Give the profile\'s users access to the site in da.live',
      ),
      h('div', { id: 'sfp-perm-preview' }, ...permissionPreview().filter(Boolean)),
    ),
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
    const { base, path } = siteConfig(name);
    await admin(path, { base });
    return true;
  } catch (err) {
    if (err instanceof AdminError && err.status === 404) return false;
    throw err;
  }
}

// Adds the profile's users to the org permissions sheet for the new site. Never throws:
// the site exists by now, so a failure here is reported next to it instead.
async function addPermissions(site, profile) {
  if (isSourceBus()) return { status: 'sourcebus' };
  if (!state.daPermissions) return { status: 'off' };
  const { rows, skipped } = rowsFor(site, profile);
  if (!rows.length) return { status: 'no-users', skipped };
  try {
    const current = await readOrgConfig();
    const merged = mergePermissions(current, rows);
    if (!merged.hasSheet) return { status: 'no-sheet', rows, skipped };
    if (!merged.added.length) return { status: 'present', rows, skipped };
    await writeOrgConfig(merged.config);
    return {
      status: 'added', rows: merged.added, skipped,
    };
  } catch (err) {
    return {
      status: 'failed', rows, skipped, error: explainDa(err),
    };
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
      content: { source: contentSource(name) },
    };
    const { base, path } = siteConfig(name);
    await admin(path, { method: 'PUT', body, base });
    state.message = { type: 'info', text: `Created ${name}. Adding Experience Workspace permissions…` };
    render();
    const permissions = await addPermissions(name, profile);
    state.created = { site: name, profile: profile.name, permissions };
    state.name = '';
    state.message = permissions.status === 'failed'
      ? { type: 'warning', text: `Created ${state.org}/${name} from profile ${profile.name}, but without Experience Workspace permissions.` }
      : { type: 'success', text: `Created ${state.org}/${name} from profile ${profile.name}.` };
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
