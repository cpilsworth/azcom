/* eslint-disable */
/* global WebImporter */

import pressReleaseListParser from "./parsers/press-release-list.js";
import heroPanelParser from "./parsers/hero-panel.js";
import cardsIconCircleParser from "./parsers/cards-icon-circle.js";
import cleanupTransformer from "./transformers/astrazeneca-cleanup.js";
import sectionsTransformer from "./transformers/astrazeneca-sections.js";

const PAGE_TEMPLATE = {
  "name": "press-releases-listing",
  "urls": [
    "https://www.astrazeneca.com/media-centre/press-releases.html"
  ],
  "representativeUrl": "https://www.astrazeneca.com/media-centre/press-releases.html",
  "description": "Press releases listing page: hero/intro, latest press releases (dynamic from index), filters and links",
  "blocks": [
    {
      "name": "press-release-list",
      "instances": [
        ".az-filter-items--pressReleases",
        ".filterNew .az-filter-items"
      ]
    },
    {
      "name": "hero-panel",
      "instances": [
        ".image-panel-feature"
      ]
    },
    {
      "name": "cards-icon-circle",
      "instances": [
        ".promo-tiles-v2",
        ".promoTilesV2 .promo-tiles-v2"
      ]
    }
  ],
  "urlPattern": "/media-centre/press-releases.html",
  "sections": [
    {
      "id": "section-1",
      "name": "Page title band",
      "selector": [
        "#main > div.container",
        ".container:has(.h1Header)"
      ],
      "style": "purple",
      "blocks": [],
      "defaultContent": [
        ".title.h1Header h1",
        ".container .rich-text a"
      ]
    },
    {
      "id": "section-2",
      "name": "Breadcrumb and latest press releases",
      "selector": [
        "#main > div.par.parsys > div.text.parbase.section",
        "#main .filterNew.parbase.section"
      ],
      "style": null,
      "blocks": [
        "press-release-list"
      ],
      "defaultContent": [
        "#main > div.par.parsys > div.text.parbase.section p"
      ]
    },
    {
      "id": "section-3",
      "name": "Press release archive promo",
      "selector": [
        "#main div.contentWrapper.section:has(.image-panel-feature)"
      ],
      "style": null,
      "blocks": [
        "hero-panel"
      ],
      "defaultContent": []
    },
    {
      "id": "section-4",
      "name": "Connect tiles",
      "selector": [
        "#main div.contentWrapper.section:has(.promo-tiles-v2)"
      ],
      "style": null,
      "blocks": [
        "cards-icon-circle"
      ],
      "defaultContent": []
    }
  ]
};

const parsers = {
  "press-release-list": pressReleaseListParser,
  "hero-panel": heroPanelParser,
  "cards-icon-circle": cardsIconCircleParser,
};
// Late transformers change the DOM (section <hr> markers, shared fragments), so their beforeTransform
// runs after block discovery.
const sectionTransformers = [sectionsTransformer];
const fragmentTransformers = [];
const lateTransformers = [...sectionTransformers, ...fragmentTransformers];
// Page corrections ({sitename}-page-corrections.js, when it exists) run last.
const correctionTransformers = [];
const transformers = [cleanupTransformer, ...lateTransformers, ...correctionTransformers];
const earlyTransformers = transformers.filter((fn) => !lateTransformers.includes(fn));
const CATALOG = Boolean(PAGE_TEMPLATE.pageCleanup || PAGE_TEMPLATE.blocks.some((b) => b.pageInstances));

function executeTransformers(hookName, element, payload, list = transformers) {
  const enhancedPayload = { ...payload, template: payload.params?.targets?.template || PAGE_TEMPLATE };
  list.forEach((fn) => {
    try { fn(hookName, element, enhancedPayload); }
    catch (e) { console.error(`Transformer failed at ${hookName}:`, e); }
  });
}

function findBlocksOnPage(document, template, url) {
  const pageBlocks = [];
  const pageKey = (u) => {
    try { const { origin, pathname } = new URL(u); return `${origin}${pathname.replace(/\/$/, '')}`; }
    catch { return u; }
  };
  const key = pageKey(url);
  const claim = (blockDef, selector) => {
    let matches = [];
    try { matches = document.querySelectorAll(selector); } catch { return; }
    matches.forEach((element) => {
      if (pageBlocks.some((b) => b.element === element || b.element.contains(element) || element.contains(b.element))) return;
      pageBlocks.push({ name: blockDef.name, selector, element });
    });
  };
  template.blocks.forEach((blockDef) => {
    const entry = Object.entries(blockDef.pageInstances || {}).find(([u]) => pageKey(u) === key);
    (entry ? entry[1] : []).forEach((selector) => claim(blockDef, selector));
  });
  template.blocks.forEach((blockDef) => (blockDef.instances || []).forEach((selector) => claim(blockDef, selector)));
  return pageBlocks;
}

function markPageTargets(payload) {
  const { document, params } = payload;
  executeTransformers('beforeTransform', document.body, payload, earlyTransformers);
  const blocks = findBlocksOnPage(document, PAGE_TEMPLATE, params.originalURL).map(({ name, selector, element }, i) => {
    element.setAttribute('data-excat-block', String(i));
    return { name, selector };
  });
  const sections = (PAGE_TEMPLATE.sections || []).map((section, i) => {
    const target = (section.selector || []).map((s) => { try { return document.querySelector(s); } catch { return null; } }).find(Boolean);
    if (!target) return section;
    target.setAttribute('data-excat-section', String(i));
    return { ...section, selector: [`[data-excat-section="${i}"]`] };
  });
  params.targets = { blocks, template: { ...PAGE_TEMPLATE, sections } };
}

export default {
  preprocess: (payload) => {
    if (CATALOG) markPageTargets(payload);
  },
  transform: (payload) => {
    const { document, url, params } = payload;
    const main = document.body;
    params.fragments = [];

    if (!params.targets) markPageTargets(payload);
    const pageBlocks = params.targets.blocks
      .map((block, i) => ({ ...block, element: document.querySelector(`[data-excat-block="${i}"]`) }))
      .filter((block) => block.element);
    executeTransformers('beforeTransform', main, { ...payload, pageBlocks }, lateTransformers);

    pageBlocks.forEach((block) => {
      if (!main.contains(block.element)) return;
      const parser = parsers[block.name];
      if (!parser) return;
      try { parser(block.element, { document, url, params }); }
      catch (e) { console.error(`Failed to parse ${block.name} (${block.selector}):`, e); }
    });

    executeTransformers('afterTransform', main, payload);

    main.appendChild(document.createElement('hr'));
    WebImporter.rules.createMetadata(main, document);
    WebImporter.rules.transformBackgroundImages(main, document);
    WebImporter.rules.adjustImageUrls(main, url, params.originalURL);

    params.fragments.forEach(({ element }) => {
      executeTransformers('afterTransform', element, payload, earlyTransformers);
      WebImporter.rules.transformBackgroundImages(element, document);
      WebImporter.rules.adjustImageUrls(element, url, params.originalURL);
    });

    const rawPath = new URL(params.originalURL).pathname
      .replace(/\/$/, '')
      .replace(/\.html?$/, '');
    const path = WebImporter.FileUtils.sanitizePath(rawPath === '' ? '/index' : rawPath);

    return [{
      element: main,
      path,
      report: { title: document.title, template: PAGE_TEMPLATE.name, blocks: pageBlocks.map((b) => b.name) },
    }, ...params.fragments];
  },
};
