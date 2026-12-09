import { createOptimizedPicture } from '../../scripts/aem.js';

function optimize(block) {
  block.querySelectorAll('picture > img').forEach((img) => {
    const url = new URL(img.src, window.location.href);
    if (url.origin !== window.location.origin || /\.svg$/i.test(url.pathname)) return;
    img.closest('picture').replaceWith(createOptimizedPicture(img.src, img.alt, true, [{ media: '(min-width: 900px)', width: '2000' }, { width: '900' }]));
  });
}

export default function decorate(block) {
  // first picture anywhere in the block is the background; everything else is panel content
  const picture = block.querySelector('picture');
  const media = document.createElement('div');
  media.className = 'hero-panel-media';
  if (picture) {
    const holder = picture.closest('p');
    media.append(picture);
    if (holder && !holder.textContent.trim() && !holder.children.length) holder.remove();
  }

  const panel = document.createElement('div');
  panel.className = 'hero-panel-content';
  [...block.querySelectorAll(':scope > div > div')].forEach((cell) => {
    while (cell.firstChild) panel.append(cell.firstChild);
  });
  [...panel.childNodes].forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE && !n.textContent.trim()) n.remove();
  });

  panel.querySelectorAll('a').forEach((a) => {
    const p = a.closest('p');
    if (p && p.textContent.trim() === a.textContent.trim()) {
      p.classList.add('button-container');
      a.classList.add('button');
    }
  });

  const parts = [picture ? media : null, panel.childNodes.length ? panel : null];
  block.replaceChildren(...parts.filter(Boolean));
  if (!picture) block.classList.add('no-image');
  optimize(block);
}
