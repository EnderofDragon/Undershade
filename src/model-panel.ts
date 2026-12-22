import type { Turn, Viewer } from './viewer';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Connects the controls that set which way the model stands and faces. */
export function setUpModelPanel(viewer: Viewer): void {
  const base = element<HTMLButtonElement>('pick-base');
  const centre = element<HTMLButtonElement>('pick-centre');
  const step = element<HTMLSelectElement>('step');
  const help = element('help');
  const usualHelp = help.textContent;

  viewer.onPickingChange = (picking) => {
    base.setAttribute('aria-pressed', String(picking === 'base'));
    centre.setAttribute('aria-pressed', String(picking === 'centre'));
    help.textContent =
      picking === 'base'
        ? 'Click the flat surface the model stands on · Drag to orbit · Esc to cancel'
        : picking === 'centre'
          ? 'Click the figure’s body or head · Drag to orbit · Esc to cancel'
          : usualHelp;
  };
  base.addEventListener('click', () => viewer.setPicking(viewer.picking === 'base' ? null : 'base'));
  centre.addEventListener('click', () =>
    viewer.setPicking(viewer.picking === 'centre' ? null : 'centre'),
  );
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') viewer.setPicking(null);
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-turn]')) {
    button.addEventListener('click', () =>
      viewer.turn(button.dataset.turn as Turn, Number(step.value)),
    );
  }
  element('view-front').addEventListener('click', () => viewer.useViewAsFront());
  element('reset-model').addEventListener('click', () => viewer.resetOrientation());
}
