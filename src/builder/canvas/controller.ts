/**
 * Runs the canvas: which page is in the frame, how it is sized and scrolled, and
 * where everything on it is. The parent owns scrolling, because the frame's own
 * height has to stay a real window for `100svh` and sticky cards to behave: a tall
 * spacer scrolls, a sticky stage holds the frame still, and we scroll the frame to
 * match. Everything measured here is in stage pixels, ready for the overlay.
 */
import { nextTick, reactive, watch } from 'vue';
import { DEVICES, page, pageUrl, state, type RawSection, type Selection } from '../store';
import { tracksFrom, type Track } from '../grid/layout';
import { builtBlocks, createFrame, openPage, pageExists } from './frame';
import { reconcile, stampBlocks } from './reconcile';

const MIN_FRAME_HEIGHT = 640;
const FONT_WAIT_MS = 2500;
const SHELL = '/admin/builder/shell/';
const SPECIMENS = '/admin/builder/specimens/';
const BLOCK_SPECIMENS: Record<string, string> = { text: '.text-block', quote: '.quote-block' };

export interface Box {
  id: string;
  type: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface GridGeometry {
  section: string;
  /** Tracks in the frame's pixels, relative to the frame's viewport. */
  columns: Track[];
  rows: Track[];
  /** The distance from one row to the next, for rows that don't exist yet. */
  pitch: number;
}

export const view = reactive({
  ready: false,
  loading: true,
  error: '',
  scale: 1,
  frameWidth: DEVICES.desktop as number,
  frameHeight: 900,
  stageLeft: 0,
  stageHeight: 900,
  contentHeight: 900,
  sections: [] as Box[],
  elements: [] as (Box & { section: string })[],
  grid: null as GridGeometry | null,
});

let frame: HTMLIFrameElement | null = null;
/** The next page's frame, while it loads behind the one on show. */
let incoming: HTMLIFrameElement | null = null;
let frames: HTMLElement | null = null;
let scroller: HTMLElement | null = null;
let specimens: Document | null = null;
let doc: Document | null = null;
/** The page the frame really holds. */
let shownPage: string | null = null;
let raf = 0;
const images = new Map<string, string>();

export const frameDocument = (): Document | null => doc;

/** Gives the canvas an address to show for an image that isn't built yet. */
export function setImageUrl(path: string, url: string): void {
  images.set(path, url);
}

const context = {
  specimen(section: RawSection, target: Document, story?: boolean): Element | null {
    if (!specimens) return null;
    const id = section.type === 'grid' ? 'specimen-grid-default' : `specimen-${section.type}`;
    const selector = story ? BLOCK_SPECIMENS[section.type] : `[data-section="${id}"]`;
    const source = selector && specimens.querySelector(selector);
    if (!source) return null;
    const copy = target.importNode(source, true) as Element;
    copy.setAttribute('data-section-type', section.type);
    if (section.type === 'grid') copy.querySelector('.grid-section__grid')?.replaceChildren();
    return copy;
  },
  imageUrl: (path: string) => images.get(path) ?? null,
};

function placeFrame(target: HTMLIFrameElement): void {
  target.style.width = `${view.frameWidth}px`;
  target.style.height = `${view.frameHeight}px`;
  target.style.transform = `scale(${view.scale})`;
  target.style.left = `${view.stageLeft}px`;
}

/** Is any of it on screen? */
export const onStage = (box: Box): boolean => box.top + box.height > 0 && box.top < view.stageHeight;

/** The block an editor is on: the chosen one if it's on screen, or else the first that is. */
function currentBlock(): Box | undefined {
  const shown = view.sections.filter(onStage);
  return shown.find((box) => box.id === state.selection?.section) ?? shown[0];
}

/**
 * Fits the page to the canvas, at the size of the chosen device. Every block can get
 * another height and place, so the one an editor is on goes back to where it was.
 */
async function layout(): Promise<void> {
  if (!scroller) return;
  // From the very top there's nothing to go back to.
  const was = scroller.scrollTop > 0 ? currentBlock() : undefined;
  const width = DEVICES[state.device];
  const gutter = 32;
  const available = Math.max(320, scroller.clientWidth - gutter * 2);
  const scale = Math.min(1, available / width);
  const stageHeight = scroller.clientHeight;
  const frameHeight = Math.max(MIN_FRAME_HEIGHT, Math.round(stageHeight / scale));

  view.scale = scale;
  view.frameWidth = width;
  view.frameHeight = frameHeight;
  view.stageHeight = stageHeight;
  view.stageLeft = Math.round((scroller.clientWidth - width * scale) / 2);

  if (frame) placeFrame(frame);
  if (incoming) placeFrame(incoming);
  measure();

  // The spacer gets its new height in the next render. Until then the scroller can't go past the old one.
  await nextTick();
  const now = view.sections.find((box) => box.id === was?.id);
  let top = (frame?.contentWindow?.scrollY ?? 0) * view.scale;
  // A block that began above the top edge keeps the same share of itself above it.
  if (was && now) top += now.top - (was.top > 0 ? was.top : (was.top / was.height) * now.height);
  scroller.scrollTop = top;
  frameScroll();
}

function boxOf(el: Element, id: string, type: string): Box {
  const r = el.getBoundingClientRect();
  const s = view.scale;
  return { id, type, top: r.top * s, left: r.left * s, width: r.width * s, height: r.height * s };
}

/** A grid's tracks, read from what the browser actually laid out. */
function gridGeometry(sectionId: string): GridGeometry | null {
  const grid = doc?.querySelector(`[data-section="${sectionId}"] .grid-section__grid`);
  const window = doc?.defaultView;
  if (!grid || !window) return null;
  const css = window.getComputedStyle(grid);
  const sizes = (value: string) => value.split(' ').map(parseFloat).filter(Number.isFinite);
  const columnGap = parseFloat(css.columnGap) || 0;
  const rowGap = parseFloat(css.rowGap) || 0;
  const rect = grid.getBoundingClientRect();
  const rows = sizes(css.gridTemplateRows);
  const minimum = parseFloat(window.getComputedStyle(doc!.documentElement).getPropertyValue('--space-l')) || 36;
  return {
    section: sectionId,
    columns: tracksFrom(sizes(css.gridTemplateColumns), columnGap, rect.left),
    rows: tracksFrom(rows, rowGap, rect.top),
    pitch: (rows.length ? Math.min(...rows) : minimum) + rowGap,
  };
}

export function measure(): void {
  if (!doc) return;
  const content = doc.documentElement.scrollHeight;
  if (content !== view.contentHeight) view.contentHeight = content;

  view.sections = [...doc.querySelectorAll('main > [data-section], .story > [data-section]')].map((el) =>
    boxOf(el, el.getAttribute('data-section')!, el.getAttribute('data-section-type') ?? 'grid')
  );
  const selected = state.selection?.section;
  view.elements = selected
    ? [...doc.querySelectorAll(`[data-section="${selected}"] [data-element]`)].map((el) => ({
        ...boxOf(el, el.getAttribute('data-element')!, el.getAttribute('data-element-type') ?? ''),
        section: selected,
      }))
    : [];
  view.grid = selected ? gridGeometry(selected) : null;
}

/** Catches the frame up with the model. */
export function sync(): void {
  const current = page.value;
  // While a new page loads, the frame still holds the last one.
  if (!doc || !current || shownPage !== current.id) return;
  reconcile(doc, current.raw, context);
  measure();
}

function frameScroll(): void {
  if (!doc || !frame?.contentWindow || !scroller) return;
  frame.contentWindow.scrollTo(0, scroller.scrollTop / view.scale);
  measure();
}

/** A frame's fonts can stall, and no one promise should be able to freeze the canvas. */
const fontsSettled = (target: Document) =>
  Promise.race([target.fonts.ready, new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS))]);

