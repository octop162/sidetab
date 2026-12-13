import './theme.css';
import './sidepanel.css';
import { initAppearance } from './appearance';
import {
  activateTab,
  addToGroup,
  applySortToTabStrip,
  closeTabs,
  dissolveGroup,
  duplicateTabs,
  groupIntoNew,
  moveTabsTo,
  moveToNewWindow,
  moveToWindow,
  renameGroup,
  setGroupCollapsed,
  setGroupColor,
  ungroupTabs,
} from './actions';
import { openMenu, type MenuEntry } from './contextmenu';
import { setupDnd, type DragPayload } from './dnd';
import { renderList, type ViewModel, type WindowView } from './render';
import { byId } from './dom';
import { localizePage, t, tn, type MessageKey } from './i18n';
import { Selection } from './selection';
import { filterSegments, segmentTabs, sortSegments } from './sort';
import { fetchSnapshot, subscribe } from './store';
import {
  NO_GROUP,
  SORT_KEYS,
  type GroupColor,
  type GroupItem,
  type Snapshot,
  type SortKey,
  type TabItem,
} from './types';

const SORT_LABELS: Record<SortKey, MessageKey> = {
  index: 'sortIndex',
  title: 'sortTitle',
  domain: 'sortDomain',
  lastAccessed: 'sortLastAccessed',
};

const STORAGE_SORT_KEY = 'sortKey';
const STORAGE_COLLAPSED = 'collapsedWindows';

localizePage();

const tabRowOf = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>('.tab') : null;

const listEl = byId('list', HTMLElement);
const searchEl = byId('search', HTMLInputElement);
const sortEl = byId('sort', HTMLSelectElement);
const applyEl = byId('apply', HTMLButtonElement);
const confirmEl = byId('confirm', HTMLElement);
const confirmTextEl = byId('confirm-text', HTMLElement);
const confirmOkEl = byId('confirm-ok', HTMLButtonElement);
const confirmCancelEl = byId('confirm-cancel', HTMLButtonElement);
const statusEl = byId('status', HTMLElement);
const summaryEl = byId('summary', HTMLElement);
const selectionBarEl = byId('selection-bar', HTMLElement);
const selectionCountEl = byId('selection-count', HTMLElement);
const selCopyEl = byId('sel-copy', HTMLButtonElement);
const selCloseEl = byId('sel-close', HTMLButtonElement);
const selClearEl = byId('sel-clear', HTMLButtonElement);
const newWindowZoneEl = byId('new-window-zone', HTMLElement);

const state = {
  snapshot: null as Snapshot | null,
  sortKey: 'index' as SortKey,
  query: '',
  /** Windows collapsed in the panel. Window ids change on restart, so this lives in session storage. */
  collapsed: new Set<number>(),
  currentWindowId: chrome.windows.WINDOW_ID_NONE as number,
  dragging: false,
  /** A mouse button is held on the list. */
  pressing: false,
  /** A group name is being edited in place. */
  renaming: false,
  renderPending: false,
  scrolledToActive: false,
  /** Tab row to focus after the next render (keyboard navigation survives re-renders). */
  focusTabId: null as number | null,
  /** Increments per fetch so a slow, stale fetch never overwrites a newer one. */
  fetchSeq: 0,
  selection: new Selection(),
  /** Tab ids of the rows shown, in display order (rows in collapsed windows or groups are not shown). */
  order: [] as number[],
};

/** Window ids read back from storage; anything else is ignored. */
const toIdSet = (value: unknown): Set<number> =>
  new Set(Array.isArray(value) ? value.filter((v): v is number => Number.isInteger(v)) : []);

const isSortKey = (value: unknown): value is SortKey =>
  typeof value === 'string' && (SORT_KEYS as readonly string[]).includes(value);

// ---------- status messages ----------

let statusTimer: ReturnType<typeof setTimeout> | undefined;
function showStatus(message: string, isError = false): void {
  statusEl.textContent = message;
  statusEl.classList.toggle('error', isError);
  statusEl.hidden = false;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => (statusEl.hidden = true), isError ? 6000 : 2500);
}

/** Run a Chrome API action; tabs can vanish mid-action, so report failures instead of throwing. */
function run(action: () => Promise<void>): void {
  action().catch((err: unknown) => {
    console.error('sidetab:', err);
    showStatus(t('actionFailed', err instanceof Error ? err.message : String(err)), true);
  });
}

