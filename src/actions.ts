import { planReorder, segmentTabs } from './sort';
import { fetchSnapshot } from './store';
import { NO_GROUP, type Segment, type SortKey } from './types';

export async function activateTab(tabId: number, windowId: number): Promise<void> {
  await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(windowId, { focused: true });
}

export async function closeTabs(tabIds: readonly number[]): Promise<void> {
  if (tabIds.length === 0) return;
  await chrome.tabs.remove([...tabIds]);
}

export async function setGroupCollapsed(groupId: number, collapsed: boolean): Promise<void> {
  await chrome.tabGroups.update(groupId, { collapsed });
}

export async function renameGroup(groupId: number, title: string): Promise<void> {
  await chrome.tabGroups.update(groupId, { title });
}

export async function setGroupColor(groupId: number, color: chrome.tabGroups.TabGroup['color']): Promise<void> {
  await chrome.tabGroups.update(groupId, { color });
}

/** Dissolve a group: its tabs stay open, just ungrouped. */
export async function dissolveGroup(groupId: number): Promise<void> {
  const tabs = await chrome.tabs.query({ groupId });
  const ids = nonEmpty(tabs.flatMap((t) => (t.id === undefined ? [] : [t.id])));
  if (ids) await chrome.tabs.ungroup(ids);
}

/** The non-empty tuple the tab group APIs want, or null for an empty list. */
function nonEmpty(ids: readonly number[]): [number, ...number[]] | null {
  const [first, ...rest] = ids;
  return first === undefined ? null : [first, ...rest];
}

export async function duplicateTabs(tabIds: readonly number[]): Promise<void> {
  await Promise.all(tabIds.map((id) => chrome.tabs.duplicate(id)));
}

/**
 * Get tabs ready to join a group in `windowId`: pinned tabs cannot be grouped,
 * so unpin them, and bring tabs from other windows over.
 */
async function prepareForGroup(tabIds: readonly number[], windowId: number): Promise<void> {
  const tabs = await getTabs(tabIds);
  await Promise.all(tabs.filter(({ tab }) => tab.pinned).map(({ id }) => chrome.tabs.update(id, { pinned: false })));
  const outside = tabs.filter(({ tab }) => tab.windowId !== windowId).map(({ id }) => id);
  if (outside.length > 0) await chrome.tabs.move(outside, { windowId, index: -1 });
}

/** Fresh tab state, paired with the id it was asked for. */
async function getTabs(tabIds: readonly number[]): Promise<{ id: number; tab: chrome.tabs.Tab }[]> {
  return Promise.all(tabIds.map(async (id) => ({ id, tab: await chrome.tabs.get(id) })));
}

/** Put the tabs into a new group in `windowId`. */
export async function groupIntoNew(tabIds: readonly number[], windowId: number): Promise<void> {
  const ids = nonEmpty(tabIds);
  if (!ids) return;
  await prepareForGroup(ids, windowId);
  await chrome.tabs.group({ tabIds: ids, createProperties: { windowId } });
}

export async function addToGroup(tabIds: readonly number[], groupId: number): Promise<void> {
  const ids = nonEmpty(tabIds);
  if (!ids) return;
  const group = await chrome.tabGroups.get(groupId);
  await prepareForGroup(ids, group.windowId);
  await chrome.tabs.group({ groupId, tabIds: ids });
}

export async function ungroupTabs(tabIds: readonly number[]): Promise<void> {
  const tabs = await getTabs(tabIds);
  const ids = nonEmpty(tabs.filter(({ tab }) => tab.groupId !== NO_GROUP).map(({ id }) => id));
  if (ids) await chrome.tabs.ungroup(ids);
}

/** Put the tabs of `segments` back into the group (or out of any group) they belonged to. */
async function repairGroups(windowId: number, segments: readonly Segment[]): Promise<void> {
  const tabs = await chrome.tabs.query({ windowId });
  const groupOf = new Map(tabs.map((t) => [t.id, t.groupId]));
  for (const seg of segments) {
    if (seg.kind === 'pinned') continue;
    const tabIds = nonEmpty(seg.tabs.filter((t) => groupOf.get(t.id) !== seg.groupId).map((t) => t.id));
    if (!tabIds) continue;
    // Group changes move tabs, so they must not overlap.
    if (seg.kind === 'group') {
      // oxlint-disable-next-line no-await-in-loop
      await chrome.tabs.group({ groupId: seg.groupId, tabIds });
    } else {
      // oxlint-disable-next-line no-await-in-loop
      await chrome.tabs.ungroup(tabIds);
    }
  }
}

