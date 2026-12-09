import { readBlockConfig } from '../../scripts/aem.js';

const DEFAULTS = {
  heading: 'Latest',
  source: '/media-centre/press-releases/query-index.json',
  limit: 10,
  step: 10,
};

const CHUNK_SIZE = 500;
const MAX_CHUNKS = 40;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

/* ---------- config ---------- */

function asText(value) {
  if (Array.isArray(value)) return value.join(', ');
  return (value ?? '').toString().trim();
}

function asPositiveInt(value, fallback) {
  const n = parseInt(asText(value), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function resolveSource(value) {
  const raw = asText(Array.isArray(value) ? value[0] : value) || DEFAULTS.source;
  try {
    const url = new URL(raw, window.location.href);
    // authored links are made absolute by readBlockConfig; keep same-origin paths relative
    if (url.origin === window.location.origin) return url.pathname + url.search;
    return url.href;
  } catch (e) {
    return DEFAULTS.source;
  }
}

function splitList(value) {
  const text = Array.isArray(value) ? value.join(',') : asText(value);
  return text.split(',').map((t) => t.trim()).filter(Boolean);
}

function getConfig(block) {
  let cfg = {};
  try {
    cfg = readBlockConfig(block) || {};
  } catch (e) {
    cfg = {};
  }
  return {
    heading: 'heading' in cfg ? asText(cfg.heading) : DEFAULTS.heading,
    source: resolveSource(cfg.source),
    limit: asPositiveInt(cfg.limit, DEFAULTS.limit),
    step: asPositiveInt(cfg['load-more'], DEFAULTS.step),
    filters: splitList(cfg.filters),
  };
}

/* ---------- data ---------- */

function withPaging(source, limit, offset) {
  const url = new URL(source, window.location.href);
  url.searchParams.set('limit', limit);
  url.searchParams.set('offset', offset);
  return url.origin === window.location.origin ? url.pathname + url.search : url.href;
}

async function fetchChunk(source, offset) {
  const resp = await fetch(withPaging(source, CHUNK_SIZE, offset));
  if (!resp.ok) return null;
  try {
    return await resp.json();
  } catch (e) {
    return null;
  }
}

async function fetchIndex(source) {
  const rows = [];
  let offset = 0;
  for (let i = 0; i < MAX_CHUNKS; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const json = await fetchChunk(source, offset);
    if (!json) break;
    const data = Array.isArray(json) ? json : json.data;
    if (!Array.isArray(data) || !data.length) break;
    rows.push(...data);
    const total = Number(json.total);
    offset += data.length;
    if (Array.isArray(json) || !Number.isFinite(total) || offset >= total) break;
  }
  return rows;
}

function parseDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = value.toString().trim();
  if (/^\d+(\.\d+)?$/.test(text)) {
    const n = parseFloat(text);
    if (n <= 0) return null;
    let ms;
    if (n < 1e6) ms = Math.round((n - 25569) * 86400000); // Excel serial date
    else if (n < 1e11) ms = n * 1000; // unix seconds
    else ms = n; // unix milliseconds
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = text.match(/^(\d{1,2})\s+([A-Za-z]+)\.?,?\s+(\d{4})$/);
  if (m) {
    const abbr = m[2].toLowerCase().slice(0, 3);
    const month = MONTHS.findIndex((name) => name.toLowerCase().startsWith(abbr));
    if (month >= 0) return new Date(Date.UTC(Number(m[3]), month, Number(m[1])));
  }
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) return null;
  const d = new Date(parsed);
  // normalise human dates to UTC midnight so the displayed day is stable
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

function formatDate(date) {
  if (!date) return '';
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${day} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function parseTags(value) {
  if (Array.isArray(value)) return value.map((t) => `${t}`.trim()).filter(Boolean);
  const text = (value ?? '').toString().trim();
  if (!text) return [];
  if (text.startsWith('[')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) return arr.map((t) => `${t}`.trim()).filter(Boolean);
    } catch (e) {
      // fall through to comma parsing
    }
  }
  return text.replace(/^\[|\]$/g, '').split(',')
    .map((t) => t.trim().replace(/^["']|["']$/g, '').trim())
    .filter(Boolean);
}

function normalisePath(path) {
  return (path || '').replace(/\.html$/, '').replace(/\/index$/, '').replace(/\/+$/, '') || '/';
}

function toItems(rows, source) {
  const current = normalisePath(window.location.pathname);
  const sourceDir = normalisePath(source.split('?')[0].replace(/\/[^/]*$/, ''));
  return rows
    .filter((row) => row && typeof row === 'object')
    .map((row) => {
      const date = parseDate(row.date);
      return {
        path: (row.path || '').toString().trim(),
        title: (row.title || '').toString().trim(),
        date,
        time: date ? date.getTime() : 0,
        year: date ? `${date.getUTCFullYear()}` : '',
        tags: parseTags(row.tags),
      };
    })
    .filter((item) => item.title && item.path)
    .filter((item) => {
      const p = normalisePath(item.path);
      return p !== current && p !== sourceDir;
    })
    .sort((a, b) => b.time - a.time);
}

/* ---------- DOM helpers ---------- */

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v === true ? '' : v);
  });
  children.flat().forEach((c) => {
    if (c === null || c === undefined) return;
    node.append(c instanceof Node ? c : document.createTextNode(c));
  });
  return node;
}

