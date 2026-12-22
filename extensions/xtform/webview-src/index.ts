// Webview script for XTForm editor - NEW YAML HIERARCHY FORMAT
// This script runs in the webview context and communicates with the extension

import * as YAML from 'yaml';
import { unflattenNode } from '../src/parsers/yamlParser';
import { normalizeOptionsText, parseOptions } from '../src/parsers/options';
import {
  CatalogSnapshot,
  ComponentPropertyDefinition,
  createNodeFromDefinition,
  getEditableProperties
} from '../src/components/definitions';
import { FormAction, InteractionFormActions, getInteractionActionsForForm } from '../src/formActions';

import type { XtformDocument, XtformNode, XtformTableRow } from './types';
import { draftStatusBadgeHtml, draftStatusClass, escapeHtml } from './htmlHelpers';
import './components'; // registers the renderers of every component type
import { renderChildren, wireTabGroups } from './components/containers';
import { ViewHost, mountRenderedViews, resetPendingMounts } from './components/registry';
import { ViewFile, loadViewFiles } from './views';
import { parseNodeType } from '../src/components/nodeType';
import { RelationMenuItem, decorateRelations, relationsMenuHtml } from './relations';

// The component catalog (palette, defaults, editable properties) is sent by the
// extension host with every 'update' message — see src/components/definitions.ts.
let catalog: CatalogSnapshot = { categories: [], commonProperties: [], components: [] };
let activePaletteCategory: string | null = null;

// Global state
let currentDoc: XtformDocument | null = null;
let selectedUuid: string | null = null;
const vscode = acquireVsCodeApi();
// Nonce of this script's own <script> element, reused for custom view scripts (see views.ts).
const scriptNonce = (document.currentScript as HTMLScriptElement | null)?.nonce ?? '';

// === QUICK ACTIONS MENU ===
// Populated from the extension host (see the 'update' message handler),
// which reads it from whichever extension(s) declare form quick-actions in
// their own manifest. No command list is hardcoded here — if nothing is
// declared (e.g. xTaurida Agent isn't installed), the menu button doesn't
// render at all.

let quickActions: FormAction[] = [];
let openQuickMenu: HTMLElement | null = null;

// === APPLY ACTION ===
// Universal — same command/title for every form type. Declared once by
// whichever extension owns it (see 'update' message handler); whether a
// given form actually shows the button is decided purely from the
// document's own `show_apply_action` flag in renderForm(), not here.

let applyAction: FormAction | null = null;

// === INTERACTION FORM ACTIONS ===
// Button sets for interaction forms (e.g. Clarify → Apply/Cancel), keyed by
// the document's root `form_kind`. Declared by whichever extension owns the
// commands (see 'update' message handler); the Viewer only renders the
// buttons and dispatches — the extension host passes the form's uri.

let interactionFormActions: InteractionFormActions = {};

function closeQuickMenu(): void {
  if (openQuickMenu) {
    openQuickMenu.remove();
    openQuickMenu = null;
  }
}

function toggleQuickMenu(anchor: HTMLElement): void {
  if (openQuickMenu) {
    closeQuickMenu();
    return;
  }

  const menu = document.createElement('div');
  menu.className = 'xtform-quick-menu';
  menu.innerHTML = quickActions.map(action =>
    `<button class="xtform-quick-menu-item" data-command="${escapeHtml(action.command)}">${escapeHtml(action.title)}</button>`
  ).join('');

  menu.querySelectorAll('.xtform-quick-menu-item').forEach(item => {
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      const command = (item as HTMLElement).getAttribute('data-command');
      if (command) {
        sendRunCommand(command);
      }
      closeQuickMenu();
    });
  });

  anchor.appendChild(menu);
  openQuickMenu = menu;
}

function sendRunCommand(command: string, args?: unknown[]): void {
  vscode.postMessage({ type: 'runCommand', command, args });
}

function sendRunInteractionAction(command: string): void {
  vscode.postMessage({ type: 'runInteractionAction', command });
}

// An ActionRow button: the command plus which action, and the tab it was pressed in.
function sendRunFormAction(command: string, action: string, tab: string): void {
  vscode.postMessage({ type: 'runFormAction', command, args: { action, tab } });
}

// === RENDERING FUNCTIONS ===

// === DRAFT RENDERING (spec/xtdraft-format.md) ===
// Applied by every render*() function below to whichever node it renders: a
// color class on the item's outer wrapper based on `changes.status`, plus a
// status badge (`draftStatusBadgeHtml`) that opens the item's Accept/
// Reject (or Apply/Reject) popup.

// The root document is a component like any other and can carry the same
// `changes.status` (see `XtformRootChanges`), so every function below that
// renders or resolves it accepts `XtformNode | XtformDocument`.

// Every added/removed/modified item is highlighted (`draftStatusClass`) and
// carries a small status badge — "A", "R" or "M" — right after its title
// (`draftStatusBadgeHtml`, wired into each render*() function's label
// markup). Clicking it opens that item's popup: the metadata popup
// (`openMetadataPopup`) for a `modified` item — see spec/xtdraft-format.md
// ("Modified fields"): a small dialog listing every field `changes.prev`
// carries a previous value for as a clickable prev/current toggle (default:
// current/proposed) — or the simpler status popup (`openAddedRemovedPopup`)
// for an `added`/`removed` item — see spec/xtdraft-format.md ("Added /
// Removed"). Both are built fresh each time and appended to `document.body`
// (not pre-rendered as part of the form: the metadata popup's per-field
// selection state is local and resets every time it's opened). Like the
// form-level "Accept All"/"Reject All" toolbar, every component-level
// Accept/Reject here is a mechanical write/revert this extension performs
// itself — see `sendAcceptModifiedField`/`sendCancelModifiedField`/
// `sendResolveAddedRemovedItem`/`sendAcceptAllChanges`/`sendRejectAllChanges`.

