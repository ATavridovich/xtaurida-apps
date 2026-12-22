// Type definitions matching the extension host document model.

// Presence of `changes.kind` on the root document signals a pending draft —
// see spec/xtdraft-format.md ("Detection"). The value itself is meaningful
// to whichever Agent proposed the changes, not to the Viewer. The root is a
// component like any other, so it can additionally carry its own
// `status`/`prev`, rendered and resolved exactly like an item's
// `XtformItemChanges`.
export interface XtformRootChanges {
  kind: string;
  status?: 'added' | 'removed' | 'modified';
  prev?: XtformItemChangesPrev;
}

// Snapshot of a node's previous field values, carried on `changes.prev` for
// a `modified` item — see spec/xtdraft-format.md ("Modified fields"). Only
// fields that actually changed are present.
export interface XtformItemChangesPrev {
  label?: string;
  description?: string;
  value?: any;
  options?: string;
  width?: string;
  align?: 'left' | 'center' | 'right';
  instructions?: Record<string, string>;
}

// Marks an individual item as part of a pending draft proposal — see
// spec/xtdraft-format.md ("Rendering", "Field buttons").
export interface XtformItemChanges {
  status: 'added' | 'removed' | 'modified';
  prev?: XtformItemChangesPrev;
}

export interface XtformNode {
  type: string;
  uuid: string;
  label?: string;
  description?: string;
  instructions?: Record<string, string>;
  width?: string;
  align?: 'left' | 'center' | 'right';
  value?: any;
  options?: string;
  items?: XtformNode[];
  data?: any;
  changes?: XtformItemChanges;
  /** A node that is part of the document but never drawn (e.g. an embedded target form). */
  hidden?: boolean;
  /** Tab: open | closed | postponed, shown as an icon in the tab label. */
  status?: string;
  /** ActionRow: the command its buttons run, and the buttons. */
  command?: string;
  actions?: XtformAction[];
}

/** One button of an ActionRow. group: main (shown), more (in the "More" menu), always (shown after the main ones). */
export interface XtformAction {
  id: string;
  label: string;
  group?: 'main' | 'more' | 'always';
}

export interface XtformDocument {
  type: 'Form';
  uuid: string;
  label?: string;
  description?: string;
  prompt?: string;
  elaborate_options?: string[];
  instructions?: Record<string, string>;
  items?: XtformNode[];
  disable_quick_actions?: boolean;
  show_apply_action?: boolean;
  form_kind?: string;
  revision?: number;
  applied_revision?: number | null;
  changes?: XtformRootChanges;
}

// A single record in a Table component's `data` array. Field values are
// keyed by the uuid of the column definition (a node in the Table's
// `items`) they belong to.
export interface XtformTableRow {
  uuid: string;
  props?: Record<string, any>;
  data?: Record<string, any>;
}
