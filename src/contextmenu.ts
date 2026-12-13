/** A small keyboard-accessible context menu with nested submenus. */

export interface MenuItem {
  label: string;
  action?: () => void;
  submenu?: MenuEntry[];
  disabled?: boolean;
  danger?: boolean;
  /** CSS color for a dot before the label (tab group colors). */
  swatch?: string;
  /** Muted text at the right edge. */
  hint?: string;
}

export type MenuEntry = MenuItem | 'separator' | { header: string };

interface Level {
  el: HTMLUListElement;
  /** The item that opened this submenu; null for the root menu. */
  parentItem: HTMLElement | null;
}

const EDGE = 4;

let levels: Level[] = [];
let restoreFocus: HTMLElement | null = null;
const itemOf = new WeakMap<HTMLElement, MenuItem>();

const isItem = (entry: MenuEntry): entry is MenuItem => entry !== 'separator' && !('header' in entry);

function enabledItems(level: Level): HTMLElement[] {
  return [...level.el.querySelectorAll<HTMLElement>('.menu-item:not([aria-disabled="true"])')];
}

function levelIndexOf(node: Node | null): number {
  return node ? levels.findIndex((level) => level.el.contains(node)) : -1;
}

function closeLevelsAbove(depth: number): void {
  while (levels.length > depth + 1) {
    const level = levels.pop();
    level?.el.remove();
    level?.parentItem?.setAttribute('aria-expanded', 'false');
  }
}

function buildMenu(entries: readonly MenuEntry[], depth: number): HTMLUListElement {
  const ul = document.createElement('ul');
  ul.className = 'menu';
  ul.setAttribute('role', 'menu');

  for (const entry of entries) {
    const li = document.createElement('li');
    if (entry === 'separator') {
      li.className = 'menu-sep';
      li.setAttribute('role', 'separator');
    } else if (!isItem(entry)) {
      li.className = 'menu-header';
      li.textContent = entry.header;
    } else {
      li.className = entry.danger ? 'menu-item danger' : 'menu-item';
      li.setAttribute('role', 'menuitem');
      li.tabIndex = -1;
      if (entry.disabled) li.setAttribute('aria-disabled', 'true');
      if (entry.swatch) {
        const dot = document.createElement('span');
        dot.className = 'menu-swatch';
        dot.style.setProperty('--swatch', entry.swatch);
        li.append(dot);
      }
      const label = document.createElement('span');
      label.className = 'menu-label';
      label.textContent = entry.label;
      li.append(label);
      if (entry.hint) {
        const hint = document.createElement('span');
        hint.className = 'menu-hint';
        hint.textContent = entry.hint;
        li.append(hint);
      }
      if (entry.submenu) {
        li.setAttribute('aria-haspopup', 'menu');
        li.setAttribute('aria-expanded', 'false');
        const arrow = document.createElement('span');
        arrow.className = 'menu-arrow';
        arrow.textContent = '›';
        li.append(arrow);
      }
      itemOf.set(li, entry);

      li.addEventListener('mouseenter', () => {
        li.focus({ preventScroll: true });
        if (entry.submenu && !entry.disabled) openSubmenu(li, entry.submenu, depth);
        else closeLevelsAbove(depth);
      });
      li.addEventListener('click', () => activate(li, depth));
    }
    ul.append(li);
  }

  document.body.append(ul);
  return ul;
}

