import type { XtformDocument, XtformNode } from './types';

// === DRAFT RENDERING (spec/xtdraft-format.md) ===
// Shared by every component renderer: a color class on the item's outer
// wrapper based on `changes.status`, plus the status badge that opens the
// item's Accept/Reject popup (see `setupStatusBadges` in index.ts).

/** Escapes text for safe insertion into HTML text and double-quoted attribute values. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Color class for an item with a pending draft status. */
export function draftStatusClass(node: XtformNode | XtformDocument): string {
  switch (node.changes?.status) {
    case 'added': return ' xtform-draft-added';
    case 'removed': return ' xtform-draft-removed';
    case 'modified': return ' xtform-draft-modified';
    default: return '';
  }
}

// Inline status badge ("A" / "R" / "M") — see `setupStatusBadges` for what
// clicking it does.
export function draftStatusBadgeHtml(node: XtformNode | XtformDocument): string {
  const status = node.changes?.status;
  if (!status) {
    return '';
  }

  const letter = status === 'added' ? 'A' : status === 'removed' ? 'R' : 'M';
  const title = status === 'added' ? 'Added' : status === 'removed' ? 'Removed' : 'Modified';

  return ` <button type="button" class="xtform-status-badge xtform-status-badge-${status}" data-uuid="${node.uuid}" title="${title}">${letter}</button>`;
}
