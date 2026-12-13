import { NO_GROUP, type Move, type Segment, type SortKey, type TabItem } from './types';

// The default locale follows the browser's UI language.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Hostname without a leading "www.", or '' when the URL cannot be parsed. */
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

const labelOf = (tab: TabItem): string => tab.title || tab.url;

export function compareTabs(key: SortKey): (a: TabItem, b: TabItem) => number {
  switch (key) {
    case 'index':
      return (a, b) => a.index - b.index;
    case 'title':
      return (a, b) => collator.compare(labelOf(a), labelOf(b)) || a.index - b.index;
    case 'domain':
      return (a, b) =>
        collator.compare(hostnameOf(a.url), hostnameOf(b.url)) ||
        collator.compare(labelOf(a), labelOf(b)) ||
        a.index - b.index;
    case 'lastAccessed':
      return (a, b) => b.lastAccessed - a.lastAccessed || a.index - b.index;
  }
}

/**
 * Split one window's tabs into contiguous runs: the pinned run, each tab group,
 * and each run of ungrouped tabs between them.
 */
export function segmentTabs(tabs: readonly TabItem[]): Segment[] {
  const ordered = tabs.toSorted((a, b) => a.index - b.index);
  const segments: Segment[] = [];
  for (const tab of ordered) {
    const kind: Segment['kind'] = tab.pinned ? 'pinned' : tab.groupId !== NO_GROUP ? 'group' : 'loose';
    const groupId = kind === 'group' ? tab.groupId : NO_GROUP;
    const last = segments.at(-1);
    if (last && last.kind === kind && last.groupId === groupId) {
      last.tabs.push(tab);
    } else {
      segments.push({ kind, groupId, tabs: [tab] });
    }
  }
  return segments;
}

/** Sort the tabs inside each segment; the segments themselves keep their order. */
export function sortSegments(segments: readonly Segment[], key: SortKey): Segment[] {
  const cmp = compareTabs(key);
  return segments.map((seg) => ({ ...seg, tabs: seg.tabs.toSorted(cmp) }));
}

export function normalizeQuery(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** Every whitespace-separated term must appear in the title or the URL. */
export function matchesQuery(tab: TabItem, terms: readonly string[]): boolean {
  if (terms.length === 0) return true;
  const haystack = `${tab.title}\n${tab.url}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

/** Keep only matching tabs and drop segments left empty. */
export function filterSegments(segments: readonly Segment[], query: string): Segment[] {
  const terms = normalizeQuery(query);
  if (terms.length === 0) return [...segments];
  return segments
    .map((seg) => ({ ...seg, tabs: seg.tabs.filter((t) => matchesQuery(t, terms)) }))
    .filter((seg) => seg.tabs.length > 0);
}

/**
 * The chrome.tabs.move calls (run in order) that put each segment of one window
 * into `key` order. Segments must come from segmentTabs on a fresh snapshot, so
 * each one covers a contiguous index range.
 */
export function planReorder(segments: readonly Segment[], key: SortKey): Move[] {
  const cmp = compareTabs(key);
  const moves: Move[] = [];
  for (const seg of segments) {
    if (seg.tabs.length < 2) continue;
    const start = Math.min(...seg.tabs.map((t) => t.index));
    const current = seg.tabs.toSorted((a, b) => a.index - b.index).map((t) => t.id);
    const target = seg.tabs.toSorted(cmp).map((t) => t.id);
    target.forEach((id, k) => {
      if (current[k] === id) return;
      moves.push({ tabId: id, index: start + k });
      current.splice(current.indexOf(id), 1);
      current.splice(k, 0, id);
    });
  }
  return moves;
}
