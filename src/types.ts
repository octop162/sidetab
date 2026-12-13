export type SortKey = 'index' | 'title' | 'domain' | 'lastAccessed';

export const SORT_KEYS: readonly SortKey[] = ['index', 'title', 'domain', 'lastAccessed'];

/** Group id Chrome uses for "not in a group" (chrome.tabGroups.TAB_GROUP_ID_NONE). */
export const NO_GROUP = -1;

export type GroupColor = `${chrome.tabGroups.Color}`;

export interface TabItem {
  id: number;
  windowId: number;
  index: number;
  title: string;
  url: string;
  pinned: boolean;
  active: boolean;
  groupId: number;
  lastAccessed: number;
  audible: boolean;
  muted: boolean;
  discarded: boolean;
  loading: boolean;
}

export interface GroupItem {
  id: number;
  windowId: number;
  title: string;
  color: GroupColor;
  collapsed: boolean;
}

export interface WindowItem {
  id: number;
  focused: boolean;
  /** Tabs ordered by index. */
  tabs: TabItem[];
}

export interface Snapshot {
  windows: WindowItem[];
  groups: Map<number, GroupItem>;
}

/**
 * A contiguous run of tabs in one window that may be reordered among themselves
 * without breaking Chrome's constraints (pinned tabs first, groups contiguous).
 */
export interface Segment {
  kind: 'pinned' | 'group' | 'loose';
  /** The group id for kind 'group', otherwise NO_GROUP. */
  groupId: number;
  tabs: TabItem[];
}

export interface Move {
  tabId: number;
  index: number;
}
