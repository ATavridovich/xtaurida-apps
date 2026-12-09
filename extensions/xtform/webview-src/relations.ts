/// <reference lib="dom" />
import { RelationHolder, collectRelations } from '../src/relations';
import { escapeHtml } from './htmlHelpers';

/** A relation as the host resolved it for the dropdown. */
export interface RelationMenuItem {
  type: string;
  to: string;
  /** Absent when the target could not be found. */
  kind?: 'xtform' | 'file';
  label?: string;
}

const LABEL_SELECTOR = ':scope > .xtform-label, :scope > .xtform-section-label, :scope > summary, :scope > .xtform-tab-label, .xtform-form-title';

/**
 * Adds a relations button (a link icon with the number of relations) to the
 * heading of every item that has relations. Buttons are plain DOM additions
 * after a render, so every component, custom view and table column gets one
 * without its renderer knowing about relations.
 */
export function decorateRelations(root: ParentNode, doc: RelationHolder, onClick: (uuid: string, anchor: HTMLElement) => void): void {
  for (const [uuid, relations] of Object.entries(collectRelations(doc))) {
    const host = root.querySelector<HTMLElement>(`.xtform-component[data-uuid="${CSS.escape(uuid)}"]`);
    if (!host) {
      continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'xtform-relations-btn';
    button.dataset.relationsUuid = uuid;
    button.title = `Relations (${relations.length})`;
    button.textContent = `🔗 ${relations.length}`;
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      onClick(uuid, button);
    });
    (host.querySelector<HTMLElement>(LABEL_SELECTOR) ?? host).appendChild(button);
  }
}

/** Builds the dropdown content: one entry per relation, unresolved ones disabled. */
export function relationsMenuHtml(items: readonly RelationMenuItem[], asmFound: boolean): string {
  if (!asmFound) {
    return '<div class="xtform-relations-note">ASM database (.xtaurida/asm.db) not found</div>';
  }
  return items.map(item => {
    const kind = item.kind === 'file' ? 'file' : item.kind === 'xtform' ? 'form' : 'unresolved';
    const title = item.label ?? item.to;
    return `<button type="button" class="xtform-relations-item${item.kind ? '' : ' unresolved'}" data-to="${escapeHtml(item.to)}"${item.kind ? '' : ' disabled'}>`
      + `<span class="xtform-relations-type">${escapeHtml(item.type || 'related')}</span>`
      + `<span class="xtform-relations-target">${escapeHtml(title)}</span>`
      + `<span class="xtform-relations-kind">${kind}</span></button>`;
  }).join('');
}
