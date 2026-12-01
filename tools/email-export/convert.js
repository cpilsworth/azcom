/**
 * Converts an Edge Delivery page (its .plain.html) into email HTML that can be pasted into
 * Mailchimp ("Code your own" template, or a Code content block):
 *   - a single 600px table layout, inline styles only, no classes, scripts or external CSS
 *   - an allowlist of elements and attributes; links limited to https, http and mailto
 *   - images as absolute URLs on the public (aem.live) host, with width and alt
 *   - stray Mailchimp merge-tag syntax (*|, |*) in the content neutralised, zero-width
 *     characters removed and non-ASCII characters written as numeric entities
 * Known azcom blocks get an email layout; unknown blocks fall back to their text, and blocks
 * that only work on the web (section-nav, tags) are dropped. Every decision is reported.
 */

const WIDTH = 600;
const PAD = 32;
const INNER = WIDTH - PAD * 2;

const C = {
  text: '#3c4242',
  muted: '#6b7372',
  mulberry: '#830051',
  purple: '#3c1053',
  border: '#d8dfde',
  surface: '#ebefee',
  white: '#ffffff',
};
const SERIF = "Georgia, 'Times New Roman', Times, serif";
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";

const DROP_BLOCKS = new Set(['section-nav', 'tags', 'metadata', 'section-metadata', 'fragment', 'widget']);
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

/* ---------- context: URLs, report ---------- */

export function createContext({
  org, site, path, liveOrigin, utm = true, campaign = '',
}) {
  const pageUrl = new URL(path, liveOrigin).href;
  return {
    org,
    site,
    path,
    liveOrigin,
    pageUrl,
    utm,
    campaign: campaign || path.split('/').filter(Boolean).pop() || 'email',
    report: {
      blocks: [], dropped: [], generic: [], images: 0, links: 0, missingAlt: 0, unsafeLinks: 0,
    },
  };
}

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
  const url = new URL(src, ctx.pageUrl);
  // media bus images are content-addressed and public on the live host
  const live = new URL(url.pathname, ctx.liveOrigin);
  if (/\/media_[0-9a-f]+\.(jpe?g|png|gif|webp)$/i.test(url.pathname)) {
    const fmt = /\.png$/i.test(url.pathname) ? 'png' : 'jpg';
    live.search = `?width=${Math.min(1200, width * 2)}&format=${fmt}&optimize=medium`;
    return live.href;
  }
  return url.protocol === 'https:' ? url.href : null;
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

function inline(node, ctx) {
  return tidySpaces(inlineRaw(node, ctx));
}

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
        out += `<a href="${escapeAttr(href)}" target="_blank" style="${LINK_STYLE}">${inner}</a>`;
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

const hasText = (el) => !!el && el.textContent.replace(/[\s\u200B]/g, '') !== '';

/* ---------- rows ---------- */

const td = (content, style = '') => `<tr><td style="padding:0 ${PAD}px;${style}">${content}</td></tr>`;
const spacer = (h) => `<tr><td height="${h}" style="height:${h}px;line-height:${h}px;font-size:1px;">&nbsp;</td></tr>`;

const P_STYLE = `margin:0 0 16px;font-family:${SERIF};font-size:16px;line-height:24px;color:${C.text};`;
const H_STYLE = {
  h1: `margin:0 0 16px;font-family:${SERIF};font-size:30px;line-height:36px;font-weight:normal;color:${C.text};`,
  h2: `margin:8px 0 12px;font-family:${SERIF};font-size:22px;line-height:28px;font-weight:normal;color:${C.text};`,
  h3: `margin:8px 0 12px;font-family:${SERIF};font-size:18px;line-height:24px;font-weight:bold;color:${C.text};`,
  h4: `margin:8px 0 8px;font-family:${SERIF};font-size:16px;line-height:22px;font-weight:bold;color:${C.text};`,
};
const LI_STYLE = `margin:0 0 8px;font-family:${SERIF};font-size:15px;line-height:22px;color:${C.text};`;

function imageRow(img, ctx, width = WIDTH) {
  const src = imageUrl(img, ctx, width);
  if (!src) return '';
  ctx.report.images += 1;
  const alt = img.getAttribute('alt') || '';
  if (!alt) ctx.report.missingAlt += 1;
  const w = Number(img.getAttribute('width')) || 0;
  const h = Number(img.getAttribute('height')) || 0;
  const height = w && h ? ` height="${Math.round((width * h) / w)}"` : '';
  const pad = width === WIDTH ? '0' : `0 ${PAD}px`;
  return `<tr><td style="padding:${pad};"><img src="${escapeAttr(src)}" width="${width}"${height} alt="${escapeAttr(alt)}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;outline:none;text-decoration:none;"></td></tr>`;
}

