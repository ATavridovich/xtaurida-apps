import type { XtformAction, XtformNode } from '../types';
import { draftStatusBadgeHtml, draftStatusClass, escapeHtml } from '../htmlHelpers';
import { renderNode } from './registry';

export function renderSection(node: XtformNode): string {
  const childrenHtml = renderChildren(node.items);

  return `
    <div class="xtform-section xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<h2 class="xtform-section-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</h2>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <div class="xtform-section-content">
        ${childrenHtml}
      </div>
    </div>
  `;
}

export function renderCollapsibleSection(node: XtformNode): string {
  const childrenHtml = renderChildren(node.items);

  return `
    <details class="xtform-collapsible-section xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}" open>
      <summary>${node.label ? escapeHtml(node.label) : 'Collapsible Section'}${draftStatusBadgeHtml(node)}</summary>
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <div class="xtform-section-content">
        ${childrenHtml}
      </div>
    </details>
  `;
}

const STATUS_ICONS: Record<string, string> = { open: '○', closed: '✔', postponed: '⏸' };
const activeTab = new Map<string, string>();

/** Renders sibling nodes; hidden ones are skipped and consecutive Tabs become one tab group. */
export function renderChildren(items: XtformNode[] | undefined): string {
  const out: string[] = [];
  let run: XtformNode[] = [];
  const flush = (): void => {
    if (run.length > 0) {
      out.push(renderTabGroup(run));
    }
    run = [];
  };
  for (const node of items ?? []) {
    if (node.hidden === true) {
      continue;
    }
    if (node.type === 'Tab') {
      run.push(node);
      continue;
    }
    flush();
    out.push(renderNode(node));
  }
  flush();
  return out.join('\n');
}

/** A strip of tab buttons and the panel of each tab; only the active one is shown. */
function renderTabGroup(tabs: XtformNode[]): string {
  const key = tabs[0].uuid;
  const remembered = activeTab.get(key);
  const active = tabs.find(t => t.uuid === remembered) ?? tabs.find(t => t.status === 'open') ?? tabs[0];
  const buttons = tabs.map(t => {
    const icon = t.status && STATUS_ICONS[t.status]
      ? `<span class="xtform-tab-status status-${escapeHtml(t.status)}" title="${escapeHtml(t.status)}">${STATUS_ICONS[t.status]}</span> `
      : '';
    return `<button type="button" class="xtform-tab-btn${t === active ? ' active' : ''}" data-tab="${escapeHtml(t.uuid)}">${icon}${escapeHtml(t.label || 'Tab')}</button>`;
  }).join('');
  const panels = tabs.map(t => renderTab(t, t === active)).join('\n');
  return `<div class="xtform-tabs" data-tab-group="${escapeHtml(key)}"><div class="xtform-tab-strip" role="tablist">${buttons}</div>${panels}</div>`;
}

export function renderTab(node: XtformNode, active = true): string {
  return `
    <div class="xtform-tab xtform-component${draftStatusClass(node)}${active ? '' : ' xtform-tab-hidden'}" data-uuid="${node.uuid}" data-status="${escapeHtml(node.status ?? '')}">
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <div class="xtform-tab-content">
        ${renderChildren(node.items)}
      </div>
    </div>
  `;
}

/** Switches the tab of a group without redrawing the page; the choice is kept across redraws. */
export function wireTabGroups(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('.xtform-tabs').forEach(group => {
    const buttons = group.querySelectorAll<HTMLElement>(':scope > .xtform-tab-strip > .xtform-tab-btn');
    buttons.forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const uuid = btn.dataset.tab ?? '';
        activeTab.set(group.dataset.tabGroup ?? '', uuid);
        buttons.forEach(b => b.classList.toggle('active', b === btn));
        group.querySelectorAll<HTMLElement>(':scope > .xtform-tab').forEach(p => p.classList.toggle('xtform-tab-hidden', p.dataset.uuid !== uuid));
      });
    });
  });
}

/** The buttons under a discussion: the main actions, a "More" menu (left out when empty), then the fixed ones. */
export function renderActionRow(node: XtformNode): string {
  const actions = Array.isArray(node.actions) ? node.actions : [];
  const button = (a: XtformAction, extra = ''): string =>
    `<button type="button" class="xtform-action-btn${extra}" data-command="${escapeHtml(node.command ?? '')}" data-action="${escapeHtml(a.id)}">${escapeHtml(a.label)}</button>`;
  const main = actions.filter(a => (a.group ?? 'main') === 'main');
  const more = actions.filter(a => a.group === 'more');
  const always = actions.filter(a => a.group === 'always');
  const moreHtml = more.length > 0
    ? `<details class="xtform-action-more"><summary>More</summary><div class="xtform-action-more-list">${more.map(a => button(a)).join('')}</div></details>`
    : '';
  return `<div class="xtform-action-row xtform-component" data-uuid="${node.uuid}">${main.map(a => button(a)).join('')}${moreHtml}${always.map(a => button(a, ' always')).join('')}</div>`;
}