/**
 * Reorder the real tab strip of every window into `key` order. Only tabs inside
 * the same pinned run, group or ungrouped run swap places, so pinning and group
 * membership stay as they were.
 */
export async function applySortToTabStrip(key: SortKey): Promise<void> {
  const snapshot = await fetchSnapshot();
  for (const win of snapshot.windows) {
    const segments = segmentTabs(win.tabs);
    const moves = planReorder(segments, key);
    if (moves.length === 0) continue;
    // Each move's index assumes the moves before it are done, so run them in order.
    for (const move of moves) {
      // oxlint-disable-next-line no-await-in-loop
      await chrome.tabs.move(move.tabId, { index: move.index });
    }
    // oxlint-disable-next-line no-await-in-loop
    await repairGroups(win.id, segments);
  }
}

export type DropTarget =
  | { kind: 'tab'; tabId: number; position: 'before' | 'after' }
  | { kind: 'group'; groupId: number }
  | { kind: 'window'; windowId: number }
  | { kind: 'newWindow' };

async function setGroup(tabId: number, groupId: number): Promise<void> {
  const tab = await chrome.tabs.get(tabId);
  if (tab.pinned || tab.groupId === groupId) return;
  if (groupId === NO_GROUP) {
    await chrome.tabs.ungroup(tabId);
  } else {
    await chrome.tabs.group({ groupId, tabIds: tabId });
  }
}

/** Move the tabs, in this order, to the end of `windowId`, out of any group. */
export async function moveToWindow(tabIds: readonly number[], windowId: number): Promise<void> {
  if (tabIds.length === 0) return;
  await chrome.tabs.move([...tabIds], { windowId, index: -1 });
  await ungroupTabs(tabIds);
}

/** Open a new window holding the tabs, in this order. */
export async function moveToNewWindow(tabIds: readonly number[]): Promise<void> {
  const [first, ...rest] = tabIds;
  if (first === undefined) return;
  const win = await chrome.windows.create({ tabId: first });
  const windowId = win?.id;
  if (windowId === undefined) return;
  if (rest.length > 0) await chrome.tabs.move(rest, { windowId, index: -1 });
  await ungroupTabs(tabIds);
}

/** Move one tab next to another, taking on its pinning and group. */
async function moveBeside(tabId: number, refId: number, position: 'before' | 'after'): Promise<void> {
  const ref = await chrome.tabs.get(refId);
  let src = await chrome.tabs.get(tabId);
  // Bring a tab from another window over first, then pin or unpin it there: moving
  // between windows may not keep the pinning, and would clamp a pinned spot.
  if (src.windowId !== ref.windowId) {
    await chrome.tabs.move(tabId, { windowId: ref.windowId, index: -1 });
    src = await chrome.tabs.get(tabId);
  }
  // Dropping among pinned tabs pins the tab, and the other way round.
  if (src.pinned !== ref.pinned) await chrome.tabs.update(tabId, { pinned: ref.pinned });

  // Moving and pinning shift indices, so read both tabs again. They share a window now.
  const [moving, anchor] = await Promise.all([chrome.tabs.get(tabId), chrome.tabs.get(refId)]);
  let index = position === 'before' ? anchor.index : anchor.index + 1;
  // The index Chrome expects is the position after removal.
  if (moving.index < index) index -= 1;
  if (moving.index !== index) await chrome.tabs.move(tabId, { index });
  await setGroup(tabId, anchor.groupId ?? NO_GROUP);
}

/** Move tabs to where they were dropped in the side panel, across windows if needed. */
export async function moveTabsTo(tabIds: readonly number[], target: DropTarget): Promise<void> {
  switch (target.kind) {
    case 'window':
      await moveToWindow(tabIds, target.windowId);
      return;
    case 'newWindow':
      await moveToNewWindow(tabIds);
      return;
    case 'group':
      await addToGroup(tabIds, target.groupId);
      return;
    case 'tab': {
      // Dropping the tabs next to one of themselves leaves them where they are.
      if (tabIds.includes(target.tabId)) return;
      // The first tab goes next to the drop target, each next one after the one before,
      // so the tabs end up side by side in their order.
      let ref: { tabId: number; position: 'before' | 'after' } = target;
      for (const tabId of tabIds) {
        // oxlint-disable-next-line no-await-in-loop
        await moveBeside(tabId, ref.tabId, ref.position);
        ref = { tabId, position: 'after' };
      }
      return;
    }
  }
}
