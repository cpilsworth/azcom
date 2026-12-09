/* eslint-disable */
/* global WebImporter */

/**
 * AstraZeneca cleanup transformer.
 * Removes non-authorable chrome (nav, footer, cookie banner, modals, tracking, spacers)
 * captured in migration-work/cleaned.html for www.astrazeneca.com.
 */

const BEFORE_SELECTORS = [
  // tracking / tag manager placeholders
  '#udo-object-server',
  '#udo-object',
  // skip links
  'ul#skip-shortcuts',
  'ul.shortcuts',
  // header / navigation
  'div.nav.mainnav',
  'nav#navigation',
  // footer
  'div.footer-component',
  'footer#footer',
  // modals (sign-up popup, link confirmation, historic confirmation, generic)
  'section.modal-window',
  '.js-modal-window--signup',
  '[class*="modal-"]',
  // cookie banner (Cookie Reports / wscr)
  '#CookieReportsPanel',
  '#CookieReportsOverlay',
  '#CookieReportsBannerAZ',
  '[id^="CookieReports"]',
  '[class*="wscr"]',
  '[class*="CookieReports"]',
  // recaptcha widgets
  '.grecaptcha-badge',
  '.g-recaptcha',
  // layout spacers (their <hr> would create bogus section breaks)
  'div.spacer.section',
  'hr[class*="spacer"]',
];

const AFTER_SELECTORS = [
  'script',
  'style',
  'noscript',
  'link',
  'iframe',
  'object',
  'embed',
];

function removeAll(root, selectors) {
  selectors.forEach((sel) => {
    root.querySelectorAll(sel).forEach((el) => el.remove());
  });
}

const SOURCE_ORIGIN = 'https://www.astrazeneca.com';
// Paths that are migrated to this site; other same-site links stay on the source site,
// matching the convention used by the nav, footer and already-migrated press releases.
const MIGRATED_PREFIXES = ['/media-centre/press-releases'];

function rewriteLinks(root) {
  root.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript):/i.test(href)) return;
    let u;
    try { u = new URL(href, SOURCE_ORIGIN); } catch (e) { return; }
    if (u.hostname !== 'www.astrazeneca.com' && !href.startsWith('/')) return;
    // AEM content paths: /content/astraz/foo.html -> /foo.html, /content/astraz.html -> /
    let path = u.pathname.replace(/^\/content\/astraz(?=\/|\.html$)/, '');
    if (path === '.html' || path === '' || path === '/index.html') path = '/';
    const migrated = MIGRATED_PREFIXES.some((p) => path === p || path === `${p}.html` || path.startsWith(`${p}/`));
    if (path === '/') {
      a.setAttribute('href', '/');
    } else if (migrated) {
      a.setAttribute('href', `${path.replace(/\.html$/, '')}${u.search}${u.hash}`);
    } else {
      a.setAttribute('href', `${SOURCE_ORIGIN}${path}${u.search}${u.hash}`);
    }
  });
}

function isEmptyElement(el) {
  if (el.querySelector('img, picture, video, table, hr, a[href]')) return false;
  return el.textContent.replace(/ /g, ' ').trim() === '';
}

export default function transform(hookName, element, payload) {
  if (hookName === 'beforeTransform') {
    removeAll(element, BEFORE_SELECTORS);
    removeAll(element, ['script', 'style', 'noscript', 'iframe']);

    // Empty contact placeholders in the hero title band
    element.querySelectorAll('a[href="tel:"]').forEach((a) => {
      if (!a.textContent.trim()) a.remove();
    });
    element.querySelectorAll('p.hero-header__title-contact').forEach((p) => {
      if (!p.textContent.replace(/ /g, ' ').trim()) p.remove();
    });
  }

  if (hookName === 'afterTransform') {
    removeAll(element, AFTER_SELECTORS);
    rewriteLinks(element);

    // Strip tracking / data attributes
    element.querySelectorAll('*').forEach((el) => {
      [...el.attributes].forEach((attr) => {
        const n = attr.name;
        if (n.startsWith('data-') && n !== 'data-excat-section-id') el.removeAttribute(n);
        else if (n.startsWith('on')) el.removeAttribute(n);
        else if (n === 'style' || n === 'aria-hidden' || n === 'tabindex') el.removeAttribute(n);
      });
    });

    // Remove leftover empty wrapper divs left at body level (cookie/recaptcha remnants)
    const root = element.querySelector('body') || element;
    [...root.children].forEach((child) => {
      if (child.tagName === 'DIV' && isEmptyElement(child)) child.remove();
    });
  }
}