/**
 * Loads a page into a new frame behind the one on show, then swaps them. The old
 * page stays whole and on screen until the new one is ready.
 */
async function loadPage(id: string): Promise<void> {
  if (!frames) return;
  view.error = '';
  const url = pageUrl(id);
  const entry = state.pages[id];
  const next = createFrame('The page you’re editing');
  next.className = 'canvas__incoming';
  placeFrame(next);
  frames.append(next);
  incoming = next;
  try {
    const built = entry?.raw.story ? builtBlocks(entry.path) : null;
    const nextDoc = await openPage(next, (await pageExists(url)) ? url : SHELL);
    if (built) stampBlocks(nextDoc, (await built) ?? entry.raw.sections);
    // Fonts and images settle the page's height after it first loads.
    await fontsSettled(nextDoc);

    frame?.remove();
    next.className = 'canvas__frame';
    frame = next;
    incoming = null;
    doc = nextDoc;
    shownPage = id;
    sync();
    if (scroller) scroller.scrollTop = 0;
    frameScroll();
  } catch (error) {
    next.remove();
    incoming = null;
    view.error = error instanceof Error ? error.message : 'This page didn’t load.';
  } finally {
    if (id === state.pageId) view.loading = false;
  }
}

/** One load at a time, and the last one asked for wins, so nothing can land out of order. */
let navigation: Promise<void> = Promise.resolve();

