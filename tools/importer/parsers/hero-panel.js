/* eslint-disable */
/* global WebImporter */

/**
 * Parser for hero-panel.
 * Source: section.image-panel-feature (background image + title, copy, CTA links).
 * Output: row 1 = background image, row 2 = title, copy and CTA(s).
 */
export default function parse(element, { document }) {
  const cells = [];

  // Background image: direct child img of the section.
  // Live markup sets it as an inline background-image (or data-* responsive attrs) on the section;
  // the cleaned capture may expose it as a direct child img.
  const img = element.querySelector(':scope > img') || element.querySelector(':scope > picture img');
  let src = img ? img.getAttribute('src') : '';
  const alt = img ? img.getAttribute('alt') || '' : '';
  if (!src) {
    const style = element.getAttribute('style') || '';
    const m = style.match(/background-image\s*:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/i);
    if (m) src = m[1];
  }
  if (!src) {
    const dataAttr = [...element.attributes].find(
      (attr) => /^data-/.test(attr.name) && /\.(jpe?g|png|webp|gif|avif)(\?|\/|$)/i.test(attr.value),
    );
    if (dataAttr) src = dataAttr.value.trim();
  }
  if (src) {
    const image = document.createElement('img');
    image.src = src;
    image.alt = alt;
    cells.push([image]);
  }

  const content = [];
  const titleEl = element.querySelector('.image-panel-feature__title');
  if (titleEl) {
    const h2 = document.createElement('h2');
    h2.textContent = titleEl.textContent.replace(/\s+/g, ' ').trim();
    content.push(h2);
  }

  const copy = element.querySelector('.image-panel-feature__copy');
  if (copy) {
    const paras = [...copy.querySelectorAll('p')];
    if (paras.length) {
      content.push(...paras);
    } else if (copy.textContent.trim()) {
      const p = document.createElement('p');
      p.textContent = copy.textContent.trim();
      content.push(p);
    }
  }

  element.querySelectorAll('.image-panel-feature__links a[href]').forEach((link) => {
    const p = document.createElement('p');
    const a = document.createElement('a');
    a.href = link.getAttribute('href');
    a.textContent = link.textContent.replace(/\s+/g, ' ').trim();
    p.append(a);
    content.push(p);
  });

  if (content.length) cells.push([content]);

  const block = WebImporter.Blocks.createBlock(document, { name: 'hero-panel', cells });
  element.replaceWith(block);
}