const MODIFIED_DIFF_FIELD_ORDER = ['label', 'description', 'options', 'width', 'align'] as const;

interface ModifiedEntry {
  key: string;
  prevValue: unknown;
  currValue: unknown;
}

function formatDiffValue(value: unknown, key: string): string {
  if (value === undefined || value === null || value === '') {
    return '""';
  }
  if (key === 'options' && typeof value === 'string') {
    // Multi-line option list — shown on one line in the popup's diff row
    return parseOptions(value).map(option => `"${option}"`).join(', ');
  }
  return typeof value === 'string' ? `"${value}"` : String(value);
}

// Every field with a previous value in `changes.prev` — the set the
// metadata popup shows, one toggle row each.
function getModifiedEntries(node: XtformNode | XtformDocument): ModifiedEntry[] {
  const prev = node.changes?.prev;
  if (!prev) {
    return [];
  }

  const entries: ModifiedEntry[] = [];
  const nodeFields = node as unknown as Record<string, unknown>;

  if ('value' in prev) {
    entries.push({ key: 'value', prevValue: prev.value, currValue: nodeFields.value });
  }

  for (const key of MODIFIED_DIFF_FIELD_ORDER) {
    if (key in prev) {
      entries.push({ key, prevValue: prev[key], currValue: nodeFields[key] });
    }
  }

  if (prev.instructions) {
    for (const [key, prevValue] of Object.entries(prev.instructions)) {
      entries.push({ key: `instructions.${key}`, prevValue, currValue: node.instructions?.[key] });
    }
  }

  return entries;
}

// Tracks whichever of the metadata popup or the added/removed status popup
// is currently open — only one can be open at a time.
let openFieldPopupEl: HTMLElement | null = null;

function closeFieldPopup(): void {
  if (openFieldPopupEl) {
    openFieldPopupEl.remove();
    openFieldPopupEl = null;
  }
}

// Positions a popup just under its anchor, nudged back onto screen if it
// would otherwise overflow the viewport. `popup` must already be in the DOM
// when called, so its size can be measured.
// Button whose relations dropdown was requested; the host answers with a 'relations' message.
let relationsAnchor: HTMLElement | null = null;

// Opens the relations dropdown under `anchor`; choosing an entry asks the
// host to open its target (the host resolves it again from the item's `relations`).
function openRelationsMenu(anchor: HTMLElement, uuid: string, items: RelationMenuItem[], asmFound: boolean): void {
  closeFieldPopup();
  const popup = document.createElement('div');
  popup.className = 'xtform-status-popup xtform-relations-menu';
  popup.innerHTML = relationsMenuHtml(items, asmFound);
  popup.addEventListener('click', event => event.stopPropagation());
  popup.querySelectorAll<HTMLButtonElement>('.xtform-relations-item:not([disabled])').forEach(item => {
    item.addEventListener('click', () => {
      closeFieldPopup();
      vscode.postMessage({ type: 'openRelation', uuid, to: item.dataset.to });
    });
  });
  document.body.appendChild(popup);
  openFieldPopupEl = popup;
  positionPopupNearAnchor(popup, anchor);
}

function positionPopupNearAnchor(popup: HTMLElement, anchor: HTMLElement): void {
  const offset = 4;
  const anchorRect = anchor.getBoundingClientRect();
  const rect = popup.getBoundingClientRect();

  let left = anchorRect.left;
  let top = anchorRect.bottom + offset;

  if (left + rect.width > window.innerWidth) {
    left = Math.max(0, window.innerWidth - rect.width - offset);
  }
  if (top + rect.height > window.innerHeight) {
    top = anchorRect.top - rect.height - offset;
  }

  popup.style.left = `${Math.max(0, left)}px`;
  popup.style.top = `${Math.max(0, top)}px`;
}

function metadataRowContentHtml(entry: ModifiedEntry, selected: 'prev' | 'curr'): string {
  const prevClass = selected === 'prev' ? 'xtform-diff-selected' : 'xtform-diff-struck';
  const currClass = selected === 'curr' ? 'xtform-diff-selected' : 'xtform-diff-struck';
  return `
    <div class="xtform-metadata-key">${escapeHtml(entry.key)}</div>
    <div class="xtform-metadata-values">
      <span class="${prevClass}">${escapeHtml(formatDiffValue(entry.prevValue, entry.key))}</span>
      <span class="xtform-diff-arrow">→</span>
      <span class="${currClass}">${escapeHtml(formatDiffValue(entry.currValue, entry.key))}</span>
    </div>
  `;
}