// ---------- rendering ----------

function buildViewModel(snapshot: Snapshot): ViewModel {
  const searching = state.query.trim() !== '';
  const windows: WindowView[] = snapshot.windows.map((win, i) => {
    const segments = filterSegments(sortSegments(segmentTabs(win.tabs), state.sortKey), state.query);
    return {
      id: win.id,
      number: i + 1,
      isCurrent: win.id === state.currentWindowId,
      // Searching opens every window so that matches are visible.
      collapsed: state.collapsed.has(win.id) && !searching,
      activeTitle: win.tabs.find((tab) => tab.active)?.title ?? '',
      totalCount: win.tabs.length,
      segments,
    };
  });
  return { windows, groups: snapshot.groups, searching, dropOnRows: state.sortKey === 'index' };
}

function render(): void {
  if (!state.snapshot) return;
  if (state.dragging || state.pressing || state.renaming) {
    // Replacing the row under the mouse would cancel the drag, or lose the click
    // because mousedown and mouseup land on different elements. Render afterwards.
    state.renderPending = true;
    return;
  }
  state.renderPending = false;

  const focused = document.activeElement instanceof HTMLElement ? tabRowOf(document.activeElement) : null;
  const focusTabId = state.focusTabId ?? (focused && listEl.contains(focused) ? Number(focused.dataset.tabId) : null);

  const vm = buildViewModel(state.snapshot);
  renderList(listEl, vm);

  // Tabs that closed, that the search hides or that sit in a collapsed window or group
  // drop out of the selection, so that nothing unseen gets closed or moved.
  state.order = rowIdsShown();
  state.selection.prune(new Set(state.order));
  applySelection();

  if (focusTabId !== null) {
    const row = listEl.querySelector<HTMLElement>(`.tab[data-tab-id="${focusTabId}"]`);
    if (row) {
      row.focus({ preventScroll: true });
      state.focusTabId = null;
    }
  }

  const tabCount = state.snapshot.windows.reduce((n, w) => n + w.tabs.length, 0);
  summaryEl.textContent = `${tn('windowCount', state.snapshot.windows.length)} · ${tn('tabCount', tabCount)}`;
  sortEl.value = state.sortKey;
  applyEl.disabled = state.sortKey === 'index';

  if (!state.scrolledToActive) {
    state.scrolledToActive = true;
    listEl.querySelector('.window.current .tab.active')?.scrollIntoView({ block: 'center' });
  }
}

async function refresh(): Promise<void> {
  const seq = ++state.fetchSeq;
  const snapshot = await fetchSnapshot();
  if (seq !== state.fetchSeq) return;
  state.snapshot = snapshot;
  render();
}

// ---------- settings ----------

function setSortKey(key: SortKey): void {
  state.sortKey = key;
  hideConfirm();
  render();
  void chrome.storage.local.set({ [STORAGE_SORT_KEY]: key });
}

function toggleWindow(windowId: number): void {
  if (state.collapsed.has(windowId)) state.collapsed.delete(windowId);
  else state.collapsed.add(windowId);
  render();
  void chrome.storage.session.set({ [STORAGE_COLLAPSED]: [...state.collapsed] });
}

async function loadSettings(): Promise<void> {
  const [local, session] = await Promise.all([
    chrome.storage.local.get(STORAGE_SORT_KEY),
    chrome.storage.session.get(STORAGE_COLLAPSED),
  ]);
  if (isSortKey(local[STORAGE_SORT_KEY])) state.sortKey = local[STORAGE_SORT_KEY];
  state.collapsed = toIdSet(session[STORAGE_COLLAPSED]);
}

// Panels in other windows share the same settings.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && STORAGE_SORT_KEY in changes) {
    const next = changes[STORAGE_SORT_KEY]?.newValue;
    if (isSortKey(next) && next !== state.sortKey) {
      state.sortKey = next;
      hideConfirm();
      render();
    }
  }
  if (area === 'session' && STORAGE_COLLAPSED in changes) {
    state.collapsed = toIdSet(changes[STORAGE_COLLAPSED]?.newValue);
    render();
  }
});

// ---------- toolbar ----------

for (const key of SORT_KEYS) {
  const option = document.createElement('option');
  option.value = key;
  option.textContent = t(SORT_LABELS[key]);
  sortEl.append(option);
}