function defaultContent(el, ctx) {
  const tag = el.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) {
    if (!hasText(el)) return '';
    const level = Math.min(4, Number(tag[1]));
    return td(`<h${level} style="${H_STYLE[`h${level}`]}">${inline(el, ctx)}</h${level}>`);
  }
  if (tag === 'p') {
    const img = el.querySelector('img');
    if (img && !hasText(el)) return imageRow(img, ctx, INNER);
    if (!hasText(el)) return '';
    return td(`<p style="${P_STYLE}">${inline(el, ctx)}</p>`);
  }
  if (tag === 'ul' || tag === 'ol') {
    const items = [...el.children].filter((li) => li.tagName === 'LI')
      .map((li) => `<li style="${LI_STYLE}">${inline(li, ctx)}</li>`).join('');
    return td(`<${tag} style="margin:0 0 16px;padding:0 0 0 24px;">${items}</${tag}>`);
  }
  if (tag === 'picture' || tag === 'img') {
    const img = tag === 'img' ? el : el.querySelector('img');
    return img ? imageRow(img, ctx, INNER) : '';
  }
  if (tag === 'hr') return td(`<div style="border-top:1px solid ${C.border};height:1px;line-height:1px;font-size:1px;margin:8px 0 24px;">&nbsp;</div>`);
  if (tag === 'blockquote') return quoteRow(inline(el, ctx), '', '');
  if (hasText(el)) return td(`<p style="${P_STYLE}">${inline(el, ctx)}</p>`);
  return '';
}

/* ---------- blocks ---------- */

const rows = (block) => [...block.children];
const cells = (row) => [...row.children];

function quoteRow(quote, name, role) {
  const by = [name && `<strong style="font-weight:bold;">${name}</strong>`, role].filter(Boolean).join('<br>');
  return td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="4" style="width:4px;background:${C.mulberry};font-size:1px;">&nbsp;</td>
<td style="padding:4px 0 4px 20px;">
<p style="margin:0 0 12px;font-family:${SERIF};font-size:19px;line-height:28px;font-style:italic;color:${C.purple};">&#8220;${quote}&#8221;</p>
${by ? `<p style="margin:0;font-family:${SANS};font-size:14px;line-height:20px;color:${C.text};">${by}</p>` : ''}
</td></tr></table>`, 'padding-bottom:24px;');
}

function cardGrid(items, cols = 2) {
  const gap = 12;
  const w = Math.floor((INNER - gap * (cols - 1)) / cols);
  let html = '';
  for (let i = 0; i < items.length; i += cols) {
    const row = items.slice(i, i + cols);
    while (row.length < cols) row.push('');
    html += `<tr>${row.map((c, j) => `<td width="${w}" valign="top" style="width:${w}px;${c ? `background:${C.surface};` : ''}padding:16px;">${c}</td>${j < cols - 1 ? `<td width="${gap}" style="width:${gap}px;font-size:1px;">&nbsp;</td>` : ''}`).join('')}</tr>`;
    if (i + cols < items.length) html += `<tr><td colspan="${cols * 2 - 1}" height="${gap}" style="height:${gap}px;font-size:1px;line-height:${gap}px;">&nbsp;</td></tr>`;
  }
  return td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${html}</table>`, 'padding-bottom:24px;');
}

const small = (s, color = C.muted) => `<p style="margin:0 0 4px;font-family:${SANS};font-size:13px;line-height:18px;color:${color};">${s}</p>`;
const big = (s, color = C.mulberry) => `<p style="margin:0 0 4px;font-family:${SERIF};font-size:26px;line-height:32px;color:${color};">${s}</p>`;