// Builds and opens the metadata popup for a modified node, anchored to the
// badge that triggered it. Selection state (which value — prev or current —
// each field is currently toggled to) lives only in this closure and is
// discarded when the popup closes, per spec/xtdraft-format.md ("Modified
// fields": "Click selections reset on next open").
function openMetadataPopup(node: XtformNode | XtformDocument, anchor: HTMLElement): void {
  closeFieldPopup();

  const entries = getModifiedEntries(node);
  if (!entries.length) {
    return;
  }

  const selections: Record<string, 'prev' | 'curr'> = {};
  for (const entry of entries) {
    selections[entry.key] = 'curr';
  }

  const popup = document.createElement('div');
  popup.className = 'xtform-metadata-popup';
  popup.addEventListener('click', (e) => e.stopPropagation());

  const title = node.label || (node.type === 'Form' ? 'Untitled Form' : node.type);
  popup.innerHTML = `
    <div class="xtform-metadata-header">
      <span class="xtform-metadata-title">Changes — "${escapeHtml(title)}"</span>
      <button type="button" class="xtform-metadata-close" title="Close">×</button>
    </div>
    <div class="xtform-metadata-body">
      ${entries.map(() => '<div class="xtform-metadata-row"></div>').join('')}
    </div>
    <div class="xtform-metadata-footer">
      <button type="button" class="xtform-metadata-accept">Accept</button>
      <button type="button" class="xtform-metadata-reject">Reject</button>
    </div>
  `;

  const rowEls = Array.from(popup.querySelectorAll<HTMLElement>('.xtform-metadata-row'));
  entries.forEach((entry, i) => {
    const rowEl = rowEls[i];
    rowEl.innerHTML = metadataRowContentHtml(entry, selections[entry.key]);
    rowEl.addEventListener('click', () => {
      selections[entry.key] = selections[entry.key] === 'curr' ? 'prev' : 'curr';
      rowEl.innerHTML = metadataRowContentHtml(entry, selections[entry.key]);
    });
  });

  popup.querySelector('.xtform-metadata-close')?.addEventListener('click', () => closeFieldPopup());

  popup.querySelector('.xtform-metadata-accept')?.addEventListener('click', () => {
    const values: Record<string, unknown> = {};
    for (const entry of entries) {
      values[entry.key] = selections[entry.key] === 'prev' ? entry.prevValue : entry.currValue;
    }
    sendAcceptModifiedField(node.uuid, values);
    closeFieldPopup();
  });

  popup.querySelector('.xtform-metadata-reject')?.addEventListener('click', () => {
    sendCancelModifiedField(node.uuid);
    closeFieldPopup();
  });

  document.body.appendChild(popup);
  positionPopupNearAnchor(popup, anchor);
  openFieldPopupEl = popup;
}

// Builds and opens the status popup for an added/removed node, anchored to
// the badge that triggered it — see spec/xtdraft-format.md ("Added /
// Removed"). Its Accept/Reject send the item's uuid and, per that section's
// "Paired items" rule, the extension itself resolves a paired counterpart
// (if any) automatically — this popup doesn't need to know about pairing.
function openAddedRemovedPopup(node: XtformNode | XtformDocument, anchor: HTMLElement): void {
  closeFieldPopup();

  const status = node.changes?.status;
  if (status !== 'added' && status !== 'removed') {
    return;
  }

  const popup = document.createElement('div');
  popup.className = 'xtform-status-popup';
  popup.addEventListener('click', (e) => e.stopPropagation());

  const title = status === 'added' ? 'Added' : 'Removed';
  popup.innerHTML = `
    <div class="xtform-status-popup-header">
      <span class="xtform-status-popup-title">${escapeHtml(title)}</span>
      <button type="button" class="xtform-status-popup-close" title="Close">×</button>
    </div>
    <div class="xtform-status-popup-body">
      <button type="button" class="xtform-status-popup-accept">Accept</button>
      <button type="button" class="xtform-status-popup-reject">Reject</button>
    </div>
  `;

  popup.querySelector('.xtform-status-popup-accept')?.addEventListener('click', () => {
    sendResolveAddedRemovedItem(node.uuid, 'accept');
    closeFieldPopup();
  });

  popup.querySelector('.xtform-status-popup-reject')?.addEventListener('click', () => {
    sendResolveAddedRemovedItem(node.uuid, 'reject');
    closeFieldPopup();
  });

  // Close without action — same as clicking outside the popup
  popup.querySelector('.xtform-status-popup-close')?.addEventListener('click', () => closeFieldPopup());

  document.body.appendChild(popup);
  positionPopupNearAnchor(popup, anchor);
  openFieldPopupEl = popup;
}

function setupStatusBadges(): void {
  document.querySelectorAll<HTMLButtonElement>('.xtform-status-badge').forEach(badge => {
    badge.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const uuid = badge.getAttribute('data-uuid');
      const node = uuid && currentDoc ? findNode(currentDoc, uuid) : null;
      if (!node) {
        return;
      }

      const status = node.changes?.status;
      if (status === 'modified') {
        openMetadataPopup(node, badge);
      } else if (status === 'added' || status === 'removed') {
        openAddedRemovedPopup(node, badge);
      }
    });
  });
}

// Group consecutive Tab elements into TabbedSection
function groupTabs(html: string): string {
  // Simple implementation - can be enhanced later
  return html;
}