function pill(label, group, selected) {
  return el('button', {
    type: 'button',
    class: 'press-release-list-pill',
    'data-group': group,
    'data-value': label,
    'aria-pressed': selected ? 'true' : 'false',
  }, label);
}

function syncPills(container, state) {
  container.querySelectorAll('.press-release-list-pill').forEach((btn) => {
    const set = state[btn.dataset.group];
    btn.setAttribute('aria-pressed', set && set.has(btn.dataset.value) ? 'true' : 'false');
  });
}

const key = (value) => value.toLowerCase();

/* ---------- decorate ---------- */

export default async function decorate(block) {
  const config = getConfig(block);
  const uid = `press-release-list-${Math.random().toString(36).slice(2, 8)}`;

  const applied = { tags: new Set(), years: new Set() };
  const staged = { tags: new Set(), years: new Set() };
  let items = [];
  let visible = config.limit;

  // structure
  const filterBar = el('div', { class: 'press-release-list-filters' });
  const recommended = el('div', { class: 'press-release-list-recommended' });
  const toggle = el('button', {
    type: 'button',
    class: 'press-release-list-toggle',
    'aria-expanded': 'false',
    'aria-controls': `${uid}-panel`,
  }, el('span', { class: 'press-release-list-toggle-label' }, 'More filters'), el('span', { class: 'press-release-list-toggle-icon', 'aria-hidden': 'true' }));
  const panel = el('div', { class: 'press-release-list-panel', id: `${uid}-panel`, hidden: true });
  const selectedRow = el('div', { class: 'press-release-list-selected', hidden: true });
  const main = el('div', { class: 'press-release-list-main' });
  const heading = config.heading ? el('h2', { class: 'press-release-list-heading' }, config.heading) : null;
  const count = el('p', { class: 'press-release-list-count', 'aria-live': 'polite' });
  const list = el('ul', { class: 'press-release-list-items' });
  const empty = el('p', { class: 'press-release-list-empty', hidden: true }, 'No press releases found');
  const more = el('button', { type: 'button', class: 'press-release-list-more', hidden: true }, el('span', {}, 'Load more'), el('span', { class: 'press-release-list-more-icon', 'aria-hidden': 'true' }, '+'));

  if (config.filters.length) {
    recommended.append(
      el('p', { class: 'press-release-list-label' }, 'Recommended tags'),
      el('div', { class: 'press-release-list-pills' }, config.filters.map((t) => pill(t, 'tags', false))),
    );
  }
  filterBar.append(recommended, toggle);
  main.append(...[heading, count, selectedRow, list, empty, more].filter(Boolean));
  block.replaceChildren(filterBar, panel, main);

  const filtered = () => items.filter((item) => {
    if (applied.tags.size) {
      const tags = item.tags.map(key);
      if (![...applied.tags].some((t) => tags.includes(key(t)))) return false;
    }
    if (applied.years.size && !applied.years.has(item.year)) return false;
    return true;
  });

  const renderSelected = (total) => {
    const active = [...applied.tags].map((v) => ['tags', v]).concat([...applied.years].map((v) => ['years', v]));
    selectedRow.hidden = !active.length;
    if (!active.length) {
      selectedRow.replaceChildren();
      return;
    }
    selectedRow.replaceChildren(
      el('span', { class: 'press-release-list-selected-label' }, `${total} Results Containing:`),
      ...active.map(([group, value]) => el('button', {
        type: 'button',
        class: 'press-release-list-chip',
        'data-group': group,
        'data-value': value,
        'aria-label': `Remove filter ${value}`,
      }, value, el('span', { class: 'press-release-list-chip-remove', 'aria-hidden': 'true' }, '×'))),
    );
  };

  const render = () => {
    const results = filtered();
    const shown = results.slice(0, visible);
    list.replaceChildren(...shown.map((item) => el(
      'li',
      { class: 'press-release-list-item' },
      el(
        'a',
        { href: item.path },
        el('span', { class: 'press-release-list-title' }, item.title),
        item.date ? el('time', { datetime: item.date.toISOString().slice(0, 10) }, formatDate(item.date)) : null,
      ),
    )));
    count.textContent = `${results.length} ${results.length === 1 ? 'result' : 'results'}`;
    count.hidden = !results.length;
    empty.hidden = results.length > 0;
    more.hidden = shown.length >= results.length;
    renderSelected(results.length);
    syncPills(recommended, applied);
  };

  const buildPanel = () => {
    const allTags = [];
    const seen = new Set();
    [...config.filters, ...items.flatMap((i) => i.tags)].forEach((t) => {
      if (!seen.has(key(t))) {
        seen.add(key(t));
        allTags.push(t);
      }
    });
    const years = [...new Set(items.map((i) => i.year).filter(Boolean))].sort();
    const groups = [];
    if (allTags.length) {
      groups.push(el(
        'div',
        { class: 'press-release-list-group' },
        el('p', { class: 'press-release-list-label' }, 'Filters'),
        el('div', { class: 'press-release-list-pills' }, allTags.map((t) => pill(t, 'tags', false))),
      ));
    }
    if (years.length) {
      groups.push(el(
        'div',
        { class: 'press-release-list-group' },
        el('p', { class: 'press-release-list-label' }, 'Years available'),
        el('div', { class: 'press-release-list-pills' }, years.map((y) => pill(y, 'years', false))),
      ));
    }
    const apply = el('button', { type: 'button', class: 'press-release-list-apply' }, 'Apply');
    panel.replaceChildren(...groups, apply);
    toggle.hidden = !groups.length;
    filterBar.hidden = !config.filters.length && toggle.hidden;
  };

  const setPanelOpen = (open) => {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.querySelector('.press-release-list-toggle-label').textContent = open ? 'Less filters' : 'More filters';
    if (open) {
      staged.tags = new Set(applied.tags);
      staged.years = new Set(applied.years);
      syncPills(panel, staged);
    }
  };

  const toggleValue = (set, value) => {
    if (set.has(value)) set.delete(value);
    else set.add(value);
  };

  const refresh = () => {
    visible = config.limit;
    render();
  };

  // events
  recommended.addEventListener('click', (e) => {
    const btn = e.target.closest('.press-release-list-pill');
    if (!btn) return;
    toggleValue(applied.tags, btn.dataset.value);
    refresh();
    if (!panel.hidden) setPanelOpen(true);
  });
  toggle.addEventListener('click', () => setPanelOpen(panel.hidden));
  panel.addEventListener('click', (e) => {
    const btn = e.target.closest('.press-release-list-pill');
    if (btn) {
      toggleValue(staged[btn.dataset.group], btn.dataset.value);
      syncPills(panel, staged);
      return;
    }
    if (e.target.closest('.press-release-list-apply')) {
      applied.tags = new Set(staged.tags);
      applied.years = new Set(staged.years);
      setPanelOpen(false);
      refresh();
    }
  });
  selectedRow.addEventListener('click', (e) => {
    const chip = e.target.closest('.press-release-list-chip');
    if (!chip) return;
    applied[chip.dataset.group].delete(chip.dataset.value);
    refresh();
  });
  more.addEventListener('click', () => {
    visible += config.step;
    render();
  });

  // data
  block.classList.add('is-loading');
  try {
    items = toItems(await fetchIndex(config.source), config.source);
  } catch (e) {
    items = [];
  }
  block.classList.remove('is-loading');
  buildPanel();
  render();
}
