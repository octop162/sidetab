import { t } from './i18n';
import type { GroupItem, Segment, TabItem } from './types';

export interface WindowView {
  id: number;
  /** 1-based number shown in the header. */
  number: number;
  isCurrent: boolean;
  collapsed: boolean;
  activeTitle: string;
  totalCount: number;
  segments: Segment[];
}

export interface ViewModel {
  windows: WindowView[];
  groups: ReadonlyMap<number, GroupItem>;
  /** While searching, collapsed groups are shown expanded. */
  searching: boolean;
  /** Tab rows and group headers accept drops only in tab order. */
  dropOnRows: boolean;
}

const ICONS = {
  chevron:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7m0-7l-7 7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  pin: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 1.5l4 4-2 .8-2.6 2.6.4 3.1-1.3 1.3L6.3 10.6 2.5 14.4l-.9-.9 3.8-3.8L2.7 7l1.3-1.3 3.1.4 2.6-2.6z" fill="currentColor"/></svg>',
  audible:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h3l4-3v10l-4-3H2z" fill="currentColor"/><path d="M11 5.5a3.5 3.5 0 010 5M12.8 3.5a6 6 0 010 9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  muted:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h3l4-3v10l-4-3H2z" fill="currentColor"/><path d="M11 6l4 4m0-4l-4 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
} as const;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; text?: string; html?: string; title?: string; dataset?: Record<string, string> } = {},
  children: (Node | null)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.html !== undefined) node.innerHTML = props.html;
  if (props.title) node.title = props.title;
  if (props.dataset) Object.assign(node.dataset, props.dataset);
  for (const child of children) if (child) node.append(child);
  return node;
}

export function faviconUrl(pageUrl: string): string {
  const url = new URL(chrome.runtime.getURL('/_favicon/'));
  url.searchParams.set('pageUrl', pageUrl);
  url.searchParams.set('size', '32');
  return url.toString();
}

function renderTab(tab: TabItem): HTMLElement {
  const classes = ['tab'];
  if (tab.active) classes.push('active');
  if (tab.pinned) classes.push('pinned');
  if (tab.discarded) classes.push('discarded');
  if (tab.loading) classes.push('loading');

  const favicon = el('img', { className: 'favicon' });
  favicon.src = faviconUrl(tab.url);
  favicon.alt = '';
  favicon.draggable = false;
  favicon.loading = 'lazy';

  const badges: (Node | null)[] = [];
  if (tab.pinned) badges.push(el('span', { className: 'badge pin', html: ICONS.pin, title: t('pinned') }));
  if (tab.muted) badges.push(el('span', { className: 'badge muted', html: ICONS.muted, title: t('muted') }));
  else if (tab.audible)
    badges.push(el('span', { className: 'badge audible', html: ICONS.audible, title: t('playing') }));

  const row = el(
    'div',
    {
      className: classes.join(' '),
      title: tab.url ? `${tab.title}\n${tab.url}` : tab.title,
      dataset: { tabId: String(tab.id), windowId: String(tab.windowId), url: tab.url },
    },
    [
      favicon,
      el('span', { className: 'title', text: tab.title || tab.url || t('untitled') }),
      ...badges,
      el('button', { className: 'close', html: ICONS.close, title: t('closeTab') }),
    ],
  );
  row.draggable = true;
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  return row;
}

function renderSegment(seg: Segment, vm: ViewModel): HTMLElement {
  const rows = seg.tabs.map(renderTab);
  if (seg.kind !== 'group') {
    return el('div', { className: `segment ${seg.kind}` }, rows);
  }

  const group = vm.groups.get(seg.groupId);
  const collapsed = (group?.collapsed ?? false) && !vm.searching;
  const header = el(
    'div',
    {
      className: 'group-header',
      title: t(collapsed ? 'expandGroup' : 'collapseGroup'),
      dataset: { groupId: String(seg.groupId), collapsed: String(collapsed) },
    },
    [
      el('span', { className: 'chevron', html: ICONS.chevron }),
      el('span', { className: 'group-title', text: group?.title || t('unnamedGroup') }),
      el('span', { className: 'count', text: String(seg.tabs.length) }),
    ],
  );
  header.tabIndex = 0;
  header.setAttribute('role', 'button');
  header.setAttribute('aria-expanded', String(!collapsed));

  return el('div', { className: `segment group g-${group?.color ?? 'grey'}${collapsed ? ' collapsed' : ''}` }, [
    header,
    collapsed ? null : el('div', { className: 'group-body' }, rows),
  ]);
}

function renderWindow(win: WindowView, vm: ViewModel): HTMLElement {
  const shown = win.segments.reduce((n, seg) => n + seg.tabs.length, 0);
  const countText = vm.searching ? `${shown}/${win.totalCount}` : String(win.totalCount);

  const header = el(
    'div',
    {
      className: 'window-header',
      title: t(win.collapsed ? 'expandWindow' : 'collapseWindow'),
      dataset: { windowId: String(win.id) },
    },
    [
      el('span', { className: 'chevron', html: ICONS.chevron }),
      el('span', { className: 'window-name', text: t('windowName', win.number) }),
      win.isCurrent ? el('span', { className: 'tag', text: t('thisWindow') }) : null,
      el('span', { className: 'window-sub', text: win.activeTitle }),
      el('span', { className: 'count', text: countText }),
    ],
  );
  header.tabIndex = 0;
  header.setAttribute('role', 'button');
  header.setAttribute('aria-expanded', String(!win.collapsed));

  const classes = ['window'];
  if (win.isCurrent) classes.push('current');
  if (win.collapsed) classes.push('collapsed');

  return el('section', { className: classes.join(' '), dataset: { windowId: String(win.id) } }, [
    header,
    win.collapsed
      ? null
      : el(
          'div',
          { className: 'window-body' },
          win.segments.map((seg) => renderSegment(seg, vm)),
        ),
  ]);
}

export function renderList(container: HTMLElement, vm: ViewModel): void {
  const scrollTop = container.scrollTop;
  container.classList.toggle('drop-on-rows', vm.dropOnRows);

  const visible = vm.searching ? vm.windows.filter((w) => w.segments.length > 0) : vm.windows;
  if (visible.length === 0) {
    container.replaceChildren(el('p', { className: 'empty', text: t(vm.searching ? 'noMatches' : 'noTabs') }));
    return;
  }

  container.replaceChildren(...visible.map((w) => renderWindow(w, vm)));
  container.scrollTop = scrollTop;
}