function showPage(id: string): Promise<void> {
  view.loading = true;
  navigation = navigation.then(() => (id === state.pageId ? loadPage(id) : undefined));
  return navigation;
}

export async function mountCanvas(framesEl: HTMLElement, specimenFrame: HTMLIFrameElement, scrollerEl: HTMLElement): Promise<void> {
  frames = framesEl;
  scroller = scrollerEl;
  scroller.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frameScroll);
  });
  new ResizeObserver(layout).observe(scroller);
  layout();

  specimens = await openPage(specimenFrame, SPECIMENS);
  await showPage(state.pageId);
  view.ready = true;

  watch(() => state.pageId, showPage);
  watch(() => state.revision, sync);
  watch(() => state.device, () => {
    layout();
    sync();
  });
  watch(() => state.selection, measure);

  // The frame can't tell us when an image or font changes its height, so we look.
  setInterval(measure, 700);
}

/**
 * The section under a point, from what's already been measured. Hover runs on
 * every pointer move, so it stays out of the frame: that would force a layout each
 * time, and WebKit doesn't take well to a hit test on a frame that then navigates.
 */
export function sectionAt(stageY: number): string | null {
  return view.sections.find((box) => stageY >= box.top && stageY < box.top + box.height)?.id ?? null;
}

/** What's under a point on the stage, in detail. For clicks, not for hover. */
export function hitTest(stageX: number, stageY: number): (Selection & { field?: string }) | null {
  if (!doc) return null;
  const hit = doc.elementFromPoint(stageX / view.scale, stageY / view.scale);
  const section = hit?.closest('[data-section]');
  if (!section) return null;
  const element = hit?.closest('[data-element]');
  const field = hit?.closest('[data-field]')?.getAttribute('data-field') ?? undefined;
  return {
    section: section.getAttribute('data-section')!,
    element: element?.getAttribute('data-element') ?? undefined,
    field,
  };
}

/** Finds a field's element, for editing it in place. */
export function fieldElement(section: string, element: string | undefined, key: string): HTMLElement | null {
  if (!doc) return null;
  const root = element ? `[data-section="${section}"] [data-element="${element}"]` : `[data-section="${section}"]`;
  return doc.querySelector<HTMLElement>(`${root} [data-field="${key}"]`);
}

export function scrollToSection(id: string): void {
  const box = view.sections.find((s) => s.id === id);
  if (box && scroller) scroller.scrollTop += box.top - 24;
}

/** Shows the page afresh, after the site itself has changed. */
export const reloadCanvas = (): Promise<void> => showPage(state.pageId);

export function scrollBy(pixels: number): void {
  if (scroller) scroller.scrollTop += pixels;
}