function renderForm(doc: XtformDocument): void {
  const formPreview = document.getElementById('form-preview');
  if (!formPreview) return;
  resetPendingMounts();

  try {
    // Draft toolbar: "{title} (pending changes — {N} remaining)" + Accept
    // All / Reject All (spec/xtdraft-format.md, "Toolbar"). Shown when any
    // item, at any depth, carries `changes.status`; hidden once none
    // remain. Both buttons are mechanical operations this extension
    // performs itself — see `sendAcceptAllChanges`/`sendRejectAllChanges`.
    const pendingChangeCount = countPendingChanges(doc);
    const hasPendingChanges = pendingChangeCount > 0;

    // Render form header (clickable to edit form properties). The
    // quick-actions menu is hidden while a draft is pending — those
    // Agent commands act on the form's applied state, not a proposal
    // that hasn't been accepted or rejected yet.
    const quickMenuButton = (quickActions.length > 0 && !doc.disable_quick_actions && !hasPendingChanges)
      ? `<button class="xtform-quick-menu-btn" title="Quick actions" aria-label="Quick actions">⋮</button>`
      : '';

    const applyEligible = applyAction !== null && doc.show_apply_action === true;
    const applyEnabled = applyEligible &&
      (doc.applied_revision == null || doc.applied_revision !== doc.revision);
    const applyButton = applyEligible
      ? `<button class="xtform-apply-btn" data-command="${escapeHtml(applyAction!.command)}"${applyEnabled ? '' : ' disabled'}>${escapeHtml(applyAction!.title)}</button>`
      : '';

    const interactionButtons = getInteractionActionsForForm(interactionFormActions, doc.form_kind)
      .filter(action => !action.hidden)
      .map(action => `<button class="xtform-interaction-btn" data-command="${escapeHtml(action.command)}">${escapeHtml(action.title)}</button>`)
      .join('');
    const interactionActionsHtml = interactionButtons
      ? `<div class="xtform-interaction-actions">${interactionButtons}</div>`
      : '';

    const draftBadge = hasPendingChanges
      ? `<span class="xtform-draft-badge">(pending changes — ${pendingChangeCount} remaining)</span>`
      : '';
    const draftToolbarHtml = hasPendingChanges
      ? `<div class="xtform-draft-actions">
          <button class="xtform-draft-accept-all">Accept All</button>
          <button class="xtform-draft-reject-all">Reject All</button>
        </div>`
      : '';

    // The root document is a component like any other and can carry its
    // own `changes.status` (see `XtformRootChanges`) — colored and badged
    // the same way as any item's (spec/xtdraft-format.md, "Rendering").
    const formHeader = `
      <div class="xtform-form-header xtform-component${draftStatusClass(doc)}" data-uuid="${doc.uuid}">
        <div class="xtform-form-header-row">
          <h2 class="xtform-form-title">${escapeHtml(doc.label || 'Untitled Form')}${draftStatusBadgeHtml(doc)} ${draftBadge}</h2>
          ${draftToolbarHtml}
          ${applyButton}
          ${interactionActionsHtml}
          ${quickMenuButton}
        </div>
        ${doc.description ? `<p class="xtform-form-description">${escapeHtml(doc.description)}</p>` : ''}
      </div>
    `;

    const itemsHtml = doc.items
      ? renderChildren(doc.items)
      : '<p class="no-selection">No components in form</p>';

    formPreview.innerHTML = formHeader + groupTabs(itemsHtml);
    setupEventListeners();
    mountRenderedViews(formPreview, viewHost);
    decorateRelations(formPreview, doc, (uuid, anchor) => {
      relationsAnchor = anchor;
      vscode.postMessage({ type: 'getRelations', uuid });
    });
  } catch (error) {
    formPreview.innerHTML = `
      <div class="xtform-error">
        <h3>Render Error</h3>
        <p>${escapeHtml(String(error))}</p>
      </div>
    `;
  }
}

// === EVENT LISTENERS ===

function setupEventListeners(): void {
  // Quick actions menu (Clarify | Elaborate | Summarize) on the form header
  document.querySelectorAll('.xtform-quick-menu-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleQuickMenu(btn as HTMLElement);
    });
  });

  // Universal Apply button on the form header
  document.querySelectorAll('.xtform-apply-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const command = (btn as HTMLElement).getAttribute('data-command');
      if (command) {
        sendRunCommand(command);
      }
    });
  });

  // Tabs, and the buttons of an ActionRow (they run a command the Agent declared for the form's kind)
  wireTabGroups(document);
  document.querySelectorAll('.xtform-action-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const el = btn as HTMLElement;
      const command = el.getAttribute('data-command');
      const action = el.getAttribute('data-action');
      const tab = el.closest('.xtform-tab')?.getAttribute('data-uuid') ?? '';
      if (command && action) {
        sendRunFormAction(command, action, tab);
      }
    });
  });

  // Interaction form buttons (e.g. Clarify's Apply/Cancel) on the form header
  document.querySelectorAll('.xtform-interaction-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const command = (btn as HTMLElement).getAttribute('data-command');
      if (command) {
        sendRunInteractionAction(command);
      }
    });
  });

  // Component selection
  document.querySelectorAll('.xtform-component').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const uuid = (el as HTMLElement).getAttribute('data-uuid');
      if (uuid) {
        selectComponent(uuid);
      }
    });
  });

  // Value change listeners - only attach to actual input/textarea/select elements
  document.querySelectorAll('input[data-uuid], textarea[data-uuid], select[data-uuid]').forEach(el => {
    const element = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    const uuid = element.getAttribute('data-uuid');
    if (!uuid) return;

    if (element.type === 'checkbox') {
      element.addEventListener('change', () => {
        sendUpdateValue(uuid, (element as HTMLInputElement).checked);
      });
    } else if (element.type === 'radio') {
      element.addEventListener('change', () => {
        if ((element as HTMLInputElement).checked) {
          sendUpdateValue(uuid, element.value);
        }
      });
    } else if (element.type === 'number') {
      element.addEventListener('input', () => {
        // For number inputs, only send valid numbers
        // This allows users to type intermediate values like "-" or "3." without resetting
        const value = element.valueAsNumber;
        if (!isNaN(value)) {
          sendUpdateValue(uuid, value);
        }
        // If NaN (empty or invalid), don't send update - keep previous value
      });
    } else {
      element.addEventListener('input', () => {
        sendUpdateValue(uuid, element.value);
      });
    }
  });

  // Table "+ Add Row" buttons
  document.querySelectorAll('.xtform-table-add-row').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const tableUuid = (btn as HTMLElement).getAttribute('data-table-uuid');
      if (tableUuid) {
        sendAddTableRow(tableUuid);
      }
    });
  });

  // Table row delete buttons
  document.querySelectorAll('.xtform-table-row-delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const rowUuid = (btn as HTMLElement).getAttribute('data-row-uuid');
      const table = (btn as HTMLElement).closest('table[data-table-uuid]');
      const tableUuid = table?.getAttribute('data-table-uuid');
      if (tableUuid && rowUuid) {
        sendDeleteTableRow(tableUuid, rowUuid);
      }
    });
  });

  // FormLink buttons (Select and Create)
  document.querySelectorAll('.xtform-formlink-select, .xtform-formlink-create').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const uuid = (btn as HTMLElement).getAttribute('data-uuid');
      const action = (btn as HTMLElement).getAttribute('data-action');
      if (uuid && action) {
        sendFormLinkAction(uuid, action);
      }
    });
  });

  // Status badge ("A" / "R" / "M") — opens the item's popup (Accept/Reject
  // is wired at creation time in `openAddedRemovedPopup`/`openMetadataPopup`,
  // not here)
  setupStatusBadges();

  // Draft toolbar: Accept All / Reject All — mechanical operations this
  // extension performs itself, not Agent commands (spec/xtdraft-format.md,
  // "Accept All" / "Reject All")
  document.querySelectorAll('.xtform-draft-accept-all').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      sendAcceptAllChanges();
    });
  });

  document.querySelectorAll('.xtform-draft-reject-all').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      sendRejectAllChanges();
    });
  });

  // Table cell value change listeners
  document.querySelectorAll('.xtform-cell-input, .xtform-cell-checkbox').forEach(el => {
    const element = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    const rowUuid = element.getAttribute('data-row-uuid');
    const colUuid = element.getAttribute('data-col-uuid');
    const table = element.closest('table[data-table-uuid]');
    const tableUuid = table?.getAttribute('data-table-uuid');
    if (!rowUuid || !colUuid || !tableUuid) return;

    if (element instanceof HTMLInputElement && element.type === 'checkbox') {
      element.addEventListener('change', () => {
        sendUpdateTableCell(tableUuid, rowUuid, colUuid, element.checked);
      });
    } else if (element instanceof HTMLInputElement && element.type === 'number') {
      element.addEventListener('input', () => {
        const value = element.valueAsNumber;
        if (!isNaN(value)) {
          sendUpdateTableCell(tableUuid, rowUuid, colUuid, value);
        }
      });
    } else {
      element.addEventListener('input', () => {
        sendUpdateTableCell(tableUuid, rowUuid, colUuid, element.value);
      });
    }
  });
}

