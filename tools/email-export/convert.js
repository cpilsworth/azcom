/**
 * Converts an Edge Delivery page (its .plain.html) into email HTML for Mailchimp.
 *
 * Two outputs:
 *   - template: a complete email for a "Code your own" template. Inline styles carry the
 *     design everywhere. A small style block adds phone layouts and dark-mode colours for the
 *     clients that read it (Apple Mail, iOS Mail, the Gmail apps, Outlook for Mac and
 *     Outlook.com); other clients get the desktop design. Outlook for Windows gets bgcolor
 *     attributes, a fixed-width ghost table and a button that works in its Word engine.
 *   - block: the content only, for a Code block inside a Mailchimp drag-and-drop template,
 *     which provides the header, footer and preview text. Inline styles only.
 *
 * Safety: an allowlist of elements and attributes; links limited to https, http and mailto;
 * images as absolute URLs on the public (aem.live) host, media bus images as JPEG or PNG;
 * stray merge-tag syntax (*|, |*) neutralised; zero-width characters removed; everything
 * outside ASCII written as numeric entities. Every decision is reported.
 */

const C = {
  text: '#3c4242',
  muted: '#6b7372',
  mulberry: '#830051',
  purple: '#3c1053',
  border: '#d8dfde',
  surface: '#ebefee',
  white: '#ffffff',
  footer: '#1b1b1b',
  footerText: '#cfd5d4',
};
// dark mode, for clients that honour prefers-color-scheme
const D = {
  bg: '#121212',
  panel: '#1e1f1f',
  surface: '#2b2e2e',
  text: '#e4e8e7',
  muted: '#a9b1b0',
  accent: '#f48fc4',
  border: '#3d4242',
};
const SERIF = "Georgia, 'Times New Roman', Times, serif";
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const MSO = 'mso-line-height-rule:exactly;';

export const GMAIL_CLIP = 102 * 1024;
export const SIZE_WARN = 80 * 1024; // Mailchimp's tracked links and footer add to the size

const DROP_BLOCKS = new Set(['section-nav', 'tags', 'metadata', 'section-metadata', 'fragment', 'widget']);
const VIDEO_BLOCKS = new Set(['video', 'embed', 'youtube', 'vimeo']);
const STRIP = ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'video', 'audio', 'svg', 'noscript', 'canvas'];
const INLINE = new Set(['strong', 'b', 'em', 'i', 'u', 'sup', 'sub', 'br', 'a', 'span', 'code']);

/* ---------- escaping ---------- */

// Mailchimp reads *|TAG|* as merge tags; content must never create one by accident.
const neutraliseMergeTags = (s) => s.replace(/\*\|/g, '*&#124;').replace(/\|\*/g, '&#124;*');

function escapeText(s) {
  const clean = String(s ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '') // zero-width characters
    .replace(/[&<>"]/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
    }[c]));
  return neutraliseMergeTags(clean);
}

const escapeAttr = (s) => escapeText(s).replace(/'/g, '&#39;');

// After assembly: everything outside ASCII becomes a numeric entity, so the HTML survives any
// copy, paste or charset handling unchanged.
const asciiOnly = (html) => html.replace(/[^\x00-\x7F]/gu, (c) => `&#${c.codePointAt(0)};`); // eslint-disable-line no-control-regex

/* ---------- context ---------- */

export function createContext({
  org, site, path, liveOrigin, utm = true, campaign = '', mode = 'template',
}) {
  const block = mode === 'block';
  // a Mailchimp drag-and-drop column is about 564px wide and pads its own content
  const width = block ? 564 : 600;
  const pad = block ? 0 : 32;
  return {
    org,
    site,
    path,
    liveOrigin,
    pageUrl: new URL(path, liveOrigin).href,
    utm,
    mode: block ? 'block' : 'template',
    width,
    pad,
    inner: width - pad * 2,
    campaign: campaign || path.split('/').filter(Boolean).pop() || 'email',
    report: {
      mode: block ? 'block' : 'template',
      blocks: [],
      dropped: [],
      generic: [],
      images: 0,
      links: 0,
      missingAlt: 0,
      unsafeLinks: 0,
      removed: {},
      embeds: 0,
      externalImages: [],
      bytes: 0,
    },
  };
}

// classes only matter in template mode, where the style block targets them
const cls = (ctx, names) => (ctx.mode === 'template' && names ? ` class="${names}"` : '');
const bg = (color) => ` bgcolor="${color}"`;

const OWN_HOSTS = /(^|\.)astrazeneca\.com$|\.aem\.(live|page)$/;

function safeHref(raw, ctx) {
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw, ctx.pageUrl);
  } catch {
    return null;
  }
  if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) return null;
  // links back to the preview or authoring host would 401 for readers
  if (/\.aem\.page$|\.preview\.da\.live$/.test(url.hostname)) {
    url = new URL(url.pathname + url.search + url.hash, ctx.liveOrigin);
  }
  if (ctx.utm && url.protocol.startsWith('http') && OWN_HOSTS.test(url.hostname)) {
    url.searchParams.set('utm_source', 'mailchimp');
    url.searchParams.set('utm_medium', 'email');
    url.searchParams.set('utm_campaign', ctx.campaign);
  }
  return url.href;
}

