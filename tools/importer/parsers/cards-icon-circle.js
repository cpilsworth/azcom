/* eslint-disable */
/* global WebImporter */

/**
 * Parser for cards-icon-circle.
 * Source: .promo-tiles-v2 (li tiles with icon, h3 title, caption).
 * Output: one row per tile -> [icon | title (+ link) + caption].
 * Tiles whose source link is only an in-page modal trigger (href="#...", e.g. Subscribe)
 * keep their icon/title/caption with the title left unlinked.
 */
export default function parse(element, { document }) {
  const cells = [];

  element.querySelectorAll('.promo-tiles-v2__grid > li').forEach((tile) => {
    const img = tile.querySelector('.promo-tiles-v2__img-wrapper img') || tile.querySelector('img');
    const titleEl = tile.querySelector('.promo-tiles-v2__title');
    const captionEl = tile.querySelector('.promo-tiles-v2__body-copy');
    const linkEl = tile.querySelector('a.promo-tiles-v2__link[href]') || tile.querySelector('a[href]');
    const href = linkEl ? (linkEl.getAttribute('href') || '').trim() : '';
    const realHref = href && !href.startsWith('#') && !/^javascript:/i.test(href) ? href : '';

    const iconCell = [];
    if (img) {
      const image = document.createElement('img');
      image.src = img.getAttribute('src');
      image.alt = img.getAttribute('alt') || '';
      iconCell.push(image);
    }

    const textCell = [];
    const titleText = titleEl ? titleEl.textContent.replace(/\s+/g, ' ').trim() : '';
    if (titleText) {
      const h3 = document.createElement('h3');
      if (realHref) {
        const a = document.createElement('a');
        a.href = realHref;
        a.textContent = titleText;
        h3.append(a);
      } else {
        h3.textContent = titleText;
      }
      textCell.push(h3);
    }
    const captionText = captionEl ? captionEl.textContent.replace(/\s+/g, ' ').trim() : '';
    if (captionText) {
      const p = document.createElement('p');
      p.textContent = captionText;
      textCell.push(p);
    }

    if (!iconCell.length && !textCell.length) return;
    cells.push([iconCell.length ? iconCell : '', textCell.length ? textCell : '']);
  });

  const block = WebImporter.Blocks.createBlock(document, { name: 'cards-icon-circle', cells });
  element.replaceWith(block);
}