function selectComponent(uuid: string): void {
  // Remove previous selection
  document.querySelectorAll('.xtform-component.selected').forEach(el => {
    el.classList.remove('selected');
  });

  // Add new selection
  const element = document.querySelector(`.xtform-component[data-uuid="${uuid}"]`);
  if (element) {
    element.classList.add('selected');
    selectedUuid = uuid;
    renderPropertyEditor(uuid);
    if (lockedState !== null) { applyLock(lockedState); } // the panel was drawn just now
  }
}

// === PROPERTY EDITOR ===

function renderPropertyEditor(uuid: string): void {
  const propertyContent = document.getElementById('property-content');
  if (!propertyContent || !currentDoc) return;

  const node = findNode(currentDoc, uuid);
  if (!node) {
    propertyContent.innerHTML = '<p class="no-selection">Component not found</p>';
    return;
  }

  // Added/removed/modified components are resolved via their own status
  // popup (spec/xtdraft-format.md, "Added / Removed", "Modified fields") —
  // deleting or duplicating one here would bypass that and leave `changes`
  // pointing at a stale or duplicated node.
  const hasPendingChanges = node.type !== 'Form' && !!(node as XtformNode).changes?.status;
  const pendingChangesTitle = hasPendingChanges
    ? 'This component has pending changes — resolve them via its status badge first'
    : '';

  const propertyFieldsHtml = getEditableProperties(catalog, parseNodeType(node.type).base)
    .map(property => renderPropertyField(property, node as unknown as Record<string, unknown>))
    .join('');

  const html = `
    <div class="property-form">
      <div class="property-section">
        <label class="property-label">Type</label>
        <span class="type-badge">${node.type}</span>
      </div>

      <div class="property-section">
        <label class="property-label">UUID</label>
        <input type="text" class="property-input" value="${node.uuid}" readonly />
      </div>

      ${propertyFieldsHtml}

      ${node.type !== 'Form' ? `
      <div class="property-actions">
        <button class="btn-danger" id="btn-delete" ${hasPendingChanges ? 'disabled' : ''} title="${pendingChangesTitle}">Delete Component</button>
        <button class="btn-secondary" id="btn-duplicate" ${hasPendingChanges ? 'disabled' : ''} title="${pendingChangesTitle}">Duplicate</button>
      </div>
      ` : ''}
    </div>
  `;

  propertyContent.innerHTML = html;
  setupPropertyEditorListeners(uuid);
}

function renderPropertyField(property: ComponentPropertyDefinition, node: Record<string, unknown>): string {
  const raw = node[property.key];
  const text = typeof raw === 'string' ? raw : '';
  const id = `prop-${escapeHtml(property.key)}`;
  const label = `<label class="property-label" for="${id}">${escapeHtml(property.label)}</label>`;
  switch (property.editor) {
    case 'text':
      return `<div class="property-section">${label}
        <input type="text" class="property-input" id="${id}" value="${escapeHtml(text)}" /></div>`;
    case 'textarea':
      return `<div class="property-section">${label}
        <textarea class="property-textarea" id="${id}">${escapeHtml(text)}</textarea></div>`;
    case 'options':
      return `<div class="property-section">${label}
        <textarea class="property-textarea" id="${id}" rows="5">${escapeHtml(parseOptions(text).join('\n'))}</textarea></div>`;
  }
}

