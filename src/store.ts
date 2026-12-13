import { NO_GROUP, type GroupItem, type Snapshot, type TabItem, type WindowItem } from './types';

function toTabItem(tab: chrome.tabs.Tab): TabItem | null {
  if (tab.id === undefined || tab.id === chrome.tabs.TAB_ID_NONE) return null;
  return {
    id: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    title: tab.title ?? '',
    url: tab.url ?? tab.pendingUrl ?? '',
    pinned: tab.pinned,
    active: tab.active,
    groupId: tab.groupId ?? NO_GROUP,
    lastAccessed: tab.lastAccessed ?? 0,
    audible: tab.audible ?? false,
    muted: tab.mutedInfo?.muted ?? false,
    discarded: tab.discarded,
    loading: tab.status === 'loading',
  };
}

export async function fetchSnapshot(): Promise<Snapshot> {
  const [windows, groups] = await Promise.all([
    chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }),
    chrome.tabGroups.query({}),
  ]);

  const windowItems: WindowItem[] = windows
    .filter((w): w is chrome.windows.Window & { id: number } => w.id !== undefined)
    .map((w) => ({
      id: w.id,
      focused: w.focused,
      tabs: (w.tabs ?? [])
        .map(toTabItem)
        .filter((t): t is TabItem => t !== null)
        .toSorted((a, b) => a.index - b.index),
    }));

  const groupMap = new Map<number, GroupItem>();
  for (const g of groups) {
    groupMap.set(g.id, {
      id: g.id,
      windowId: g.windowId,
      title: g.title ?? '',
      color: g.color,
      collapsed: g.collapsed,
    });
  }

  return { windows: windowItems, groups: groupMap };
}

/**
 * Call `onChange` (debounced) whenever tabs, windows or groups change.
 * Refetching the whole state is simpler and sturdier than tracking diffs.
 */
export function subscribe(onChange: () => void, delayMs = 50): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(onChange, delayMs);
  };

  // Every listener ignores the event arguments, so a no-argument callback fits all of them.
  const events: { addListener(callback: () => void): void }[] = [
    chrome.tabs.onCreated,
    chrome.tabs.onRemoved,
    chrome.tabs.onUpdated,
    chrome.tabs.onMoved,
    chrome.tabs.onActivated,
    chrome.tabs.onAttached,
    chrome.tabs.onDetached,
    chrome.tabs.onReplaced,
    chrome.windows.onCreated,
    chrome.windows.onRemoved,
    chrome.windows.onFocusChanged,
    chrome.tabGroups.onCreated,
    chrome.tabGroups.onUpdated,
    chrome.tabGroups.onRemoved,
    chrome.tabGroups.onMoved,
  ];
  for (const event of events) event.addListener(schedule);
}