function imageUrl(img, ctx, width) {
  const src = img.getAttribute('src');
  if (!src) return null;
  let url;
  try {
    url = new URL(src, ctx.pageUrl);
  } catch {
    return null;
  }
  // media bus images are content-addressed and public on the live host; ask for JPEG or
  // PNG, since Outlook for Windows does not show WebP
  if (/\/media_[0-9a-f]+\.(jpe?g|png|gif|webp)$/i.test(url.pathname)) {
    const live = new URL(url.pathname, ctx.liveOrigin);
    const fmt = /\.png$/i.test(url.pathname) ? 'png' : 'jpg';
    live.search = `?width=${Math.min(1200, width * 2)}&format=${fmt}&optimize=medium`;
    return live.href;
  }
  const ext = (url.pathname.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  if (ext === 'svg') {
    ctx.report.externalImages.push({ url: url.href, issue: 'SVG is not shown by Gmail or Outlook, so it was left out' });
    return null;
  }
  if (url.protocol !== 'https:') {
    ctx.report.externalImages.push({ url: url.href, issue: 'not served over https, so it was left out' });
    return null;
  }
  if (ext === 'webp' || ext === 'avif') {
    ctx.report.externalImages.push({ url: url.href, issue: `${ext.toUpperCase()} is not shown by Outlook for Windows` });
  }
  return url.href;
}

/* ---------- inline content ---------- */

const LINK_STYLE = `color:${C.mulberry};text-decoration:underline;`;

// Authored text often has a non-breaking space next to an ordinary one (copied from Word or
// another site); in an email they leave visible gaps, so a run of mixed spaces becomes one.
const tidySpaces = (html) => html
  .replace(/(?:&#160;|&nbsp;|\u00a0)+(?=[ \t\n]|<(?:em|strong|span|sup|a)[\s>])/g, '')
  .replace(/(<\/(?:em|strong|span|a)>)[ \t\n]*(?:&#160;|&nbsp;|\u00a0)+/g, '$1 ')
  .replace(/([ \t\n])(?:&#160;|&nbsp;|\u00a0)+/g, '$1')
  .replace(/[ \t\n]{2,}/g, ' ');

function inlineRaw(node, ctx) {
  let out = '';
  node.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) {
      out += escapeText(n.textContent);
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const tag = n.tagName.toLowerCase();
    const inner = inlineRaw(n, ctx);
    if (tag === 'br') out += '<br>';
    else if (tag === 'a') {
      const href = safeHref(n.getAttribute('href'), ctx);
      if (href) {
        ctx.report.links += 1;
        out += `<a${cls(ctx, 'ee-link')} href="${escapeAttr(href)}" target="_blank" style="${LINK_STYLE}">${inner}</a>`;
      } else {
        if (n.getAttribute('href')) ctx.report.unsafeLinks += 1;
        out += inner;
      }
    } else if (tag === 'strong' || tag === 'b') out += `<strong style="font-weight:bold;">${inner}</strong>`;
    else if (tag === 'em' || tag === 'i') out += `<em style="font-style:italic;">${inner}</em>`;
    else if (tag === 'u') out += `<span style="text-decoration:underline;">${inner}</span>`;
    else if (tag === 'sup' || tag === 'sub') out += `<${tag} style="font-size:70%;line-height:0;">${inner}</${tag}>`;
    else if (INLINE.has(tag)) out += inner;
    else out += inner; // anything else: keep its text only
  });
  return out;
}

const inline = (node, ctx) => tidySpaces(inlineRaw(node, ctx));
const hasText = (el) => !!el && el.textContent.replace(/[\s\u200B]/g, '') !== '';

/* ---------- rows ---------- */

const row = (ctx, content, style = '') => `<tr><td${cls(ctx, 'ee-px')} style="padding:0 ${ctx.pad}px;${style}">${content}</td></tr>`;
const spacer = (h) => `<tr><td height="${h}" style="height:${h}px;line-height:${h}px;font-size:1px;${MSO}">&nbsp;</td></tr>`;
const table = (inner, style = '') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;${style}">${inner}</table>`;

const P_STYLE = `margin:0 0 16px;font-family:${SERIF};font-size:16px;line-height:24px;color:${C.text};${MSO}`;
const H_STYLE = {
  h1: `margin:0 0 16px;font-family:${SERIF};font-size:30px;line-height:36px;font-weight:normal;color:${C.text};${MSO}`,
  h2: `margin:8px 0 12px;font-family:${SERIF};font-size:22px;line-height:28px;font-weight:normal;color:${C.text};${MSO}`,
  h3: `margin:8px 0 12px;font-family:${SERIF};font-size:18px;line-height:24px;font-weight:bold;color:${C.text};${MSO}`,
  h4: `margin:8px 0 8px;font-family:${SERIF};font-size:16px;line-height:22px;font-weight:bold;color:${C.text};${MSO}`,
};
const H_CLASS = {
  h1: 'ee-t ee-h1', h2: 'ee-t ee-h2', h3: 'ee-t', h4: 'ee-t',
};
const LI_STYLE = `margin:0 0 8px;font-family:${SERIF};font-size:15px;line-height:22px;color:${C.text};${MSO}`;

const para = (ctx, html, style = P_STYLE, names = 'ee-t') => `<p${cls(ctx, names)} style="${style}">${html}</p>`;
const heading = (ctx, level, html) => `<h${level}${cls(ctx, H_CLASS[`h${level}`])} style="${H_STYLE[`h${level}`]}">${html}</h${level}>`;

function imageTag(img, ctx, width, extra = '') {
  const src = imageUrl(img, ctx, width);
  if (!src) return '';
  ctx.report.images += 1;
  const alt = img.getAttribute('alt') || '';
  if (!alt) ctx.report.missingAlt += 1;
  const w = Number(img.getAttribute('width')) || 0;
  const h = Number(img.getAttribute('height')) || 0;
  const height = w && h ? ` height="${Math.round((width * h) / w)}"` : '';
  return `<img src="${escapeAttr(src)}" width="${width}"${height} alt="${escapeAttr(alt)}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;${extra}">`;
}

function imageRow(img, ctx, { bleed = false } = {}) {
  const width = bleed ? ctx.width : ctx.inner;
  const tag = imageTag(img, ctx, width);
  if (!tag) return '';
  return bleed ? `<tr><td style="padding:0;">${tag}</td></tr>` : row(ctx, tag, 'padding-bottom:16px;');
}

function quoteRow(ctx, quote, name, role) {
  const by = [name && `<strong style="font-weight:bold;">${name}</strong>`, role].filter(Boolean).join('<br>');
  return row(ctx, table(`<tr>
<td width="4"${bg(C.mulberry)} style="width:4px;background-color:${C.mulberry};font-size:1px;line-height:1px;">&nbsp;</td>
<td style="padding:4px 0 4px 20px;">
${para(ctx, `&#8220;${quote}&#8221;`, `margin:0 0 12px;font-family:${SERIF};font-size:19px;line-height:28px;font-style:italic;color:${C.purple};${MSO}`, 'ee-q')}
${by ? para(ctx, by, `margin:0;font-family:${SANS};font-size:14px;line-height:20px;color:${C.text};${MSO}`) : ''}
</td></tr>`), 'padding-bottom:24px;');
}

// cards side by side on desktop; the style block stacks them on phones
function cardGrid(ctx, items, cols = 2) {
  const gap = 12;
  const w = Math.floor((ctx.inner - gap * (cols - 1)) / cols);
  const card = (c) => `<td${cls(ctx, 'ee-stack ee-s')} width="${w}" valign="top"${bg(C.surface)} style="width:${w}px;background-color:${C.surface};padding:16px;">${c}</td>`;
  const filler = `<td${cls(ctx, 'ee-hide-m')} width="${w}" style="width:${w}px;font-size:1px;line-height:1px;">&nbsp;</td>`;
  const gapCell = (hide) => `<td${cls(ctx, hide ? 'ee-hide-m' : 'ee-gap')} width="${gap}" style="width:${gap}px;font-size:1px;line-height:1px;">&nbsp;</td>`;
  let html = '';
  for (let i = 0; i < items.length; i += cols) {
    const chunk = items.slice(i, i + cols);
    const cellsHtml = [];
    for (let j = 0; j < cols; j += 1) {
      if (j) cellsHtml.push(gapCell(j >= chunk.length));
      cellsHtml.push(j < chunk.length ? card(chunk[j]) : filler);
    }
    html += `<tr>${cellsHtml.join('')}</tr>`;
    if (i + cols < items.length) html += `<tr><td colspan="${cols * 2 - 1}" height="${gap}" style="height:${gap}px;font-size:1px;line-height:${gap}px;${MSO}">&nbsp;</td></tr>`;
  }
  return row(ctx, table(html), 'padding-bottom:24px;');
}

const small = (ctx, s, color = C.muted, names = 'ee-m') => para(ctx, s, `margin:0 0 4px;font-family:${SANS};font-size:13px;line-height:18px;color:${color};${MSO}`, names);
const big = (ctx, s) => para(ctx, s, `margin:0 0 4px;font-family:${SERIF};font-size:26px;line-height:32px;color:${C.mulberry};${MSO}`, 'ee-a ee-big');

/* ---------- default content ---------- */

function defaultContent(el, ctx) {
  const tag = el.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) {
    if (!hasText(el)) return '';
    return row(ctx, heading(ctx, Math.min(4, Number(tag[1])), inline(el, ctx)));
  }
  if (tag === 'p') {
    const img = el.querySelector('img');
    if (img && !hasText(el)) return imageRow(img, ctx);
    if (!hasText(el)) return '';
    return row(ctx, para(ctx, inline(el, ctx)));
  }
  if (tag === 'ul' || tag === 'ol') {
    // margin rather than padding for the indent: Outlook for Windows ignores list padding
    const items = [...el.children].filter((li) => li.tagName === 'LI')
      .map((li) => `<li${cls(ctx, 'ee-t')} style="${LI_STYLE}">${inline(li, ctx)}</li>`).join('');
    return row(ctx, `<${tag} style="margin:0 0 16px 24px;padding:0;">${items}</${tag}>`);
  }
  if (tag === 'picture' || tag === 'img') {
    const img = tag === 'img' ? el : el.querySelector('img');
    return img ? imageRow(img, ctx) : '';
  }
  if (tag === 'hr') return row(ctx, `<div${cls(ctx, 'ee-line')} style="border-top:1px solid ${C.border};height:1px;line-height:1px;font-size:1px;margin:8px 0 24px;">&nbsp;</div>`);
  if (tag === 'blockquote') return quoteRow(ctx, inline(el, ctx), '', '');
  if (hasText(el)) return row(ctx, para(ctx, inline(el, ctx)));
  return '';
}

/* ---------- blocks ---------- */

const rows = (block) => [...block.children];
const cells = (r) => [...r.children];

function finTable(block, ctx) {
  const all = rows(block);
  const isHeader = (r) => cells(r).slice(1).every((c) => !hasText(c) || !/^[\d(,.\-–]/.test(c.textContent.trim()));
  const headerRows = [];
  for (let i = 0; i < Math.min(2, all.length) && isHeader(all[i]); i += 1) headerRows.push(all[i]);
  const body = all.slice(headerRows.length);
  const cols = Math.max(...all.map((r) => cells(r).length));
  const pad = (list) => {
    const l = [...list];
    while (l.length < cols) l.push(document.createElement('div'));
    return l;
  };
  const content = (c) => (hasText(c) ? inline(c, ctx) : '&nbsp;');
  const th = (c, i) => `<td${cls(ctx, 'ee-th')} align="${i ? 'right' : 'left'}"${bg(C.mulberry)} style="padding:6px;background-color:${C.mulberry};color:${C.white};font-family:${SANS};font-size:11px;line-height:14px;font-weight:bold;${MSO}">${content(c)}</td>`;
  const td = (c, i, r) => {
    const shade = r % 2 ? C.surface : C.white;
    const names = r % 2 ? 'ee-t ee-s ee-line' : 'ee-t ee-panel-c ee-line';
    return `<td${cls(ctx, names)} align="${i ? 'right' : 'left'}"${bg(shade)} style="padding:6px;border-bottom:1px solid ${C.border};background-color:${shade};font-family:${SANS};font-size:12px;line-height:16px;color:${C.text};${MSO}">${content(c)}</td>`;
  };
  const head = headerRows.map((r) => `<tr>${pad(cells(r)).map(th).join('')}</tr>`).join('');
  const bodyHtml = body.map((r, ri) => `<tr>${pad(cells(r)).map((c, i) => td(c, i, ri)).join('')}</tr>`).join('');
  const tableHtml = `<table${cls(ctx, 'ee-wide')} role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${head}${bodyHtml}</table>`;
  if (ctx.mode !== 'template') return row(ctx, tableHtml, 'padding-bottom:24px;');
  // phones: the style block shrinks the table to fit (a scrolling box would not help: a table
  // cell grows to its content and widens the whole email) and shows a link to the full table
  const hint = `<div class="ee-hint-m" style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${small(ctx, `<a class="ee-link" href="${escapeAttr(safeHref(ctx.pageUrl, ctx))}" target="_blank" style="${LINK_STYLE}">View the full table online</a>`)}</div>`;
  return row(ctx, `${tableHtml}${hint}`, 'padding-bottom:24px;');
}

function videoRow(ctx) {
  ctx.report.embeds += 1;
  const link = `<a${cls(ctx, 'ee-link')} href="${escapeAttr(safeHref(ctx.pageUrl, ctx))}" target="_blank" style="${LINK_STYLE}font-weight:bold;">&#9654;&nbsp; Watch the video on the website</a>`;
  return row(ctx, table(`<tr><td${cls(ctx, 'ee-s')}${bg(C.surface)} style="background-color:${C.surface};padding:16px 20px;">${para(ctx, link, `margin:0;font-family:${SERIF};font-size:15px;line-height:22px;color:${C.text};${MSO}`)}</td></tr>`), 'padding-bottom:24px;');
}

const BLOCKS = {
  'article-hero': (block, ctx) => {
    const img = block.querySelector('img');
    const h = block.querySelector('h1, h2');
    return (img ? imageRow(img, ctx, { bleed: true }) + spacer(24) : '')
      + (h ? row(ctx, heading(ctx, 1, inline(h, ctx))) : '');
  },
  'article-date': (block, ctx) => {
    const [label, value] = cells(rows(block)[0] || block);
    const text = [label, value].filter(hasText).map((c) => inline(c, ctx)).join(' &middot; ');
    return row(ctx, para(ctx, text, `margin:0 0 24px;font-family:${SANS};font-size:12px;line-height:16px;letter-spacing:1px;text-transform:uppercase;color:${C.muted};${MSO}`, 'ee-m'));
  },
  quote: (block, ctx) => {
    const [q, n, r] = rows(block).map((x) => (x.firstElementChild ? inline(x.firstElementChild, ctx) : ''));
    return quoteRow(ctx, q || '', n || '', r || '');
  },
  'stat-grid': (block, ctx) => cardGrid(ctx, rows(block).map((r) => {
    const [label, value, note] = cells(r);
    return small(ctx, inline(label, ctx)) + big(ctx, inline(value, ctx)) + (hasText(note) ? small(ctx, inline(note, ctx)) : '');
  })),
  'therapy-cards': (block, ctx) => cardGrid(ctx, rows(block).map((r) => {
    const [name, change, value, note] = cells(r);
    return para(ctx, inline(name, ctx), `margin:0 0 6px;font-family:${SERIF};font-size:16px;line-height:22px;font-weight:bold;color:${C.text};${MSO}`)
      + big(ctx, `${inline(value, ctx)} <span${cls(ctx, 'ee-t')} style="font-size:15px;color:${C.text};">${inline(change, ctx)}</span>`)
      + (hasText(note) ? small(ctx, inline(note, ctx)) : '');
  })),
  'pipeline-cards': (block, ctx) => cardGrid(ctx, rows(block).map((r) => {
    const [value, label] = cells(r);
    return big(ctx, inline(value, ctx)) + small(ctx, inline(label, ctx), C.text, 'ee-t');
  })),
  guidance: (block, ctx) => {
    const [label, text] = cells(rows(block)[0]);
    return row(ctx, table(`<tr><td${cls(ctx, 'ee-s')}${bg(C.surface)} style="background-color:${C.surface};border-left:4px solid ${C.mulberry};padding:16px 20px;">
${para(ctx, inline(label, ctx), `margin:0 0 8px;font-family:${SANS};font-size:12px;line-height:16px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${C.mulberry};${MSO}`, 'ee-a')}
${para(ctx, inline(text, ctx), `margin:0;font-family:${SERIF};font-size:15px;line-height:22px;color:${C.text};${MSO}`)}</td></tr>`), 'padding-bottom:24px;');
  },
  'results-downloads': (block, ctx) => {
    const items = rows(block).map((r) => {
      const cell = r.firstElementChild;
      const h = cell?.querySelector('h1, h2, h3, h4');
      const links = [...(cell?.querySelectorAll('a') || [])];
      const title = h ? para(ctx, inline(h, ctx), `margin:0 0 4px;font-family:${SERIF};font-size:16px;line-height:22px;font-weight:bold;color:${C.text};${MSO}`) : '';
      const body = links.map((a) => {
        const wrap = document.createElement('span');
        wrap.append(a.cloneNode(true));
        return para(ctx, `${inline(wrap, ctx)} &rarr;`, `margin:0 0 4px;font-family:${SERIF};font-size:15px;line-height:22px;color:${C.text};${MSO}`);
      }).join('');
      return `<tr><td${cls(ctx, 'ee-line')} style="padding:12px 0;border-bottom:1px solid ${C.border};">${title}${body}</td></tr>`;
    }).join('');
    return row(ctx, `<table${cls(ctx, 'ee-line')} role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-top:1px solid ${C.border};">${items}</table>`, 'padding-bottom:24px;');
  },
  'fin-table': finTable,
  cards: (block, ctx) => {
    const w = Math.floor((ctx.inner - 12) / 2) - 32;
    return cardGrid(ctx, rows(block).map((r) => cells(r).map((c) => {
      const img = c.querySelector('img');
      if (img) return imageTag(img, ctx, w, 'margin:0 0 12px;');
      return [...c.children].map((n) => para(ctx, inline(n, ctx), `margin:0 0 8px;font-family:${SERIF};font-size:15px;line-height:22px;color:${C.text};${MSO}`)).join('') || inline(c, ctx);
    }).join('')));
  },
};
BLOCKS['hero-feature'] = BLOCKS['article-hero'];
BLOCKS.hero = BLOCKS['article-hero'];

function genericBlock(block, ctx) {
  return rows(block).map((r) => {
    const parts = cells(r).filter(hasText);
    if (!parts.length) {
      const img = r.querySelector('img');
      return img ? imageRow(img, ctx) : '';
    }
    return row(ctx, para(ctx, parts.map((c) => inline(c, ctx)).join(' &middot; ')));
  }).join('');
}

function convertBlock(block, ctx) {
  const name = block.classList[0];
  if (DROP_BLOCKS.has(name)) {
    ctx.report.dropped.push(name);
    return '';
  }
  if (VIDEO_BLOCKS.has(name)) {
    ctx.report.blocks.push(name);
    return videoRow(ctx);
  }
  const fn = BLOCKS[name];
  if (fn) {
    ctx.report.blocks.push(name);
    return fn(block, ctx);
  }
  ctx.report.generic.push(name);
  return genericBlock(block, ctx);
}

function walkSection(section, ctx) {
  let out = '';
  [...section.children].forEach((el) => {
    if (el.tagName === 'DIV' && el.classList.length) out += convertBlock(el, ctx);
    else if (el.tagName === 'DIV') out += walkSection(el, ctx);
    else out += defaultContent(el, ctx);
  });
  return out;
}

// first real paragraph of the story: not inside a block, not a footnote or reference
function firstText(doc) {
  const p = [...doc.querySelectorAll('body > div > p')]
    .find((n) => n.textContent.trim().length > 60 && !/^\s*\d+\.\s/.test(n.textContent));
  const text = p ? p.textContent.replace(/\s+/g, ' ').trim() : '';
  return text.length > 140 ? `${text.slice(0, 137).replace(/\s+\S*$/, '')}...` : text;
}

/* ---------- style block (template mode) ---------- */

// Three style blocks: Gmail drops a whole block when it meets a selector it does not support
// (attribute selectors, :root), so the phone layout is kept apart from the extras.
const STYLE_CORE = `
body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
img { -ms-interpolation-mode: bicubic; }
@media only screen and (max-width: 620px) {
  .ee-outer { padding: 0 !important; }
  .ee-panel { width: 100% !important; }
  .ee-px { padding-left: 20px !important; padding-right: 20px !important; }
  .ee-stack { display: block !important; width: 100% !important; box-sizing: border-box !important; }
  .ee-gap { display: block !important; width: 100% !important; height: 12px !important; }
  .ee-hide-m { display: none !important; }
  .ee-h1 { font-size: 26px !important; line-height: 32px !important; }
  .ee-h2 { font-size: 20px !important; line-height: 26px !important; }
  .ee-big { font-size: 24px !important; line-height: 30px !important; }
  .ee-wide td { padding: 4px 3px !important; font-size: 10px !important; line-height: 13px !important; }
  .ee-wide .ee-th { font-size: 9px !important; line-height: 12px !important; }
  .ee-hint-m { display: block !important; max-height: none !important; overflow: visible !important; }
}
`;
const STYLE_DARK = `
@media (prefers-color-scheme: dark) {
  .ee-bg { background-color: ${D.bg} !important; }
  .ee-panel { background-color: ${D.panel} !important; }
  .ee-s { background-color: ${D.surface} !important; }
  .ee-panel-c { background-color: ${D.panel} !important; }
  .ee-t, .ee-t * { color: ${D.text} !important; }
  .ee-m { color: ${D.muted} !important; }
  .ee-a, .ee-q { color: ${D.accent} !important; }
  .ee-link { color: ${D.accent} !important; }
  .ee-line { border-color: ${D.border} !important; }
  .ee-btn { border-color: ${D.text} !important; }
  .ee-logo-light { display: none !important; }
  .ee-logo-dark { display: block !important; max-height: none !important; overflow: visible !important; }
}
`;
// Outlook.com marks dark mode with data-ogsc / data-ogsb; Apple data detectors restyle dates
const STYLE_EXTRA = `
:root { color-scheme: light dark; }
a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
[data-ogsb] .ee-bg { background-color: ${D.bg} !important; }
[data-ogsb] .ee-panel { background-color: ${D.panel} !important; }
[data-ogsb] .ee-s { background-color: ${D.surface} !important; }
[data-ogsb] .ee-panel-c { background-color: ${D.panel} !important; }
[data-ogsc] .ee-t { color: ${D.text} !important; }
[data-ogsc] .ee-m { color: ${D.muted} !important; }
[data-ogsc] .ee-a, [data-ogsc] .ee-q, [data-ogsc] .ee-link { color: ${D.accent} !important; }
`;

// pads the inbox preview so the start of the body does not follow the preview text
const PREVIEW_FILL = '&#847;&zwnj;&nbsp;'.repeat(60);

/**
 * @param {string} plainHtml the page's .plain.html
 * @param {object} ctx from createContext
 * @param {object} options { previewText, description, mcPreviewText, logoUrl, darkLogoUrl,
 *   logoAlt, mailchimpFooter, title }
 * @returns {{ html: string, report: object, title: string, preheader: string }}
 */
export function convert(plainHtml, ctx, options = {}) {
  const doc = new DOMParser().parseFromString(`<body>${plainHtml}</body>`, 'text/html');
  doc.querySelectorAll(STRIP.join(',')).forEach((n) => {
    const tag = n.tagName.toLowerCase();
    ctx.report.removed[tag] = (ctx.report.removed[tag] || 0) + 1;
    n.remove();
  });
  const title = options.title || doc.querySelector('h1')?.textContent.trim() || '';
  const preheader = options.previewText ?? (options.description || firstText(doc));
  const body = [...doc.body.children].map((section) => walkSection(section, ctx)).join('');
  const pageHref = escapeAttr(safeHref(ctx.pageUrl, ctx));

  // Outlook for Windows pads the td (mso-padding-alt); other clients pad the link, so the
  // whole button is clickable there
  const cta = `<tr><td${cls(ctx, 'ee-px')} style="padding:8px ${ctx.pad}px 32px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td${cls(ctx, 'ee-btn ee-panel')} align="center"${bg(C.white)} style="border:1px solid ${C.text};background-color:${C.white};mso-padding-alt:12px 24px;">
<a${cls(ctx, 'ee-t')} href="${pageHref}" target="_blank" style="display:inline-block;padding:12px 24px;font-family:${SERIF};font-size:15px;line-height:20px;font-style:italic;font-weight:bold;color:${C.text};text-decoration:none;${MSO}">Read the full press release &rarr;</a>
</td></tr></table></td></tr>`;

  if (ctx.mode === 'block') {
    const html = table(`${body}${cta}`);
    ctx.report.bytes = new TextEncoder().encode(asciiOnly(html)).length;
    return {
      html: asciiOnly(html), report: ctx.report, title, preheader,
    };
  }

  const darkLogo = options.darkLogoUrl ? `<!--[if !mso]><!--><div class="ee-logo-dark" style="display:none;max-height:0;overflow:hidden;"><img src="${escapeAttr(options.darkLogoUrl)}" width="160" alt="${escapeAttr(options.logoAlt || 'AstraZeneca')}" style="display:block;width:160px;height:auto;border:0;"></div><!--<![endif]-->` : '';
  const logo = options.logoUrl ? `<tr><td class="ee-px" style="padding:24px ${ctx.pad}px;border-bottom:3px solid ${C.mulberry};"><a href="${escapeAttr(safeHref(options.logoHref || ctx.liveOrigin, ctx))}" target="_blank" style="text-decoration:none;"><img class="ee-logo-light" src="${escapeAttr(options.logoUrl)}" width="160" alt="${escapeAttr(options.logoAlt || 'AstraZeneca')}" style="display:block;width:160px;height:auto;border:0;">${darkLogo}</a></td></tr>` : '';
  const viewOnline = `<tr><td class="ee-px" style="padding:12px ${ctx.pad}px 0;"><p class="ee-m" style="margin:0;font-family:${SANS};font-size:12px;line-height:16px;color:${C.muted};text-align:right;${MSO}"><a class="ee-m" href="${pageHref}" target="_blank" style="color:${C.muted};text-decoration:underline;">View online</a></p></td></tr>`;
  // Mailchimp requires an unsubscribe link and the audience's postal address in every
  // campaign; these merge tags are the only *|...|* the output contains on purpose.
  const foot = (s) => `<p style="margin:0 0 8px;font-family:${SANS};font-size:12px;line-height:18px;color:${C.footerText};${MSO}">${s}</p>`;
  const footer = options.mailchimpFooter !== false ? `<tr><td${bg(C.footer)} style="padding:24px ${ctx.pad}px;background-color:${C.footer};">
${foot('You are receiving this email because you subscribed to AstraZeneca media updates.')}
${foot('*|LIST:ADDRESSLINE|*')}
${foot(`<a href="*|UNSUB|*" style="color:${C.white};text-decoration:underline;">Unsubscribe</a> &middot; <a href="*|UPDATE_PROFILE|*" style="color:${C.white};text-decoration:underline;">Update preferences</a>`)}
</td></tr>` : '';
  const previewContent = options.mcPreviewText ? '*|MC_PREVIEW_TEXT|*' : escapeText(preheader);
  const preheaderHtml = previewContent ? `<div style="display:none;font-size:1px;color:${C.surface};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${previewContent}${PREVIEW_FILL}</div>` : '';

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeText(title)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>${STYLE_CORE}</style>
<style>${STYLE_DARK}</style>
<style>${STYLE_EXTRA}</style>
</head>
<body class="ee-bg"${bg(C.surface)} style="margin:0;padding:0;background-color:${C.surface};">
${preheaderHtml}
<table class="ee-bg" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${bg(C.surface)} style="width:100%;background-color:${C.surface};">
<tr><td class="ee-outer" align="center" style="padding:24px 8px;">
<!--[if mso]><table role="presentation" width="${ctx.width}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table class="ee-panel" role="presentation" width="${ctx.width}" cellpadding="0" cellspacing="0" border="0"${bg(C.white)} style="width:100%;max-width:${ctx.width}px;background-color:${C.white};margin:0 auto;">
${viewOnline}
${logo}
${spacer(24)}
${body}
${cta}
${footer}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>
`;
  const out = asciiOnly(html);
  ctx.report.bytes = new TextEncoder().encode(out).length;
  return {
    html: out, report: ctx.report, title, preheader,
  };
}