sortEl.addEventListener('change', () => {
  if (isSortKey(sortEl.value)) setSortKey(sortEl.value);
});

searchEl.addEventListener('input', () => {
  state.query = searchEl.value;
  render();
});

searchEl.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && searchEl.value) {
    searchEl.value = '';
    state.query = '';
    render();
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    listEl.querySelector<HTMLElement>('.tab')?.focus();
  } else if (event.key === 'Enter') {
    // Enter jumps to the first match.
    const first = listEl.querySelector<HTMLElement>('.tab');
    if (first) run(() => activateTab(Number(first.dataset.tabId), Number(first.dataset.windowId)));
  }
});

function hideConfirm(): void {
  confirmEl.hidden = true;
}

applyEl.addEventListener('click', () => {
  if (state.sortKey === 'index') return;
  confirmTextEl.textContent = t('applyConfirmText', t(SORT_LABELS[state.sortKey]));
  confirmEl.hidden = false;
  confirmOkEl.focus();
});

confirmCancelEl.addEventListener('click', hideConfirm);

byId('settings', HTMLButtonElement).addEventListener('click', () => run(() => chrome.runtime.openOptionsPage()));

confirmOkEl.addEventListener('click', () => {
  const key = state.sortKey;
  hideConfirm();
  applyEl.disabled = true;
  run(async () => {
    await applySortToTabStrip(key);
    setSortKey('index');
    showStatus(t('appliedSort', t(SORT_LABELS[key])));
  });
});

// ---------- selection ----------

const rowsShown = (): HTMLElement[] => [...listEl.querySelectorAll<HTMLElement>('.tab')];
const rowOfTab = (tabId: number): HTMLElement | null =>
  listEl.querySelector<HTMLElement>(`.tab[data-tab-id="${tabId}"]`);
const rowIdsShown = (): number[] => rowsShown().map((r) => Number(r.dataset.tabId));

/** Reflect the selection on the rows and in the footer, without rebuilding the list. */
function applySelection(): void {
  for (const row of rowsShown()) {
    const selected = state.selection.has(Number(row.dataset.tabId));
    row.classList.toggle('selected', selected);
    row.setAttribute('aria-selected', String(selected));
  }
  const count = state.selection.size;
  selectionBarEl.hidden = count === 0;
  summaryEl.hidden = count > 0;
  selectionCountEl.textContent = t('selectedCount', count);
}

/** The selected tabs, or the focused row when nothing is selected. */
function targetIds(row: HTMLElement | null): number[] {
  if (state.selection.size > 0) return state.selection.inOrder(state.order);
  return row ? [Number(row.dataset.tabId)] : [];
}

function closeTargets(row: HTMLElement | null): void {
  const ids = targetIds(row);
  if (ids.length === 0) return;
  // Keep the keyboard focus on the nearest row that stays open.
  const closing = new Set(ids);
  const rows = rowsShown();
  // Without a row (the footer button), start from the first closing row instead of the top.
  const from = row ? rows.indexOf(row) : rows.findIndex((r) => closing.has(Number(r.dataset.tabId)));
  const next =
    rows.slice(from + 1).find((r) => !closing.has(Number(r.dataset.tabId))) ??
    rows
      .slice(0, Math.max(from, 0))
      .toReversed()
      .find((r) => !closing.has(Number(r.dataset.tabId)));
  state.focusTabId = next ? Number(next.dataset.tabId) : null;
  state.selection.clear();
  applySelection();
  run(() => closeTabs(ids));
}

/** The tabs of `ids` that are still open, in that order. */
function tabsOf(ids: readonly number[]): TabItem[] {
  const tabOf = new Map(state.snapshot?.windows.flatMap((w) => w.tabs.map((tab) => [tab.id, tab] as const)));
  return ids.flatMap((id) => tabOf.get(id) ?? []);
}

function copyTargets(row: HTMLElement | null): void {
  const ids = targetIds(row);
  if (ids.length === 0) return;
  const urls = tabsOf(ids)
    .map((tab) => tab.url)
    .filter((url) => url !== '');
  run(async () => {
    await navigator.clipboard.writeText(urls.join('\n'));
    showStatus(tn('urlsCopied', urls.length));
  });
}

selCopyEl.addEventListener('click', () => copyTargets(null));
selCloseEl.addEventListener('click', () => closeTargets(null));
selClearEl.addEventListener('click', () => {
  state.selection.clear();
  applySelection();
});

