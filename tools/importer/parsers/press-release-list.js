/* eslint-disable */
/* global WebImporter */

/**
 * Parser for press-release-list.
 * The list is rendered at runtime from a query index, so this parser emits
 * key | value configuration rows only and never copies the source's list items.
 * Source: .az-filter-items--pressReleases (astrazeneca.com press releases listing).
 */
export default function parse(element, { document }) {
  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim();

  // Heading: the source's results label ("Latest"), else default.
  const labelEl = element.querySelector('.az-filter-items__results-label');
  const heading = clean(labelEl && labelEl.textContent) || 'Latest';

  // Filters: the recommended tag pills, in document order, de-duplicated.
  const tags = [];
  element
    .querySelectorAll('.az-filter-items__header-recommended .az-filter-items__filters-item')
    .forEach((btn) => {
      const tag = clean(btn.textContent);
      if (tag && !tags.includes(tag)) tags.push(tag);
    });

  const cells = [
    ['Heading', heading],
    ['Source', '/media-centre/press-releases/query-index.json'],
    ['Limit', '10'],
    ['Load more', '10'],
  ];
  if (tags.length) cells.push(['Filters', tags.join(', ')]);

  const block = WebImporter.Blocks.createBlock(document, { name: 'press-release-list', cells });
  element.replaceWith(block);
}