function setupPropertyEditorListeners(uuid: string): void {
  const node = currentDoc ? findNode(currentDoc, uuid) : null;
  if (node) {
    for (const property of getEditableProperties(catalog, parseNodeType(node.type).base)) {
      const input = document.getElementById(`prop-${property.key}`) as HTMLInputElement | HTMLTextAreaElement | null;
      input?.addEventListener('input', () => {
        sendUpdateProperty(uuid, property.key, property.editor === 'options' ? normalizeOptionsText(input.value) : input.value);
      });
    }
  }

  // Delete button
  const deleteBtn = document.getElementById('btn-delete');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', () => {
      if (confirm('Delete this component?')) {
        sendDeleteComponent(uuid);
      }
    });
  }

  // Duplicate button
  const duplicateBtn = document.getElementById('btn-duplicate');
  if (duplicateBtn) {
    duplicateBtn.addEventListener('click', () => {
      sendDuplicateComponent(uuid);
    });
  }
}

// === COMPONENT PALETTE ===

/** Renders the palette tabs from the catalog categories, keeping the active one if it still exists. */
function renderPaletteTabs(): void {
  const tabs = document.querySelector('.palette-tabs');
  if (!tabs) return;

  const categories = catalog.categories.filter(category => catalog.components.some(c => c.category === category.id));
  if (!categories.some(category => category.id === activePaletteCategory)) {
    activePaletteCategory = categories.length > 0 ? categories[0].id : null;
  }

  tabs.innerHTML = categories.map(category => `
    <button class="palette-tab ${category.id === activePaletteCategory ? 'active' : ''}" data-category="${escapeHtml(category.id)}">${escapeHtml(category.label)}</button>
  `).join('');

  tabs.querySelectorAll('.palette-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      activePaletteCategory = tab.getAttribute('data-category');
      renderPaletteTabs();
    });
  });

  renderComponentPalette(activePaletteCategory);
}

function renderComponentPalette(category: string | null): void {
  const container = document.getElementById('palette-components');
  if (!container) return;

  const components = catalog.components.filter(c => c.category === category);

  container.innerHTML = components.map(comp => `
    <button class="palette-component"
            data-type="${escapeHtml(comp.type)}"
            title="${escapeHtml(comp.description)}">
      <span class="component-icon">${escapeHtml(comp.icon)}</span>
      <span class="component-label">${escapeHtml(comp.label)}</span>
    </button>
  `).join('');

  // Attach click handlers
  container.querySelectorAll('.palette-component').forEach(btn => {
    btn.addEventListener('click', () => {
      const type = btn.getAttribute('data-type');
      if (type) {
        handleAddComponent(type);
      }
    });
  });
}

function handleAddComponent(type: string): void {
  const definition = catalog.components.find(c => c.type === type);
  if (!definition) return;

  const uuid = generateUuid();
  const node = createNodeFromDefinition(definition, uuid, generateUuid) as unknown as XtformNode;

  // Determine parent: if component is selected and is a container, add as child
  // Otherwise add to root
  let parentUuid: string | null = null;
  if (selectedUuid && currentDoc) {
    const selectedNode = findNode(currentDoc, selectedUuid);
    if (selectedNode && isContainer(selectedNode.type)) {
      parentUuid = selectedUuid;
    }
  }

  sendAddComponent(parentUuid, node);
}

// === PROPERTY EDITOR COLLAPSE ===

function setupPropertyEditorCollapse(): void {
  const collapseBtn = document.getElementById('collapse-properties');
  const floatBtn = document.getElementById('property-toggle-float');
  const propertyEditor = document.getElementById('property-editor');

  if (!collapseBtn || !floatBtn || !propertyEditor) return;

  const toggleCollapse = () => {
    const isCollapsed = propertyEditor.classList.toggle('collapsed');

    // Toggle floating button visibility
    if (isCollapsed) {
      floatBtn.style.display = 'block';
    } else {
      floatBtn.style.display = 'none';
    }

    // Save state
    localStorage.setItem('xtform-property-editor-collapsed', String(isCollapsed));
  };

  // Attach to both buttons
  collapseBtn.addEventListener('click', toggleCollapse);
  floatBtn.addEventListener('click', toggleCollapse);

  // Restore collapse state on load
  const collapsed = localStorage.getItem('xtform-property-editor-collapsed');
  if (collapsed === 'true') {
    propertyEditor.classList.add('collapsed');
    floatBtn.style.display = 'block';
  }
}

// === HELPER FUNCTIONS ===

function generateUuid(): string {
  return 'f-' + Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
}

function isContainer(type: string): boolean {
  // Containers are declared in the catalog (`container: true`). A Table is one
  // so that selecting it and clicking any Input component in the palette adds
  // it as a new column (see handleAddComponent).
  const base = parseNodeType(type).base;
  return base === 'Form' || catalog.components.some(c => c.type === base && c.container);
}

function findNode(doc: XtformDocument, uuid: string): XtformNode | XtformDocument | null {
  if (doc.uuid === uuid) {
    return doc;
  }

  function search(node: XtformNode): XtformNode | null {
    if (node.uuid === uuid) {
      return node;
    }

    if (node.items && Array.isArray(node.items)) {
      for (const child of node.items) {
        const result = search(child);
        if (result) {
          return result;
        }
      }
    }

    return null;
  }

  if (doc.items) {
    for (const item of doc.items) {
      const result = search(item);
      if (result) {
        return result;
      }
    }
  }

  return null;
}