// ---------- list interactions ----------

listEl.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const row = tabRowOf(target);
  if (row) {
    const tabId = Number(row.dataset.tabId);
    if (target.closest('.close')) {
      run(() => closeTabs([tabId]));
    } else if (event.shiftKey) {
      state.selection.extendTo(tabId, rowIdsShown(), event.ctrlKey || event.metaKey);
    } else if (event.ctrlKey || event.metaKey) {
      state.selection.toggle(tabId);
    } else {
      state.selection.select(tabId);
    }
    applySelection();
    return;
  }

  const groupHeader = target.closest<HTMLElement>('.group-header');
  if (groupHeader) {
    const groupId = Number(groupHeader.dataset.groupId);
    const collapsed = groupHeader.dataset.collapsed === 'true';
    run(() => setGroupCollapsed(groupId, !collapsed));
    return;
  }

  const windowHeader = target.closest<HTMLElement>('.window-header');
  if (windowHeader) toggleWindow(Number(windowHeader.dataset.windowId));
});

// ---------- context menu ----------

function buildTabMenu(tabIds: readonly number[], windowId: number, row: HTMLElement): MenuEntry[] {
  const snapshot = state.snapshot;
  if (!snapshot) return [];
  const groupOfTab = new Map(snapshot.windows.flatMap((w) => w.tabs.map((tab) => [tab.id, tab.groupId] as const)));
  const targetGroups = tabIds.map((id) => groupOfTab.get(id) ?? NO_GROUP);
  const count = tabIds.length;

  // Existing groups in tab strip order, window by window.
  const windowNumber = new Map(snapshot.windows.map((w, i) => [w.id, i + 1]));
  const groups: GroupItem[] = [];
  for (const win of snapshot.windows) {
    for (const tab of win.tabs) {
      const group = snapshot.groups.get(tab.groupId);
      if (group && !groups.includes(group)) groups.push(group);
    }
  }
  const showWindow = snapshot.windows.length > 1;
  const targetTabs = tabsOf(tabIds);
  const targetWindows = new Set(targetTabs.map((tab) => tab.windowId));

  return [
    ...(count > 1 ? [{ header: t('menuTabCount', count) }] : []),
    { label: t('duplicateTabs'), action: () => run(() => duplicateTabs(tabIds)) },
    'separator',
    { label: t('newGroup'), action: () => run(() => groupIntoNew(tabIds, windowId)) },
    {
      label: t('addToGroup'),
      disabled: groups.length === 0,
      submenu: groups.map((group) => ({
        label: group.title || t('unnamedGroup'),
        swatch: `var(--g-${group.color})`,
        hint: showWindow ? t('windowName', windowNumber.get(group.windowId) ?? '?') : undefined,
        // Nothing to do when every tab is already in this group.
        disabled: targetGroups.every((id) => id === group.id),
        action: () => run(() => addToGroup(tabIds, group.id)),
      })),
    },
    {
      label: t('removeFromGroup'),
      disabled: targetGroups.every((id) => id === NO_GROUP),
      action: () => run(() => ungroupTabs(tabIds)),
    },
    'separator',
    {
      label: t('moveToWindow'),
      submenu: [
        { label: t('newWindow'), action: () => run(() => moveToNewWindow(tabIds)) },
        'separator',
        ...snapshot.windows.map((win, i) => ({
          label: t('windowName', i + 1),
          hint: win.id === state.currentWindowId ? t('thisWindow') : undefined,
          // Nothing to do when every tab is already there.
          disabled: targetWindows.size === 1 && targetWindows.has(win.id),
          // Tabs already in the window stay where they are.
          action: () =>
            run(() =>
              moveToWindow(
                targetTabs.filter((tab) => tab.windowId !== win.id).map((tab) => tab.id),
                win.id,
              ),
            ),
        })),
      ],
    },
    'separator',
    {
      label: count > 1 ? t('closeTabs', count) : t('closeTab'),
      danger: true,
      action: () => closeTargets(row.isConnected ? row : rowOfTab(Number(row.dataset.tabId))),
    },
  ];
}

