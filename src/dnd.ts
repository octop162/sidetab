import type { DropTarget } from './actions';
import { t } from './i18n';

/** Custom type so other sidetab panels (in other windows) recognise the drag. Its data: tab ids, comma-separated. */
const MIME = 'application/x-sidetab-tab';
/**
 * Data values are hidden during dragover, but type names are not, so each
 * window the tabs come from travels in a type name of its own.
 */
const FROM_WINDOW_PREFIX = 'application/x-sidetab-from-';
/** Body class while a sidetab drag is over this panel: it shows the new window drop zone. */
const DRAG_OVER_CLASS = 'tab-drag';

function sourceWindowsOf(dt: DataTransfer): Set<number> {
  return new Set(
    dt.types
      .filter((type) => type.startsWith(FROM_WINDOW_PREFIX))
      .map((type) => Number(type.slice(FROM_WINDOW_PREFIX.length))),
  );
}

const isTabDrag = (dt: DataTransfer | null): dt is DataTransfer => !!dt?.types.includes(MIME);

const INDICATOR_CLASSES = ['drop-before', 'drop-after', 'drop-into'] as const;

/** What a drag carries: the tabs in order, their URLs (for drops outside sidetab) and their windows. */
export interface DragPayload {
  tabIds: number[];
  urls: string[];
  windowIds: number[];
}

export interface DndOptions {
  root: HTMLElement;
  /** Drop area that moves the tabs into a new window; shown only while tabs are dragged over the panel. */
  newWindowZone: HTMLElement;
  /** True in tab order: rows and group headers accept drops. Otherwise only windows do. */
  canDropOnRows: () => boolean;
  /** The tabs a drag from `row` carries. */
  payloadFor: (row: HTMLElement) => DragPayload;
  onDrop: (tabIds: number[], target: DropTarget) => void;
  onDraggingChange: (dragging: boolean) => void;
}

interface Hit {
  target: DropTarget;
  element: HTMLElement;
  indicator: (typeof INDICATOR_CLASSES)[number];
}

/** A small "N tabs" label to drag instead of the one row under the pointer. */
function setCountImage(dt: DataTransfer, count: number): void {
  const badge = document.createElement('div');
  badge.className = 'drag-badge';
  badge.textContent = t('menuTabCount', count);
  document.body.append(badge);
  dt.setDragImage(badge, 12, 12);
  // The image is captured during dragstart; the element is no longer needed after.
  setTimeout(() => badge.remove(), 0);
}

export function setupDnd({
  root,
  newWindowZone,
  canDropOnRows,
  payloadFor,
  onDrop,
  onDraggingChange,
}: DndOptions): void {
  let marked: HTMLElement | null = null;

  const clearIndicator = () => {
    marked?.classList.remove(...INDICATOR_CLASSES);
    marked = null;
  };

  const showIndicator = (hit: Hit) => {
    if (marked !== hit.element) clearIndicator();
    marked = hit.element;
    marked.classList.remove(...INDICATOR_CLASSES);
    marked.classList.add(hit.indicator);
  };

  const endDragOver = () => {
    clearIndicator();
    document.body.classList.remove(DRAG_OVER_CLASS);
  };

  const hitTest = (event: DragEvent): Hit | null => {
    const node = event.target instanceof Element ? event.target : null;
    if (!node) return null;

    if (newWindowZone.contains(node)) {
      return { target: { kind: 'newWindow' }, element: newWindowZone, indicator: 'drop-into' };
    }
    if (!root.contains(node)) return null;

    if (canDropOnRows()) {
      const row = node.closest<HTMLElement>('.tab');
      if (row) {
        const rect = row.getBoundingClientRect();
        const position = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
        return {
          target: { kind: 'tab', tabId: Number(row.dataset.tabId), position },
          element: row,
          indicator: position === 'before' ? 'drop-before' : 'drop-after',
        };
      }
      const groupHeader = node.closest<HTMLElement>('.group-header');
      if (groupHeader) {
        return {
          target: { kind: 'group', groupId: Number(groupHeader.dataset.groupId) },
          element: groupHeader,
          indicator: 'drop-into',
        };
      }
      const windowHeader = node.closest<HTMLElement>('.window-header');
      if (windowHeader) {
        return {
          target: { kind: 'window', windowId: Number(windowHeader.dataset.windowId) },
          element: windowHeader,
          indicator: 'drop-into',
        };
      }
      return null;
    }

    // Sorted view: positions are not meaningful, so a drop anywhere on another
    // window moves the tabs to the end of that window.
    const section = node.closest<HTMLElement>('section.window');
    if (!section) return null;
    const windowId = Number(section.dataset.windowId);
    if (event.dataTransfer) {
      const from = sourceWindowsOf(event.dataTransfer);
      if (from.size === 1 && from.has(windowId)) return null;
    }
    return { target: { kind: 'window', windowId }, element: section, indicator: 'drop-into' };
  };

  root.addEventListener('dragstart', (event) => {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('.tab') : null;
    if (!row || !event.dataTransfer) return;
    const { tabIds, urls, windowIds } = payloadFor(row);
    const dt = event.dataTransfer;
    dt.setData(MIME, tabIds.join(','));
    for (const windowId of windowIds) dt.setData(`${FROM_WINDOW_PREFIX}${windowId}`, '');
    if (urls.length > 0) {
      dt.setData('text/uri-list', urls.join('\r\n'));
      dt.setData('text/plain', urls.join('\n'));
    }
    dt.effectAllowed = 'move';
    if (tabIds.length > 1) setCountImage(dt, tabIds.length);
    for (const id of tabIds) root.querySelector(`.tab[data-tab-id="${id}"]`)?.classList.add('dragging');
    onDraggingChange(true);
  });

  // The drop zone lies outside the list, and drags come in from other panels too,
  // so watch the whole page.
  document.addEventListener('dragenter', (event) => {
    if (isTabDrag(event.dataTransfer)) document.body.classList.add(DRAG_OVER_CLASS);
  });

  document.addEventListener('dragover', (event) => {
    if (!isTabDrag(event.dataTransfer)) return;
    const hit = hitTest(event);
    if (!hit) {
      clearIndicator();
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    showIndicator(hit);
  });

  document.addEventListener('dragleave', (event) => {
    // No related target: the drag left the panel.
    if (!(event.relatedTarget instanceof Node)) endDragOver();
  });

  document.addEventListener('drop', (event) => {
    const raw = event.dataTransfer?.getData(MIME);
    const hit = hitTest(event);
    endDragOver();
    if (!raw || !hit) return;
    event.preventDefault();
    const tabIds = raw
      .split(',')
      .map(Number)
      .filter((id) => Number.isInteger(id));
    if (tabIds.length > 0) onDrop(tabIds, hit.target);
  });

  root.addEventListener('dragend', () => {
    endDragOver();
    for (const row of root.querySelectorAll('.tab.dragging')) row.classList.remove('dragging');
    onDraggingChange(false);
  });
}
