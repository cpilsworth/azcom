/* eslint-disable */
var CustomImportScript = (() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // tools/importer/import-press-releases-listing.js
  var import_press_releases_listing_exports = {};
  __export(import_press_releases_listing_exports, {
    default: () => import_press_releases_listing_default
  });

  // tools/importer/parsers/press-release-list.js
  function parse(element, { document }) {
    const clean = (text) => (text || "").replace(/\s+/g, " ").trim();
    const labelEl = element.querySelector(".az-filter-items__results-label");
    const heading = clean(labelEl && labelEl.textContent) || "Latest";
    const tags = [];
    element.querySelectorAll(".az-filter-items__header-recommended .az-filter-items__filters-item").forEach((btn) => {
      const tag = clean(btn.textContent);
      if (tag && !tags.includes(tag)) tags.push(tag);
    });
    const cells = [
      ["Heading", heading],
      ["Source", "/media-centre/press-releases/query-index.json"],
      ["Limit", "10"],
      ["Load more", "10"]
    ];
    if (tags.length) cells.push(["Filters", tags.join(", ")]);
    const block = WebImporter.Blocks.createBlock(document, { name: "press-release-list", cells });
    element.replaceWith(block);
  }

  // tools/importer/parsers/hero-panel.js
  function parse2(element, { document }) {
    const cells = [];
    const img = element.querySelector(":scope > img") || element.querySelector(":scope > picture img");
    let src = img ? img.getAttribute("src") : "";
    const alt = img ? img.getAttribute("alt") || "" : "";
    if (!src) {
      const style = element.getAttribute("style") || "";
      const m = style.match(/background-image\s*:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/i);
      if (m) src = m[1];
    }
    if (!src) {
      const dataAttr = [...element.attributes].find(
        (attr) => /^data-/.test(attr.name) && /\.(jpe?g|png|webp|gif|avif)(\?|\/|$)/i.test(attr.value)
      );
      if (dataAttr) src = dataAttr.value.trim();
    }
    if (src) {
      const image = document.createElement("img");
      image.src = src;
      image.alt = alt;
      cells.push([image]);
    }
    const content = [];
    const titleEl = element.querySelector(".image-panel-feature__title");
    if (titleEl) {
      const h2 = document.createElement("h2");
      h2.textContent = titleEl.textContent.replace(/\s+/g, " ").trim();
      content.push(h2);
    }
    const copy = element.querySelector(".image-panel-feature__copy");
    if (copy) {
      const paras = [...copy.querySelectorAll("p")];
      if (paras.length) {
        content.push(...paras);
      } else if (copy.textContent.trim()) {
        const p = document.createElement("p");
        p.textContent = copy.textContent.trim();
        content.push(p);
      }
    }
    element.querySelectorAll(".image-panel-feature__links a[href]").forEach((link) => {
      const p = document.createElement("p");
      const a = document.createElement("a");
      a.href = link.getAttribute("href");
      a.textContent = link.textContent.replace(/\s+/g, " ").trim();
      p.append(a);
      content.push(p);
    });
    if (content.length) cells.push([content]);
    const block = WebImporter.Blocks.createBlock(document, { name: "hero-panel", cells });
    element.replaceWith(block);
  }

  // tools/importer/parsers/cards-icon-circle.js
  function parse3(element, { document }) {
    const cells = [];
    element.querySelectorAll(".promo-tiles-v2__grid > li").forEach((tile) => {
      const img = tile.querySelector(".promo-tiles-v2__img-wrapper img") || tile.querySelector("img");
      const titleEl = tile.querySelector(".promo-tiles-v2__title");
      const captionEl = tile.querySelector(".promo-tiles-v2__body-copy");
      const linkEl = tile.querySelector("a.promo-tiles-v2__link[href]") || tile.querySelector("a[href]");
      const href = linkEl ? (linkEl.getAttribute("href") || "").trim() : "";
      const realHref = href && !href.startsWith("#") && !/^javascript:/i.test(href) ? href : "";
      const iconCell = [];
      if (img) {
        const image = document.createElement("img");
        image.src = img.getAttribute("src");
        image.alt = img.getAttribute("alt") || "";
        iconCell.push(image);
      }
      const textCell = [];
      const titleText = titleEl ? titleEl.textContent.replace(/\s+/g, " ").trim() : "";
      if (titleText) {
        const h3 = document.createElement("h3");
        if (realHref) {
          const a = document.createElement("a");
          a.href = realHref;
          a.textContent = titleText;
          h3.append(a);
        } else {
          h3.textContent = titleText;
        }
        textCell.push(h3);
      }
      const captionText = captionEl ? captionEl.textContent.replace(/\s+/g, " ").trim() : "";
      if (captionText) {
        const p = document.createElement("p");
        p.textContent = captionText;
        textCell.push(p);
      }
      if (!iconCell.length && !textCell.length) return;
      cells.push([iconCell.length ? iconCell : "", textCell.length ? textCell : ""]);
    });
    const block = WebImporter.Blocks.createBlock(document, { name: "cards-icon-circle", cells });
    element.replaceWith(block);
  }

  // tools/importer/transformers/astrazeneca-cleanup.js
  var BEFORE_SELECTORS = [
    // tracking / tag manager placeholders
    "#udo-object-server",
    "#udo-object",
    // skip links
    "ul#skip-shortcuts",
    "ul.shortcuts",
    // header / navigation
    "div.nav.mainnav",
    "nav#navigation",
    // footer
    "div.footer-component",
    "footer#footer",
    // modals (sign-up popup, link confirmation, historic confirmation, generic)
    "section.modal-window",
    ".js-modal-window--signup",
    '[class*="modal-"]',
    // cookie banner (Cookie Reports / wscr)
    "#CookieReportsPanel",
    "#CookieReportsOverlay",
    "#CookieReportsBannerAZ",
    '[id^="CookieReports"]',
    '[class*="wscr"]',
    '[class*="CookieReports"]',
    // recaptcha widgets
    ".grecaptcha-badge",
    ".g-recaptcha",
    // layout spacers (their <hr> would create bogus section breaks)
    "div.spacer.section",
    'hr[class*="spacer"]'
  ];
  var AFTER_SELECTORS = [
    "script",
    "style",
    "noscript",
    "link",
    "iframe",
    "object",
    "embed"
  ];
  function removeAll(root, selectors) {
    selectors.forEach((sel) => {
      root.querySelectorAll(sel).forEach((el) => el.remove());
    });
  }
  var SOURCE_ORIGIN = "https://www.astrazeneca.com";
  var MIGRATED_PREFIXES = ["/media-centre/press-releases"];
  function rewriteLinks(root) {
    root.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) return;
      let u;
      try {
        u = new URL(href, SOURCE_ORIGIN);
      } catch (e) {
        return;
      }
      if (u.hostname !== "www.astrazeneca.com" && !href.startsWith("/")) return;
      let path = u.pathname.replace(/^\/content\/astraz(?=\/|\.html$)/, "");
      if (path === ".html" || path === "" || path === "/index.html") path = "/";
      const migrated = MIGRATED_PREFIXES.some((p) => path === p || path === `${p}.html` || path.startsWith(`${p}/`));
      if (path === "/") {
        a.setAttribute("href", "/");
      } else if (migrated) {
        a.setAttribute("href", `${path.replace(/\.html$/, "")}${u.search}${u.hash}`);
      } else {
        a.setAttribute("href", `${SOURCE_ORIGIN}${path}${u.search}${u.hash}`);
      }
    });
  }
  function isEmptyElement(el) {
    if (el.querySelector("img, picture, video, table, hr, a[href]")) return false;
    return el.textContent.replace(/ /g, " ").trim() === "";
  }
  function transform(hookName, element, payload) {
    if (hookName === "beforeTransform") {
      removeAll(element, BEFORE_SELECTORS);
      removeAll(element, ["script", "style", "noscript", "iframe"]);
      element.querySelectorAll('a[href="tel:"]').forEach((a) => {
        if (!a.textContent.trim()) a.remove();
      });
      element.querySelectorAll("p.hero-header__title-contact").forEach((p) => {
        if (!p.textContent.replace(/ /g, " ").trim()) p.remove();
      });
    }
    if (hookName === "afterTransform") {
      removeAll(element, AFTER_SELECTORS);
      rewriteLinks(element);
      element.querySelectorAll("*").forEach((el) => {
        [...el.attributes].forEach((attr) => {
          const n = attr.name;
          if (n.startsWith("data-") && n !== "data-excat-section-id") el.removeAttribute(n);
          else if (n.startsWith("on")) el.removeAttribute(n);
          else if (n === "style" || n === "aria-hidden" || n === "tabindex") el.removeAttribute(n);
        });
      });
      const root = element.querySelector("body") || element;
      [...root.children].forEach((child) => {
        if (child.tagName === "DIV" && isEmptyElement(child)) child.remove();
      });
    }
  }

  // tools/importer/transformers/astrazeneca-sections.js
  var MARKER_ATTR = "data-excat-section-id";
  function findSectionElement(root, section) {
    const selectors = Array.isArray(section.selector) ? section.selector : [section.selector];
    for (let i = 0; i < selectors.length; i += 1) {
      const sel = selectors[i];
      if (!sel) continue;
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch (e) {
      }
    }
    return null;
  }
  function transform2(hookName, element, payload) {
    const template = payload && payload.template;
    const sections = template && Array.isArray(template.sections) ? template.sections : [];
    if (sections.length < 2) return;
    const document = element.ownerDocument || payload.document;
    if (hookName === "beforeTransform") {
      for (let i = sections.length - 1; i >= 0; i -= 1) {
        const section = sections[i];
        const el = findSectionElement(element, section);
        if (!el || !el.parentNode) continue;
        if (i > 0) {
          const hr = document.createElement("hr");
          if (section.style) hr.setAttribute(MARKER_ATTR, section.id);
          el.parentNode.insertBefore(hr, el);
        } else if (section.style) {
          const hr = document.createElement("hr");
          hr.setAttribute(MARKER_ATTR, section.id);
          el.parentNode.insertBefore(hr, el);
        }
      }
    }
    if (hookName === "afterTransform") {
      for (let i = sections.length - 1; i >= 0; i -= 1) {
        const section = sections[i];
        const marker = element.querySelector(`hr[${MARKER_ATTR}="${section.id}"]`);
        if (section.style) {
          const metadata = WebImporter.Blocks.createBlock(document, {
            name: "Section Metadata",
            cells: { style: section.style }
          });
          const el = findSectionElement(element, section);
          if (el && el.parentNode) {
            el.after(metadata);
          } else if (marker) {
            marker.after(metadata);
          }
        }
        if (marker) {
          if (i === 0) marker.remove();
          else marker.removeAttribute(MARKER_ATTR);
        }
      }
    }
  }

  // tools/importer/import-press-releases-listing.js
  var PAGE_TEMPLATE = {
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
  var parsers = {
    "press-release-list": parse,
    "hero-panel": parse2,
    "cards-icon-circle": parse3
  };
  var sectionTransformers = [transform2];
  var fragmentTransformers = [];
  var lateTransformers = [...sectionTransformers, ...fragmentTransformers];
  var correctionTransformers = [];
  var transformers = [transform, ...lateTransformers, ...correctionTransformers];
  var earlyTransformers = transformers.filter((fn) => !lateTransformers.includes(fn));
  var CATALOG = Boolean(PAGE_TEMPLATE.pageCleanup || PAGE_TEMPLATE.blocks.some((b) => b.pageInstances));
  function executeTransformers(hookName, element, payload, list = transformers) {
    var _a, _b;
    const enhancedPayload = __spreadProps(__spreadValues({}, payload), { template: ((_b = (_a = payload.params) == null ? void 0 : _a.targets) == null ? void 0 : _b.template) || PAGE_TEMPLATE });
    list.forEach((fn) => {
      try {
        fn(hookName, element, enhancedPayload);
      } catch (e) {
        console.error(`Transformer failed at ${hookName}:`, e);
      }
    });
  }
  function findBlocksOnPage(document, template, url) {
    const pageBlocks = [];
    const pageKey = (u) => {
      try {
        const { origin, pathname } = new URL(u);
        return `${origin}${pathname.replace(/\/$/, "")}`;
      } catch (e) {
        return u;
      }
    };
    const key = pageKey(url);
    const claim = (blockDef, selector) => {
      let matches = [];
      try {
        matches = document.querySelectorAll(selector);
      } catch (e) {
        return;
      }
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
    executeTransformers("beforeTransform", document.body, payload, earlyTransformers);
    const blocks = findBlocksOnPage(document, PAGE_TEMPLATE, params.originalURL).map(({ name, selector, element }, i) => {
      element.setAttribute("data-excat-block", String(i));
      return { name, selector };
    });
    const sections = (PAGE_TEMPLATE.sections || []).map((section, i) => {
      const target = (section.selector || []).map((s) => {
        try {
          return document.querySelector(s);
        } catch (e) {
          return null;
        }
      }).find(Boolean);
      if (!target) return section;
      target.setAttribute("data-excat-section", String(i));
      return __spreadProps(__spreadValues({}, section), { selector: [`[data-excat-section="${i}"]`] });
    });
    params.targets = { blocks, template: __spreadProps(__spreadValues({}, PAGE_TEMPLATE), { sections }) };
  }
  var import_press_releases_listing_default = {
    preprocess: (payload) => {
      if (CATALOG) markPageTargets(payload);
    },
    transform: (payload) => {
      const { document, url, params } = payload;
      const main = document.body;
      params.fragments = [];
      if (!params.targets) markPageTargets(payload);
      const pageBlocks = params.targets.blocks.map((block, i) => __spreadProps(__spreadValues({}, block), { element: document.querySelector(`[data-excat-block="${i}"]`) })).filter((block) => block.element);
      executeTransformers("beforeTransform", main, __spreadProps(__spreadValues({}, payload), { pageBlocks }), lateTransformers);
      pageBlocks.forEach((block) => {
        if (!main.contains(block.element)) return;
        const parser = parsers[block.name];
        if (!parser) return;
        try {
          parser(block.element, { document, url, params });
        } catch (e) {
          console.error(`Failed to parse ${block.name} (${block.selector}):`, e);
        }
      });
      executeTransformers("afterTransform", main, payload);
      main.appendChild(document.createElement("hr"));
      WebImporter.rules.createMetadata(main, document);
      WebImporter.rules.transformBackgroundImages(main, document);
      WebImporter.rules.adjustImageUrls(main, url, params.originalURL);
      params.fragments.forEach(({ element }) => {
        executeTransformers("afterTransform", element, payload, earlyTransformers);
        WebImporter.rules.transformBackgroundImages(element, document);
        WebImporter.rules.adjustImageUrls(element, url, params.originalURL);
      });
      const rawPath = new URL(params.originalURL).pathname.replace(/\/$/, "").replace(/\.html?$/, "");
      const path = WebImporter.FileUtils.sanitizePath(rawPath === "" ? "/index" : rawPath);
      return [{
        element: main,
        path,
        report: { title: document.title, template: PAGE_TEMPLATE.name, blocks: pageBlocks.map((b) => b.name) }
      }, ...params.fragments];
    }
  };
  return __toCommonJS(import_press_releases_listing_exports);
})();