const BLOCKS = {
  'article-hero': (block, ctx) => {
    const img = block.querySelector('img');
    const h = block.querySelector('h1, h2');
    return (img ? imageRow(img, ctx) + spacer(24) : '')
      + (h ? td(`<h1 style="${H_STYLE.h1}">${inline(h, ctx)}</h1>`) : '');
  },
  'article-date': (block, ctx) => {
    const [label, value] = cells(rows(block)[0] || block);
    const text = [label, value].filter(hasText).map((c) => inline(c, ctx)).join(' &middot; ');
    return td(`<p style="margin:0 0 24px;font-family:${SANS};font-size:12px;line-height:16px;letter-spacing:1px;text-transform:uppercase;color:${C.muted};">${text}</p>`);
  },
  quote: (block, ctx) => {
    const [q, n, r] = rows(block).map((row) => (row.firstElementChild ? inline(row.firstElementChild, ctx) : ''));
    return quoteRow(q || '', n || '', r || '');
  },
  'stat-grid': (block, ctx) => cardGrid(rows(block).map((row) => {
    const [label, value, note] = cells(row);
    return small(inline(label, ctx)) + big(inline(value, ctx)) + (hasText(note) ? small(inline(note, ctx)) : '');
  })),
  'therapy-cards': (block, ctx) => cardGrid(rows(block).map((row) => {
    const [name, change, value, note] = cells(row);
    return `<p style="margin:0 0 6px;font-family:${SERIF};font-size:16px;line-height:22px;font-weight:bold;color:${C.text};">${inline(name, ctx)}</p>${big(`${inline(value, ctx)} <span style="font-size:15px;color:${C.text};">${inline(change, ctx)}</span>`)}${hasText(note) ? small(inline(note, ctx)) : ''}`;
  })),
  'pipeline-cards': (block, ctx) => cardGrid(rows(block).map((row) => {
    const [value, label] = cells(row);
    return big(inline(value, ctx)) + small(inline(label, ctx), C.text);
  })),
  guidance: (block, ctx) => {
    const [label, text] = cells(rows(block)[0]);
    return td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${C.surface};border-left:4px solid ${C.mulberry};padding:16px 20px;">
<p style="margin:0 0 8px;font-family:${SANS};font-size:12px;line-height:16px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${C.mulberry};">${inline(label, ctx)}</p>
<p style="margin:0;font-family:${SERIF};font-size:15px;line-height:22px;color:${C.text};">${inline(text, ctx)}</p></td></tr></table>`, 'padding-bottom:24px;');
  },
  'results-downloads': (block, ctx) => {
    const items = rows(block).map((row) => {
      const cell = row.firstElementChild;
      const h = cell?.querySelector('h1, h2, h3, h4');
      const links = [...(cell?.querySelectorAll('a') || [])];
      const title = h ? `<p style="margin:0 0 4px;font-family:${SERIF};font-size:16px;line-height:22px;font-weight:bold;color:${C.text};">${inline(h, ctx)}</p>` : '';
      const body = links.map((a) => {
        const wrap = document.createElement('span');
        wrap.append(a.cloneNode(true));
        return `<p style="margin:0 0 4px;font-family:${SERIF};font-size:15px;line-height:22px;">${inline(wrap, ctx)} &rarr;</p>`;
      }).join('');
      return `<tr><td style="padding:12px 0;border-bottom:1px solid ${C.border};">${title}${body}</td></tr>`;
    }).join('');
    return td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${C.border};">${items}</table>`, 'padding-bottom:24px;');
  },
  'fin-table': (block, ctx) => {
    const all = rows(block);
    const headerRows = all.filter((r, i) => i < 2 && cells(r).slice(1).every((c) => !/^[\d(,.\-–]/.test(c.textContent.trim()) || !hasText(c)));
    const body = all.slice(headerRows.length);
    const cols = Math.max(...all.map((r) => cells(r).length));
    const th = (c, i) => `<td align="${i ? 'right' : 'left'}" style="padding:6px 6px;background:${C.mulberry};color:${C.white};font-family:${SANS};font-size:11px;line-height:14px;font-weight:bold;">${hasText(c) ? inline(c, ctx) : '&nbsp;'}</td>`;
    const tdc = (c, i, r) => `<td align="${i ? 'right' : 'left'}" style="padding:6px 6px;border-bottom:1px solid ${C.border};${r % 2 ? `background:${C.surface};` : ''}font-family:${SANS};font-size:12px;line-height:16px;color:${C.text};">${hasText(c) ? inline(c, ctx) : '&nbsp;'}</td>`;
    const pad = (list) => { const l = [...list]; while (l.length < cols) l.push(document.createElement('div')); return l; };
    const head = headerRows.map((r) => `<tr>${pad(cells(r)).map(th).join('')}</tr>`).join('');
    const rowsHtml = body.map((r, ri) => `<tr>${pad(cells(r)).map((c, i) => tdc(c, i, ri)).join('')}</tr>`).join('');
    return td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${head}${rowsHtml}</table>`, 'padding-bottom:24px;');
  },
  cards: (block, ctx) => cardGrid(rows(block).map((row) => cells(row).map((c) => {
    const img = c.querySelector('img');
    if (img) {
      const src = imageUrl(img, ctx, 252);
      if (!src) return '';
      ctx.report.images += 1;
      if (!img.getAttribute('alt')) ctx.report.missingAlt += 1;
      return `<img src="${escapeAttr(src)}" width="252" alt="${escapeAttr(img.getAttribute('alt') || '')}" style="display:block;width:100%;height:auto;border:0;margin:0 0 12px;">`;
    }
    return [...c.children].map((n) => `<p style="margin:0 0 8px;font-family:${SERIF};font-size:15px;line-height:22px;color:${C.text};">${inline(n, ctx)}</p>`).join('') || inline(c, ctx);
  }).join(''))),
};
BLOCKS['hero-feature'] = BLOCKS['article-hero'];
BLOCKS.hero = BLOCKS['article-hero'];

function genericBlock(block, ctx) {
  return rows(block).map((row) => {
    const parts = cells(row).filter(hasText);
    if (!parts.length) {
      const img = row.querySelector('img');
      return img ? imageRow(img, ctx, INNER) : '';
    }
    return td(`<p style="${P_STYLE}">${parts.map((c) => inline(c, ctx)).join(' &middot; ')}</p>`);
  }).join('');
}

function convertBlock(block, ctx) {
  const name = block.classList[0];
  if (DROP_BLOCKS.has(name)) {
    ctx.report.dropped.push(name);
    return '';
  }
  const fn = BLOCKS[name];
  if (fn) {
    ctx.report.blocks.push(name);
    return fn(block, ctx);
  }
  ctx.report.generic.push(name);
  return genericBlock(block, ctx);
}

/* ---------- document ---------- */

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

/**
 * @param {string} plainHtml the page's .plain.html
 * @param {object} ctx from createContext
 * @param {object} options { preheader, logoUrl, logoAlt, mailchimpFooter, title }
 * @returns {{ html: string, report: object, title: string, preheader: string }}
 */
export function convert(plainHtml, ctx, options = {}) {
  const doc = new DOMParser().parseFromString(`<body>${plainHtml}</body>`, 'text/html');
  doc.querySelectorAll('script, style, iframe, object, embed, form, input, button, video, audio, svg, noscript').forEach((n) => n.remove());
  const title = options.title || doc.querySelector('h1')?.textContent.trim() || '';
  const preheader = options.preheader ?? (options.description || firstText(doc));

  const body = [...doc.body.children].map((section) => walkSection(section, ctx)).join('');

  const logo = options.logoUrl ? `<tr><td style="padding:24px ${PAD}px;border-bottom:3px solid ${C.mulberry};"><a href="${escapeAttr(safeHref(options.logoHref || ctx.liveOrigin, ctx))}" target="_blank"><img src="${escapeAttr(options.logoUrl)}" width="160" alt="${escapeAttr(options.logoAlt || 'AstraZeneca')}" style="display:block;width:160px;height:auto;border:0;"></a></td></tr>` : '';
  const viewOnline = `<tr><td style="padding:12px ${PAD}px 0;"><p style="margin:0;font-family:${SANS};font-size:12px;line-height:16px;color:${C.muted};text-align:right;"><a href="${escapeAttr(safeHref(ctx.pageUrl, ctx))}" target="_blank" style="color:${C.muted};text-decoration:underline;">View online</a></p></td></tr>`;
  const cta = `<tr><td style="padding:8px ${PAD}px 32px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border:1px solid ${C.text};padding:12px 24px;"><a href="${escapeAttr(safeHref(ctx.pageUrl, ctx))}" target="_blank" style="font-family:${SERIF};font-size:15px;line-height:20px;font-style:italic;font-weight:bold;color:${C.text};text-decoration:none;">Read the full press release &rarr;</a></td></tr></table></td></tr>`;
  // Mailchimp requires an unsubscribe link and the audience's postal address in every
  // campaign; these merge tags are the only *|...|* the output contains on purpose.
  const footer = options.mailchimpFooter !== false ? `<tr><td style="padding:24px ${PAD}px;background:#1b1b1b;">
<p style="margin:0 0 8px;font-family:${SANS};font-size:12px;line-height:18px;color:#cfd5d4;">You are receiving this email because you subscribed to AstraZeneca media updates.</p>
<p style="margin:0 0 8px;font-family:${SANS};font-size:12px;line-height:18px;color:#cfd5d4;">*|LIST:ADDRESSLINE|*</p>
<p style="margin:0;font-family:${SANS};font-size:12px;line-height:18px;color:#cfd5d4;"><a href="*|UNSUB|*" style="color:#ffffff;text-decoration:underline;">Unsubscribe</a> &middot; <a href="*|UPDATE_PROFILE|*" style="color:#ffffff;text-decoration:underline;">Update preferences</a></p>
</td></tr>` : '';
  // the inbox preview line; hidden in the body
  const preheaderHtml = preheader ? `<div style="display:none;font-size:1px;color:#ffffff;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeText(preheader)}</div>` : '';

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeText(title)}</title>
</head>
<body style="margin:0;padding:0;background:${C.surface};">
${preheaderHtml}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.surface};">
<tr><td align="center" style="padding:24px 8px;">
<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${WIDTH}px;background:${C.white};">
${viewOnline}
${logo}
${spacer(24)}
${body}
${cta}
${footer}
</table>
</td></tr>
</table>
</body>
</html>
`;
  return {
    html: asciiOnly(html), report: ctx.report, title, preheader,
  };
}
