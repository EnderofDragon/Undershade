import { setUpGallery } from './gallery-controls';
import { setUpLightPanel } from './light-panel';
import { setUpModelPanel } from './model-panel';
import { computeNormals } from './normals';
import { pictureToPdf } from './pdf';
import { parseStl, StlError } from './stl';
import { canvasToPng, Viewer } from './viewer';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const openButton = element<HTMLButtonElement>('open');
const resetButton = element<HTMLButtonElement>('reset');
const saveButton = element<HTMLButtonElement>('save');
const pdfButton = element<HTMLButtonElement>('save-pdf');
const galleryButton = element<HTMLButtonElement>('gallery-toggle');
const fileInput = element<HTMLInputElement>('file');
const status = element('status');
const errorBox = element('error');

let viewer: Viewer | null = null;
let busy = false;
let modelName = '';

function showError(message: string): void {
  element('error-text').textContent = message;
  errorBox.hidden = false;
}

async function load(file: File): Promise<void> {
  if (!viewer || busy) return;
  busy = true;
  openButton.disabled = true;
  errorBox.hidden = true;
  const previous = status.textContent;
  status.textContent = `Loading ${file.name}…`;
  try {
    // Let the browser draw the message before the heavy work starts.
    await new Promise((done) => setTimeout(done, 30));
    const positions = parseStl(await file.arrayBuffer());
    viewer.setModel(positions, computeNormals(positions));
    viewer.render();
    const triangles = (positions.length / 9).toLocaleString('en');
    status.textContent = `${file.name} · ${triangles} triangles`;
    modelName = file.name.replace(/\.stl$/i, '');
    resetButton.disabled = viewer.inGallery;
    saveButton.disabled = galleryButton.disabled = false;
    element('empty').hidden = true;
    element('help').hidden = viewer.inGallery;
    element('panels').hidden = false;
  } catch (error) {
    // The model that was open, if any, stays on screen.
    status.textContent = previous;
    const reason =
      error instanceof StlError
        ? error.message
        : 'The file could not be opened. It may be too large for the memory available.';
    showError(`${file.name}: ${reason}`);
    if (!(error instanceof StlError)) console.error(error);
  } finally {
    busy = false;
    openButton.disabled = false;
  }
}

/** Saves what is on screen: the current view, or the gallery as a sheet. */
async function save(type: 'png' | 'pdf'): Promise<void> {
  if (!viewer) return;
  saveButton.disabled = pdfButton.disabled = true;
  try {
    const name = `${modelName}-${viewer.inGallery ? 'gallery' : 'view'}.${type}`;
    let file: Blob;
    if (!viewer.inGallery) {
      file = await viewer.savePng();
    } else {
      const sheet = viewer.drawSheet();
      file =
        type === 'png'
          ? await canvasToPng(sheet)
          : await pictureToPdf(sheet.getContext('2d')!.getImageData(0, 0, sheet.width, sheet.height));
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  } catch (error) {
    console.error(error);
    showError('The file could not be saved.');
  } finally {
    saveButton.disabled = pdfButton.disabled = false;
  }
}

try {
  viewer = new Viewer(element<HTMLCanvasElement>('view'));
  setUpLightPanel(viewer);
  setUpModelPanel(viewer);
  setUpGallery(viewer);
  Object.assign(window, { viewer }); // for the browser tests
} catch (error) {
  console.error(error);
  openButton.disabled = true;
  showError('3D graphics (WebGL) are not available in this browser, so models cannot be shown.');
}

openButton.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void load(file);
  fileInput.value = ''; // so the same file can be chosen again
});
saveButton.addEventListener('click', () => void save('png'));
pdfButton.addEventListener('click', () => void save('pdf'));
resetButton.addEventListener('click', () => viewer?.resetView());
element('error-close').addEventListener('click', () => (errorBox.hidden = true));

window.addEventListener('dragover', (event) => {
  event.preventDefault();
  document.body.classList.add('dragging');
});
window.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dragging');
});
window.addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('dragging');
  const files = event.dataTransfer?.files;
  if (!files?.length) return;
  if (files.length > 1) showError('Please drop one STL file at a time.');
  else void load(files[0]);
});
