import { createOptimizedPicture } from '../../scripts/aem.js';

export default function decorate(block) {
  const ul = document.createElement('ul');
  [...block.children].forEach((row) => {
    const li = document.createElement('li');
    li.className = 'cards-icon-circle-card';
    const cells = [...row.children];
    const icon = document.createElement('div');
    icon.className = 'cards-icon-circle-icon';
    const body = document.createElement('div');
    body.className = 'cards-icon-circle-body';

    cells.forEach((cell) => {
      const pic = cell.querySelector('picture');
      const onlyImage = pic && !cell.textContent.trim();
      if (onlyImage && !icon.children.length) {
        icon.append(...cell.childNodes);
      } else {
        // image + text in one cell: lift the first picture out as the icon
        if (pic && !icon.children.length) {
          const holder = pic.closest('p');
          icon.append(pic);
          if (holder && !holder.textContent.trim() && !holder.children.length) holder.remove();
        }
        body.append(...cell.childNodes);
      }
    });
    if (!icon.children.length && !body.textContent.trim()) return;

    // whole tile follows the first link (title link) when present
    const link = body.querySelector('a[href]');
    if (link && icon.children.length && !icon.querySelector('a')) {
      const a = document.createElement('a');
      a.href = link.href;
      a.tabIndex = -1;
      a.setAttribute('aria-hidden', 'true');
      a.append(...icon.childNodes);
      icon.append(a);
    }

    if (icon.children.length) li.append(icon);
    if (body.childNodes.length) li.append(body);
    ul.append(li);
  });

  ul.querySelectorAll('picture > img').forEach((img) => {
    const url = new URL(img.src, window.location.href);
    if (url.origin !== window.location.origin || /\.svg$/i.test(url.pathname)) return;
    img.closest('picture').replaceWith(createOptimizedPicture(img.src, img.alt, false, [{ width: '240' }]));
  });
  block.replaceChildren(ul);
}