// Counts every node (at any depth) carrying a `changes.status` — the draft
// toolbar's "{N} remaining" count (spec/xtdraft-format.md, "Toolbar").
function countPendingChanges(doc: XtformDocument): number {
  function countIn(node: XtformNode): number {
    let count = node.changes?.status ? 1 : 0;
    if (node.items && Array.isArray(node.items)) {
      for (const child of node.items) {
        count += countIn(child);
      }
    }
    return count;
  }

  // The root document is a component like any other and can carry its own
  // `changes.status` (see `XtformRootChanges`), so it counts too.
  const rootCount = doc.changes?.status ? 1 : 0;
  const itemsCount = doc.items ? doc.items.reduce((total, item) => total + countIn(item), 0) : 0;
  return rootCount + itemsCount;
}

// === MESSAGE HANDLERS ===

function sendUpdateValue(uuid: string, value: any): void {
  vscode.postMessage({
    type: 'updateValue',
    uuid,
    value
  });
}

function sendUpdateProperty(uuid: string, property: string, value: any): void {
  vscode.postMessage({
    type: 'updateProperty',
    uuid,
    property,
    value
  });
}

// Metadata popup Accept/Reject (spec/xtdraft-format.md, "Modified fields") —
// unlike `sendRunCommand`, these are handled directly by this extension
// (`xtformEditorProvider.ts`), not dispatched to an external Agent command.
function sendAcceptModifiedField(uuid: string, values: Record<string, unknown>): void {
  vscode.postMessage({
    type: 'acceptModifiedField',
    uuid,
    values
  });
}

function sendCancelModifiedField(uuid: string): void {
  vscode.postMessage({
    type: 'cancelModifiedField',
    uuid
  });
}

// Added/removed status popup Accept/Reject (spec/xtdraft-format.md,
// "Added / Removed") — like the metadata popup's, handled directly by this
// extension, including the "Paired items" auto-resolution.
function sendResolveAddedRemovedItem(uuid: string, action: 'accept' | 'reject'): void {
  vscode.postMessage({
    type: 'resolveAddedRemovedItem',
    uuid,
    action
  });
}

// Draft toolbar Accept All / Reject All (spec/xtdraft-format.md, "Accept
// All" / "Reject All") — like the other draft mutations above, handled
// directly by this extension rather than dispatched as an Agent command.
function sendAcceptAllChanges(): void {
  vscode.postMessage({ type: 'acceptAllChanges' });
}

function sendRejectAllChanges(): void {
  vscode.postMessage({ type: 'rejectAllChanges' });
}

function sendAddComponent(parentUuid: string | null, node: XtformNode): void {
  vscode.postMessage({
    type: 'addComponent',
    parentUuid,
    node
  });
}

function sendDeleteComponent(uuid: string): void {
  vscode.postMessage({
    type: 'deleteComponent',
    uuid
  });
}

function sendDuplicateComponent(uuid: string): void {
  vscode.postMessage({
    type: 'duplicateComponent',
    uuid
  });
}

function sendAddTableRow(tableUuid: string): void {
  vscode.postMessage({
    type: 'addTableRow',
    tableUuid,
    row: { uuid: generateUuid(), props: {}, data: {} } as XtformTableRow
  });
}

function sendDeleteTableRow(tableUuid: string, rowUuid: string): void {
  vscode.postMessage({
    type: 'deleteTableRow',
    tableUuid,
    rowUuid
  });
}

function sendUpdateTableCell(tableUuid: string, rowUuid: string, columnUuid: string, value: any): void {
  vscode.postMessage({
    type: 'updateTableCell',
    tableUuid,
    rowUuid,
    columnUuid,
    value
  });
}

function sendFormLinkAction(uuid: string, action: string): void {
  vscode.postMessage({
    type: 'formLinkAction',
    uuid,
    action
  });
}

/** What a custom view may do to the data model: the same edits the standard components send. */
const viewHost: ViewHost = {
  updateValue: sendUpdateValue,
  updateTableCell: sendUpdateTableCell,
  addTableRow: sendAddTableRow,
  deleteTableRow: sendDeleteTableRow
};

// === LOCK ===

/** Why the form is closed to editing (another extension is working on it), or null. */
interface LockState {
  reason: string;
  title: string;
  status: string;
  cancel: 'no' | 'yes' | 'asked';
}

let lockedState: LockState | null = null;

const EDIT_CONTROLS = [
  '.form-preview input', '.form-preview textarea', '.form-preview select',
  '.property-content input', '.property-content textarea', '.property-content select',
  '.component-palette button'
].join(', ');

/** The panel over a locked form: what is running, where it is, and Cancel. */
function drawLockPanel(lock: LockState | null): void {
  const banner = document.getElementById('lock-banner');
  const title = document.getElementById('lock-title');
  const status = document.getElementById('lock-status');
  const reason = document.getElementById('lock-reason');
  const cancel = document.getElementById('lock-cancel') as HTMLButtonElement | null;
  if (!banner || !title || !status || !reason || !cancel) { return; }
  banner.hidden = lock === null;
  if (lock === null) { return; }
  // only a running request moves (spinner, bar): otherwise the user may be thinking over the action's questions
  banner.classList.toggle('busy', lock.status !== '');
  title.textContent = lock.title || 'Read-only';
  status.textContent = lock.cancel === 'asked' ? 'cancelling…' : lock.status;
  reason.textContent = lock.reason;
  cancel.hidden = lock.cancel === 'no';
  cancel.disabled = lock.cancel === 'asked';
}

document.getElementById('lock-cancel')?.addEventListener('click', () => vscode.postMessage({ type: 'cancelLocked' }));

