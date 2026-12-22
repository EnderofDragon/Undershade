import { CELL, VIEWS } from './gallery';
import type { Viewer } from './viewer';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Connects the button that switches between one view and the gallery. */
export function setUpGallery(viewer: Viewer): void {
  const toggle = element<HTMLButtonElement>('gallery-toggle');
  const frame = element('gallery');
  for (const view of VIEWS) {
    const label = document.createElement('span');
    label.textContent = view.name;
    label.style.left = `${(view.x + CELL.width / 2) * 100}%`;
    label.style.top = `${view.y * 100}%`;
    frame.append(label);
  }
  toggle.addEventListener('click', () => {
    const on = !viewer.inGallery;
    frame.hidden = !on; // shown first, because the viewer measures it
    viewer.setGallery(on ? frame : null);
    toggle.setAttribute('aria-pressed', String(on));
    element('save-pdf').hidden = !on;
    element('help').hidden = on;
    // These need the single view.
    for (const id of ['reset', 'pick-base', 'pick-centre', 'view-front']) {
      element<HTMLButtonElement>(id).disabled = on;
    }
  });
}