/** Chrome's tab group colors, in the order its own color picker uses. */
const GROUP_COLORS: readonly { color: GroupColor; label: MessageKey }[] = [
  { color: 'grey', label: 'colorGrey' },
  { color: 'blue', label: 'colorBlue' },
  { color: 'red', label: 'colorRed' },
  { color: 'yellow', label: 'colorYellow' },
  { color: 'green', label: 'colorGreen' },
  { color: 'pink', label: 'colorPink' },
  { color: 'purple', label: 'colorPurple' },
  { color: 'cyan', label: 'colorCyan' },
  { color: 'orange', label: 'colorOrange' },
];

function buildGroupMenu(groupId: number): MenuEntry[] {
  const current = state.snapshot?.groups.get(groupId)?.color;
  return [
    { label: t('renameGroup'), hint: 'F2', action: () => startRename(groupId) },
    {
      label: t('changeColor'),
      submenu: GROUP_COLORS.map(({ color, label }) => ({
        label: t(label),
        swatch: `var(--g-${color})`,
        hint: color === current ? '✓' : undefined,
        disabled: color === current,
        action: () => run(() => setGroupColor(groupId, color)),
      })),
    },
    'separator',
    { label: t('ungroup'), action: () => run(() => dissolveGroup(groupId)) },
  ];
}

/** Where to open a context menu: the pointer, or under `el` for the menu key / Shift+F10, which report (0, 0). */
function menuPoint(event: MouseEvent, el: HTMLElement): [number, number] {
  if (event.clientX !== 0 || event.clientY !== 0) return [event.clientX, event.clientY];
  const rect = el.getBoundingClientRect();
  return [rect.left + 16, rect.bottom];
}

listEl.addEventListener('contextmenu', (event) => {
  // Shift+right-click keeps Chrome's own menu (with 検証 for DevTools).
  if (event.shiftKey) return;
  const target = event.target instanceof Element ? event.target : null;

  const groupHeader = target?.closest<HTMLElement>('.group-header');
  if (groupHeader) {
    if (target?.closest('.group-title-input')) return; // the text field keeps its own menu
    event.preventDefault();
    groupHeader.focus({ preventScroll: true });
    const groupId = Number(groupHeader.dataset.groupId);
    openMenu(buildGroupMenu(groupId), ...menuPoint(event, groupHeader));
    return;
  }

  const row = tabRowOf(target);
  if (!row) return;
  event.preventDefault();

  // Right-clicking outside the selection makes that row the selection, as in file managers.
  const tabId = Number(row.dataset.tabId);
  if (!state.selection.has(tabId)) {
    state.selection.select(tabId);
    applySelection();
  }
  row.focus({ preventScroll: true });
  openMenu(
    buildTabMenu(state.selection.inOrder(state.order), Number(row.dataset.windowId), row),
    ...menuPoint(event, row),
  );
});

// ---------- group rename ----------

const groupHeaderOf = (groupId: number): HTMLElement | null =>
  listEl.querySelector<HTMLElement>(`.group-header[data-group-id="${groupId}"]`);

