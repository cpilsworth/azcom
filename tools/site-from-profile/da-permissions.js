/**
 * Experience Workspace (da.live) permissions for a new site, derived from the Admin API
 * roles of a configuration profile.
 *
 * Profile roles control preview and publish; editing in da.live is controlled separately
 * by the `permissions` sheet of the org config (https://da.live/config#/{org}/). These
 * helpers turn the profile's role mapping into rows for that sheet and merge them into
 * the org config JSON. No network access here.
 */

const LEVEL = { read: 1, write: 2 };

// [content, CONFIG] access in da.live for each Admin API role. Authors need read on the
// site's CONFIG for the block library; config admins edit it.
const ROLE_ACCESS = {
  admin: ['write', 'write'],
  config_admin: ['write', 'write'],
  config: ['write', 'write'],
  author: ['write', 'read'],
  publish: ['write', 'read'],
  develop: ['write', 'read'],
  basic_author: ['write', 'read'],
  basic_publish: ['write', 'read'],
  view: ['read', 'read'],
};

// da.live accepts email addresses (and *@domain wildcards), IMS orgs and IMS groups
// ({orgId}/{group}); Edge Delivery group references from the Admin API have no da.live
// equivalent.
const isEmailLike = (member) => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(member);
const IMS_GROUP = /^([a-f0-9]{24})(?:@adobeorg)?\s*\/\s*([^,]+)$/i;
const IMS_ORG = /^([a-f0-9]{24})(?:@adobeorg)?$/i;

// The member as da.live expects it, or null when da.live has no equivalent.
function daMember(member) {
  const group = member.match(IMS_GROUP);
  if (group) return `${group[1]}/${group[2].trim()}`;
  const org = member.match(IMS_ORG);
  if (org) return org[1];
  return isEmailLike(member) ? member : null;
}

const raise = (map, member, level) => {
  if ((LEVEL[level] || 0) > (LEVEL[map.get(member)] || 0)) map.set(member, level);
};

export const contentPath = (site) => `/${site}/ + **`;
export const configPath = (site) => `/${site}/CONFIG`;

/**
 * Rows for the org `permissions` sheet that give the profile's users the matching access
 * to one site. Each member gets the highest level any of their roles grants. `readers`
 * (from the profile's `editor["site-from-profile"].readers`) get read access to the
 * content only: there is no read-only Admin API role to keep them in.
 * @returns {{ rows: Array<{path, groups, actions, comments}>,
 *   skipped: Array<{member, role, reason}> }}
 */
export function permissionRows(site, roles = {}, comment = '', readers = []) {
  const content = new Map();
  const config = new Map();
  const skipped = [];
  const add = (raw, role, access) => {
    const member = String(raw).trim();
    if (!member) return;
    const id = daMember(member);
    if (!access) {
      skipped.push({ member, role, reason: `the ${role} role has no Experience Workspace equivalent` });
    } else if (!id) {
      skipped.push({ member, role, reason: 'not an email address or IMS group' });
    } else {
      raise(content, id, access[0]);
      if (access[1]) raise(config, id, access[1]);
    }
  };
  Object.entries(roles || {}).forEach(([role, members]) => {
    (members || []).forEach((member) => add(member, role, ROLE_ACCESS[role]));
  });
  (readers || []).forEach((member) => add(member, 'readers', ['read', null]));
  const rows = [];
  [[content, contentPath(site)], [config, configPath(site)]].forEach(([map, path]) => {
    ['write', 'read'].forEach((level) => {
      const members = [...map].filter(([, l]) => l === level).map(([m]) => m);
      if (members.length) {
        rows.push({
          path, groups: members.join(', '), actions: level, comments: comment,
        });
      }
    });
  });
  return { rows, skipped };
}

const normPath = (p) => String(p || '').replace(/\s+/g, '');
const groupSet = (g) => String(g || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  .sort()
  .join(',');
const sameRow = (a, b) => normPath(a.path) === normPath(b.path)
  && String(a.actions || '').trim() === String(b.actions || '').trim()
  && groupSet(a.groups) === groupSet(b.groups);
const isEmptyRow = (row) => !Object.values(row || {}).some((v) => String(v ?? '').trim());

// The permissions sheet inside an org config, which is either a multi-sheet document or,
// when the org config has a single sheet, the sheet itself.
function permissionsSheet(config) {
  if (!config) return null;
  if (config[':type'] === 'sheet') return config[':sheetname'] === 'permissions' ? config : null;
  const sheet = config.permissions;
  return sheet && Array.isArray(sheet.data) ? sheet : null;
}

/**
 * Appends rows to the org config's permissions sheet, leaving every other sheet as it was.
 * @returns {{ hasSheet: boolean, config?: object, added: Array, existing: Array }}
 */
export function mergePermissions(orgConfig, rows) {
  const config = structuredClone(orgConfig || {});
  const sheet = permissionsSheet(config);
  if (!sheet) return { hasSheet: false, added: [], existing: [] };
  const data = sheet.data.slice();
  while (data.length && isEmptyRow(data[data.length - 1])) data.pop();
  const columns = new Set(data.flatMap((row) => Object.keys(row)));
  const added = [];
  const existing = [];
  rows.forEach((row) => {
    if (data.some((r) => sameRow(r, row))) {
      existing.push(row);
      return;
    }
    // keep to the sheet's own columns (path, groups and actions are always there)
    const entry = Object.fromEntries(Object.entries(row)
      .filter(([k]) => ['path', 'groups', 'actions'].includes(k) || columns.has(k)));
    data.push(entry);
    added.push(row);
  });
  sheet.data = data;
  sheet.total = data.length;
  sheet.limit = data.length;
  if (sheet.offset == null) sheet.offset = 0;
  return {
    hasSheet: true, config, added, existing,
  };
}
