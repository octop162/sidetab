import { describe, expect, it } from 'vitest';
import { compareTabs, filterSegments, hostnameOf, planReorder, segmentTabs, sortSegments } from './sort';
import { NO_GROUP, type Move, type Segment, type SortKey, type TabItem } from './types';

let nextId = 1;
function tab(partial: Partial<TabItem> & { index: number }): TabItem {
  return {
    id: nextId++,
    windowId: 1,
    title: '',
    url: '',
    pinned: false,
    active: false,
    groupId: NO_GROUP,
    lastAccessed: 0,
    audible: false,
    muted: false,
    discarded: false,
    loading: false,
    ...partial,
  };
}

const ids = (tabs: readonly TabItem[]) => tabs.map((t) => t.id);
const titles = (seg: Segment) => seg.tabs.map((t) => t.title);

/** Apply moves the way chrome.tabs.move does within one window. */
function simulate(tabs: readonly TabItem[], moves: readonly Move[]): number[] {
  const order = tabs.toSorted((a, b) => a.index - b.index).map((t) => t.id);
  for (const { tabId, index } of moves) {
    order.splice(order.indexOf(tabId), 1);
    order.splice(index, 0, tabId);
  }
  return order;
}

function sampleWindow(): TabItem[] {
  return [
    tab({ index: 0, pinned: true, title: 'Zulip', url: 'https://zulip.com/', lastAccessed: 5 }),
    tab({ index: 1, pinned: true, title: 'Calendar', url: 'https://calendar.google.com/', lastAccessed: 9 }),
    tab({ index: 2, title: 'beta', url: 'https://www.b.example/', lastAccessed: 3 }),
    tab({ index: 3, title: 'Alpha', url: 'https://a.example/x', lastAccessed: 8 }),
    tab({ index: 4, groupId: 7, title: 'item 10', url: 'https://c.example/', lastAccessed: 1 }),
    tab({ index: 5, groupId: 7, title: 'item 2', url: 'https://a.example/', lastAccessed: 6 }),
    tab({ index: 6, groupId: 7, title: 'item 1', url: 'https://b.example/', lastAccessed: 7 }),
    tab({ index: 7, title: 'delta', url: 'https://d.example/', lastAccessed: 2 }),
    tab({ index: 8, title: 'charlie', url: 'https://a.example/y', lastAccessed: 4 }),
  ];
}

describe('hostnameOf', () => {
  it('strips www and handles unparsable URLs', () => {
    expect(hostnameOf('https://www.example.com/path')).toBe('example.com');
    expect(hostnameOf('chrome://extensions/')).toBe('extensions');
    expect(hostnameOf('')).toBe('');
  });
});

describe('segmentTabs', () => {
  it('splits pinned, group and loose runs in index order', () => {
    const tabs = sampleWindow().toReversed();
    const segs = segmentTabs(tabs);
    expect(segs.map((s) => [s.kind, s.groupId, s.tabs.length])).toEqual([
      ['pinned', NO_GROUP, 2],
      ['loose', NO_GROUP, 2],
      ['group', 7, 3],
      ['loose', NO_GROUP, 2],
    ]);
  });

  it('keeps adjacent groups apart', () => {
    const segs = segmentTabs([
      tab({ index: 0, groupId: 1 }),
      tab({ index: 1, groupId: 2 }),
      tab({ index: 2, groupId: 2 }),
    ]);
    expect(segs.map((s) => s.groupId)).toEqual([1, 2]);
  });
});

describe('sortSegments', () => {
  const segs = segmentTabs(sampleWindow());

  it('sorts by title inside each segment, numbers naturally', () => {
    const sorted = sortSegments(segs, 'title');
    expect(sorted.map(titles)).toEqual([
      ['Calendar', 'Zulip'],
      ['Alpha', 'beta'],
      ['item 1', 'item 2', 'item 10'],
      ['charlie', 'delta'],
    ]);
  });

  it('sorts by domain, then title', () => {
    const sorted = sortSegments(segs, 'domain');
    expect(sorted.map(titles)).toEqual([
      ['Calendar', 'Zulip'],
      ['Alpha', 'beta'],
      ['item 2', 'item 1', 'item 10'],
      ['charlie', 'delta'],
    ]);
  });

  it('sorts by last access, newest first', () => {
    const sorted = sortSegments(segs, 'lastAccessed');
    expect(sorted.map(titles)).toEqual([
      ['Calendar', 'Zulip'],
      ['Alpha', 'beta'],
      ['item 1', 'item 2', 'item 10'],
      ['charlie', 'delta'],
    ]);
  });

  it('keeps tab order for index and does not mutate the input', () => {
    const before = segs.map((s) => ids(s.tabs));
    sortSegments(segs, 'title');
    expect(segs.map((s) => ids(s.tabs))).toEqual(before);
    expect(sortSegments(segs, 'index').map((s) => ids(s.tabs))).toEqual(before);
  });

  it('breaks ties by index', () => {
    const cmp = compareTabs('title');
    const a = tab({ index: 3, title: 'same' });
    const b = tab({ index: 1, title: 'same' });
    expect([a, b].toSorted(cmp)).toEqual([b, a]);
  });
});

describe('filterSegments', () => {
  const segs = segmentTabs(sampleWindow());

  it('matches title or URL, case-insensitively, all terms', () => {
    expect(filterSegments(segs, 'ITEM').map(titles)).toEqual([['item 10', 'item 2', 'item 1']]);
    expect(filterSegments(segs, 'a.example').map(titles)).toEqual([['Alpha'], ['item 2'], ['charlie']]);
    expect(filterSegments(segs, 'item a.example').map(titles)).toEqual([['item 2']]);
  });

  it('returns everything for an empty query', () => {
    expect(filterSegments(segs, '   ')).toHaveLength(segs.length);
  });
});

describe('planReorder', () => {
  const keys: SortKey[] = ['title', 'domain', 'lastAccessed'];

  for (const key of keys) {
    it(`produces the ${key} order and stays inside each segment`, () => {
      const tabs = sampleWindow();
      const segs = segmentTabs(tabs);
      const moves = planReorder(segs, key);
      const expected = sortSegments(segs, key).flatMap((s) => ids(s.tabs));
      expect(simulate(tabs, moves)).toEqual(expected);

      // Every move lands inside the index range of the segment the tab came from.
      for (const move of moves) {
        const seg = segs.find((s) => s.tabs.some((t) => t.id === move.tabId))!;
        const start = seg.tabs[0].index;
        expect(move.index).toBeGreaterThanOrEqual(start);
        expect(move.index).toBeLessThan(start + seg.tabs.length);
      }
    });
  }

  it('does nothing when already in order', () => {
    const tabs = sampleWindow();
    expect(planReorder(segmentTabs(tabs), 'index')).toEqual([]);
    const sorted = sortSegments(segmentTabs(tabs), 'title')
      .flatMap((s) => s.tabs)
      .map((t, index) => ({ ...t, index }));
    expect(planReorder(segmentTabs(sorted), 'title')).toEqual([]);
  });
});