/** Edit a group's name in place: Enter or leaving the field saves, Esc cancels. */
function startRename(groupId: number): void {
  const header = groupHeaderOf(groupId);
  const titleEl = header?.querySelector<HTMLElement>('.group-title');
  if (!header || !titleEl) return;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'group-title-input';
  input.value = state.snapshot?.groups.get(groupId)?.title ?? '';
  input.placeholder = t('groupName');
  input.setAttribute('aria-label', t('groupName'));
  input.spellcheck = false;

  // While editing, a re-render would throw the field away; hold renders until done.
  state.renaming = true;
  titleEl.replaceWith(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    state.renaming = false;
    const title = input.value.trim();
    if (save && title !== (state.snapshot?.groups.get(groupId)?.title ?? '')) {
      run(() => renameGroup(groupId, title));
    }
    input.replaceWith(titleEl);
    if (save) titleEl.textContent = title || t('unnamedGroup');
    if (state.renderPending) render();
    groupHeaderOf(groupId)?.focus({ preventScroll: true });
  };

  input.addEventListener('keydown', (event) => {
    event.stopPropagation(); // keep list shortcuts (Space, Enter, Delete…) out of the field
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
  // Clicks in the field must not collapse the group.
  for (const type of ['click', 'dblclick', 'mousedown'] as const) {
    input.addEventListener(type, (event) => event.stopPropagation());
  }
}

// Double click switches to the tab.
listEl.addEventListener('dblclick', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const row = tabRowOf(target);
  if (!row || target?.closest('.close')) return;
  run(() => activateTab(Number(row.dataset.tabId), Number(row.dataset.windowId)));
});

// Middle click closes a tab, as on the tab strip.
listEl.addEventListener('mousedown', (event) => {
  if (event.button === 1 && tabRowOf(event.target)) event.preventDefault(); // no autoscroll
});
listEl.addEventListener('auxclick', (event) => {
  const row = tabRowOf(event.target);
  if (event.button === 1 && row) {
    event.preventDefault();
    run(() => closeTabs([Number(row.dataset.tabId)]));
  }
});

listEl.addEventListener('keydown', (event) => {
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (!target) return;
  const ctrl = event.ctrlKey || event.metaKey;

  const row = tabRowOf(target);
  if (!row) {
    // Window and group headers.
    if ((event.key === 'Enter' || event.key === ' ') && target.matches('.group-header, .window-header')) {
      event.preventDefault();
      target.click();
    } else if (event.key === 'F2' && target.matches('.group-header')) {
      event.preventDefault();
      startRename(Number(target.dataset.groupId));
    }
    return;
  }
  const tabId = Number(row.dataset.tabId);

  switch (event.key) {
    case 'Enter':
      event.preventDefault();
      run(() => activateTab(tabId, Number(row.dataset.windowId)));
      break;
    case ' ':
      event.preventDefault();
      state.selection.toggle(tabId);
      applySelection();
      break;
    case 'Delete':
      event.preventDefault();
      closeTargets(row);
      break;
    case 'Escape':
      if (state.selection.size > 0) {
        event.preventDefault();
        state.selection.clear();
        applySelection();
      }
      break;
    case 'ArrowDown':
    case 'ArrowUp': {
      event.preventDefault();
      const rows = rowsShown();
      const i = rows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1);
      if (i < 0) {
        searchEl.focus();
        break;
      }
      const next = rows[i];
      if (!next) break;
      next.focus();
      const nextId = Number(next.dataset.tabId);
      // Shift extends the selection; Ctrl moves the focus only.
      if (event.shiftKey) {
        if (state.selection.size === 0) state.selection.select(tabId);
        state.selection.extendTo(nextId, rowIdsShown());
      } else if (!ctrl) {
        state.selection.select(nextId);
      }
      applySelection();
      break;
    }
    default:
      if (ctrl && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        state.selection.selectAll(rowIdsShown());
        applySelection();
      } else if (ctrl && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        copyTargets(row);
      }
  }
});

// Clicking a panel in an unfocused window fires windows.onFocusChanged right on
// mousedown, so hold renders until the click has been handled.
listEl.addEventListener('pointerdown', () => {
  state.pressing = true;
});
const releasePress = () => {
  if (!state.pressing) return;
  state.pressing = false;
  // pointerup comes before click in the same task; render after the click.
  setTimeout(() => {
    if (state.renderPending) render();
  }, 0);
};
window.addEventListener('pointerup', releasePress);
// A drag start fires pointercancel; from then on `dragging` holds renders.
window.addEventListener('pointercancel', releasePress);
window.addEventListener('blur', releasePress);

/** A drag from a selected row carries the whole selection; from any other row, that row only. */
function dragPayload(row: HTMLElement): DragPayload {
  const tabId = Number(row.dataset.tabId);
  const ids = state.selection.has(tabId) ? state.selection.inOrder(state.order) : [tabId];
  const tabs = tabsOf(ids);
  return {
    tabIds: tabs.map((tab) => tab.id),
    urls: tabs.map((tab) => tab.url).filter((url) => url !== ''),
    windowIds: [...new Set(tabs.map((tab) => tab.windowId))],
  };
}

setupDnd({
  root: listEl,
  newWindowZone: newWindowZoneEl,
  canDropOnRows: () => state.sortKey === 'index',
  payloadFor: dragPayload,
  onDrop: (tabIds, target) => run(() => moveTabsTo(tabIds, target)),
  onDraggingChange: (dragging) => {
    state.dragging = dragging;
    if (!dragging && state.renderPending) render();
  },
});

// ---------- start ----------

async function init(): Promise<void> {
  const [current] = await Promise.all([chrome.windows.getCurrent(), loadSettings()]);
  state.currentWindowId = current.id ?? chrome.windows.WINDOW_ID_NONE;
  subscribe(() => run(refresh));
  await refresh();
}

run(async () => {
  await initAppearance();
});
run(init);