/** Keep the menu inside the panel: flip up or left when it would overflow. */
function place(el: HTMLElement, x: number, y: number): void {
  const { width, height } = el.getBoundingClientRect();
  const left = Math.max(EDGE, Math.min(x, innerWidth - width - EDGE));
  const top = y + height > innerHeight - EDGE ? Math.max(EDGE, y - height) : y;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

/** How far a submenu that drops below its item is indented, so it reads as nested. */
const DROP_INDENT = 16;

/**
 * A submenu opens to the right of its item, else to the left. In a panel too
 * narrow for either, it drops below the item (above, near the bottom edge),
 * so the item stays visible instead of being covered.
 */
function placeBeside(el: HTMLElement, item: DOMRect): void {
  const { width, height } = el.getBoundingClientRect();
  const clampTop = (top: number) => Math.max(EDGE, Math.min(top, innerHeight - height - EDGE));

  let left = item.right - EDGE;
  let top = clampTop(item.top - EDGE);
  if (left + width > innerWidth - EDGE) left = item.left - width + EDGE;
  if (left < EDGE) {
    left = Math.max(EDGE, Math.min(item.left + DROP_INDENT, innerWidth - width - EDGE));
    top = item.bottom + height <= innerHeight - EDGE ? item.bottom : clampTop(item.top - height);
  }
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

function openSubmenu(li: HTMLElement, entries: readonly MenuEntry[], depth: number): Level | undefined {
  const open = levels[depth + 1];
  if (open?.parentItem === li) return open;
  closeLevelsAbove(depth);
  const el = buildMenu(entries, depth + 1);
  placeBeside(el, li.getBoundingClientRect());
  li.setAttribute('aria-expanded', 'true');
  const level = { el, parentItem: li };
  levels.push(level);
  return level;
}

function activate(li: HTMLElement, depth: number): void {
  const item = itemOf.get(li);
  if (!item || item.disabled) return;
  if (item.submenu) {
    const level = openSubmenu(li, item.submenu, depth);
    if (level) enabledItems(level)[0]?.focus();
    return;
  }
  closeMenu();
  item.action?.();
}

function onKeyDown(event: KeyboardEvent): void {
  const depth = Math.max(0, levelIndexOf(document.activeElement));
  const level = levels[depth];
  if (!level) return;
  const items = enabledItems(level);
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const index = focused ? items.indexOf(focused) : -1;

  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      const n = items.length;
      if (n === 0) break;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex = index === -1 ? (step > 0 ? 0 : n - 1) : (index + step + n) % n;
      items[nextIndex]?.focus();
      closeLevelsAbove(depth);
      break;
    }
    case 'ArrowRight':
    case 'Enter':
    case ' ':
      if (focused && index !== -1) {
        if (event.key === 'ArrowRight' && !itemOf.get(focused)?.submenu) break;
        activate(focused, depth);
      }
      break;
    case 'ArrowLeft':
    case 'Escape':
      if (depth > 0) {
        // Back to the item that opened this submenu.
        closeLevelsAbove(depth - 1);
        level.parentItem?.focus();
      } else if (event.key === 'Escape') {
        closeMenu();
      }
      break;
    case 'Tab':
      closeMenu();
      break;
    default:
      return;
  }
  event.preventDefault();
  event.stopPropagation();
}

function onPointerDown(event: PointerEvent): void {
  if (levelIndexOf(event.target instanceof Node ? event.target : null) === -1) closeMenu(false);
}

function onScroll(event: Event): void {
  // Scrolling inside a long menu is fine; scrolling the list behind it is not.
  if (levelIndexOf(event.target instanceof Node ? event.target : null) === -1) closeMenu(false);
}

const onDismiss = (): void => closeMenu(false);

export function openMenu(entries: readonly MenuEntry[], x: number, y: number): void {
  closeMenu(false);
  restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const el = buildMenu(entries, 0);
  place(el, x, y);
  levels = [{ el, parentItem: null }];
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('blur', onDismiss);
  window.addEventListener('resize', onDismiss);
  const first = levels[0];
  if (first) enabledItems(first)[0]?.focus();
}

/** Close every open menu. With `restore`, focus returns to where it was before opening. */
export function closeMenu(restore = true): void {
  if (levels.length === 0) return;
  closeLevelsAbove(-1);
  document.removeEventListener('keydown', onKeyDown, true);
  document.removeEventListener('pointerdown', onPointerDown, true);
  document.removeEventListener('scroll', onScroll, true);
  window.removeEventListener('blur', onDismiss);
  window.removeEventListener('resize', onDismiss);
  if (restore) restoreFocus?.focus({ preventScroll: true });
  restoreFocus = null;
}