/**
 * Shows the form as read-only while it is locked: a banner with the reason, and every control that edits
 * switched off (only those this function switched off are switched on again). The extension ignores edits
 * of a locked form anyway; this is what the user sees. Call it after each render.
 */
function applyLock(lock: LockState | null): void {
  lockedState = lock;
  const reason = lock?.reason ?? null;
  drawLockPanel(lock);
  document.body.classList.toggle('xtform-locked', reason !== null);
  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement>(EDIT_CONTROLS).forEach(el => {
    if (reason !== null) {
      if (!el.disabled) {
        el.disabled = true;
        el.dataset.lockDisabled = 'true';
      }
    } else if (el.dataset.lockDisabled === 'true') {
      el.disabled = false;
      delete el.dataset.lockDisabled;
    }
  });
}

// === INITIALIZATION ===

window.addEventListener('message', event => {
  const message = event.data;

  switch (message.type) {
    case 'lockStatus':
      lockedState = message.locked ?? null;
      drawLockPanel(lockedState);
      break;
    case 'relations':
      if (relationsAnchor?.isConnected) {
        openRelationsMenu(relationsAnchor, message.uuid, message.items ?? [], message.asmFound === true);
      }
      break;

    case 'select':
      selectComponent(message.uuid);
      document.querySelector(`.xtform-component[data-uuid="${CSS.escape(message.uuid)}"]`)?.scrollIntoView({ block: 'center' });
      break;

    case 'views':
      loadViewFiles(
        Array.isArray(message.files) ? message.files as ViewFile[] : [],
        scriptNonce,
        (file, error) => vscode.postMessage({ type: 'viewError', file, message: error })
      );
      if (currentDoc) {
        renderForm(currentDoc);
      }
      break;

    case 'update':
      try {
        // Save focus state before re-rendering
        const activeElement = document.activeElement as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
        const hasFocus = activeElement && (
          activeElement.tagName === 'INPUT' ||
          activeElement.tagName === 'TEXTAREA' ||
          activeElement.tagName === 'SELECT'
        );
        const uuid = hasFocus ? activeElement?.getAttribute('data-uuid') : null;
        const rowUuid = hasFocus ? activeElement?.getAttribute('data-row-uuid') : null;
        const colUuid = hasFocus ? activeElement?.getAttribute('data-col-uuid') : null;
        const elementId = hasFocus ? activeElement?.id : null;
        const radioValue = (hasFocus && activeElement instanceof HTMLInputElement && activeElement.type === 'radio') ? activeElement.value : null;
        const selectionStart = (hasFocus && 'selectionStart' in activeElement!) ? activeElement!.selectionStart : null;
        const selectionEnd = (hasFocus && 'selectionEnd' in activeElement!) ? activeElement!.selectionEnd : null;

        if (message.catalog && JSON.stringify(message.catalog) !== JSON.stringify(catalog)) {
          catalog = message.catalog as CatalogSnapshot;
          renderPaletteTabs();
        }
        if (typeof message.scale === 'string') {
          document.body.dataset.xtformScale = message.scale;
        }
        quickActions = Array.isArray(message.quickActions) ? message.quickActions : [];
        applyAction = message.applyAction ?? null;
        interactionFormActions = message.interactionFormActions ?? {};
        currentDoc = YAML.parse(message.content) as XtformDocument;
        unflattenNode(currentDoc);
        renderForm(currentDoc);
        applyLock(message.locked ?? null);

        // Restore focus and cursor position
        if (hasFocus) {
          let restoredElement: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null = null;

          // Try to restore Property Editor fields first (by ID)
          if (elementId && elementId.startsWith('prop-')) {
            restoredElement = document.getElementById(elementId) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
          }
          // Otherwise restore form fields (by data-uuid)
          else if (uuid) {
            // For radio buttons, need to find the specific radio with both uuid and value
            if (radioValue !== null) {
              restoredElement = document.querySelector(
                `input[type="radio"][data-uuid="${uuid}"][value="${radioValue}"]`
              ) as HTMLInputElement | null;
            } else {
              // For other inputs, use uuid only
              restoredElement = document.querySelector(
                `input[data-uuid="${uuid}"], textarea[data-uuid="${uuid}"], select[data-uuid="${uuid}"]`
              ) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
            }
          }
          // Otherwise restore a Table cell (identified by row + column uuid)
          else if (rowUuid && colUuid) {
            restoredElement = document.querySelector(
              `[data-row-uuid="${rowUuid}"][data-col-uuid="${colUuid}"]`
            ) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
          }

          if (restoredElement) {
            restoredElement.focus();
            const isNumberInput = restoredElement instanceof HTMLInputElement && restoredElement.type === 'number';

            if (isNumberInput) {
              // For number inputs, setSelectionRange doesn't work, so move cursor to end using a trick
              const val = restoredElement.value;
              restoredElement.value = '';
              restoredElement.value = val;
            } else if ('setSelectionRange' in restoredElement && selectionStart !== null && selectionEnd !== null) {
              restoredElement.setSelectionRange(selectionStart, selectionEnd);
            }
          }
        }
      } catch (error) {
        const formPreview = document.getElementById('form-preview');
        if (formPreview) {
          formPreview.innerHTML = `
            <div class="xtform-error">
              <h3>Parse Error</h3>
              <p>${escapeHtml(String(error))}</p>
            </div>
          `;
        }
      }
      break;
  }
});

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
  // Setup property editor collapse
  setupPropertyEditorCollapse();

  // Close the quick actions menu / an open metadata or status popup when
  // clicking anywhere outside it
  document.addEventListener('click', () => {
    closeQuickMenu();
    closeFieldPopup();
  });

  // Signal ready to extension
  vscode.postMessage({ type: 'ready' });
});
