import type { DropTarget } from './actions';

/** Custom type so other sidetab panels (in other windows) recognise the drag. */
const MIME = 'application/x-sidetab-tab';
/**
 * Data values are hidden during dragover, but type names are not, so the
 * source window travels in a type name of its own.
 */
const FROM_WINDOW_PREFIX = 'application/x-sidetab-from-';

function sourceWindowOf(dt: DataTransfer): number | null {
  const type = dt.types.find((t) => t.startsWith(FROM_WINDOW_PREFIX));
  return type ? Number(type.slice(FROM_WINDOW_PREFIX.length)) : null;
}

const INDICATOR_CLASSES = ['drop-before', 'drop-after', 'drop-into'] as const;

export interface DndOptions {
  root: HTMLElement;
  /** True in tab order: rows and group headers accept drops. Otherwise only windows do. */
  canDropOnRows: () => boolean;
  onDrop: (tabId: number, target: DropTarget) => void;
  onDraggingChange: (dragging: boolean) => void;
}

interface Hit {
  target: DropTarget;
  element: HTMLElement;
  indicator: (typeof INDICATOR_CLASSES)[number];
}

export function setupDnd({ root, canDropOnRows, onDrop, onDraggingChange }: DndOptions): void {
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

  const hitTest = (event: DragEvent): Hit | null => {
    const node = event.target instanceof Element ? event.target : null;
    if (!node) return null;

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
    // window moves the tab to the end of that window.
    const section = node.closest<HTMLElement>('section.window');
    if (!section) return null;
    if (event.dataTransfer && sourceWindowOf(event.dataTransfer) === Number(section.dataset.windowId)) return null;
    return {
      target: { kind: 'window', windowId: Number(section.dataset.windowId) },
      element: section,
      indicator: 'drop-into',
    };
  };

  root.addEventListener('dragstart', (event) => {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('.tab') : null;
    if (!row || !event.dataTransfer) return;
    const url = row.dataset.url ?? '';
    event.dataTransfer.setData(MIME, row.dataset.tabId ?? '');
    event.dataTransfer.setData(`${FROM_WINDOW_PREFIX}${row.dataset.windowId ?? ''}`, '');
    if (url) {
      event.dataTransfer.setData('text/uri-list', url);
      event.dataTransfer.setData('text/plain', url);
    }
    event.dataTransfer.effectAllowed = 'move';
    row.classList.add('dragging');
    onDraggingChange(true);
  });

  root.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes(MIME)) return;
    const hit = hitTest(event);
    if (!hit) {
      clearIndicator();
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    showIndicator(hit);
  });

  root.addEventListener('dragleave', (event) => {
    const next = event.relatedTarget;
    if (!(next instanceof Node) || !root.contains(next)) clearIndicator();
  });

  root.addEventListener('drop', (event) => {
    const raw = event.dataTransfer?.getData(MIME);
    const hit = hitTest(event);
    clearIndicator();
    if (!raw || !hit) return;
    event.preventDefault();
    const tabId = Number(raw);
    if (Number.isInteger(tabId)) onDrop(tabId, hit.target);
  });

  root.addEventListener('dragend', (event) => {
    clearIndicator();
    if (event.target instanceof Element) event.target.classList.remove('dragging');
    onDraggingChange(false);
  });
}
