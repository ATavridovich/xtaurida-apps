/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import {
  parseXtformDocument,
  serializeXtformDocument,
  updateNodeValue,
  updateNodeProperty,
  acceptModifiedField,
  cancelModifiedField,
  resolveAddedRemovedItem,
  acceptAllChanges,
  rejectAllChanges,
  addNode,
  deleteNode,
  findNode,
  addTableRow,
  deleteTableRow,
  updateTableCell
} from './parsers/yamlParser';
import { XtformDocument as XtformDocumentType, XtformNode, XtformTableRow } from './parsers/xtformDocument';
import { getNonce } from './util/uuid';
import { Disposable } from './util/dispose';
import { FormLocks, lockKey } from './formLocks';
import {
  FormAction,
  InteractionFormActions,
  getInteractionActionsForForm,
  parseFormActionList,
  parseInteractionFormActions
} from './formActions';
import { ComponentRegistry } from './components';
import { normalizeScale } from './scale';
import { ViewLoader } from './viewLoader';
import * as fs from 'fs';
import * as path from 'path';
import { AsmRelationLookup, findAsmDb } from './asmLookup';
import { openAsmDatabase } from './asmSqlite';
import { RelationLookup, RelationTarget, parseRelations, resolveRelations } from './relations';

/** Reads the `xtform.scale` setting, validated against the known presets. */
function getScale() {
  return normalizeScale(vscode.workspace.getConfiguration('xtform').get('scale'));
}

/**
 * Reads the form quick-menu actions declared by the xTaurida Agent
 * extension's own manifest (`xtaurida.formQuickActions` in its
 * package.json). This works even if that extension hasn't been activated
 * yet, and returns an empty list if it isn't installed — the caller is
 * expected to hide the quick-menu entirely in that case, rather than
 * hardcode a guessed command list here.
 */
function getFormQuickActions(): FormAction[] {
  const agentExt = vscode.extensions.getExtension('xtaurida.xtaurida-agent');
  return parseFormActionList(agentExt?.packageJSON?.xtaurida?.formQuickActions);
}

/**
 * Reads the interaction-form button sets declared by the xTaurida Agent
 * extension's manifest (`xtaurida.interactionFormActions` in its
 * package.json), keyed by `form_kind` — e.g. `clarify` → Apply/Cancel.
 * Same declarative pattern as `formQuickActions`: the Viewer only renders
 * and dispatches, the Agent decides which commands exist. A form shows
 * the set matching its own root `form_kind`, if any.
 */
function getInteractionFormActions(): InteractionFormActions {
  const agentExt = vscode.extensions.getExtension('xtaurida.xtaurida-agent');
  return parseInteractionFormActions(agentExt?.packageJSON?.xtaurida?.interactionFormActions);
}

/**
 * Reads the single universal "Apply" action declared by the xTaurida Agent
 * extension's manifest (`xtaurida.formApplyAction` in its package.json —
 * a singular object, unlike `formQuickActions`, since there is only ever
 * one Apply action for the whole extension). Whether a given form actually
 * shows it is decided by the Viewer from the document's own
 * `show_apply_action` flag, not here.
 */
function getFormApplyAction(): FormAction | undefined {
  const agentExt = vscode.extensions.getExtension('xtaurida.xtaurida-agent');
  const action = agentExt?.packageJSON?.xtaurida?.formApplyAction;
  return action && typeof action.command === 'string' && typeof action.title === 'string'
    ? action
    : undefined;
}

/**
 * Custom document for .xtform files with dirty state tracking
 */
/** The messages of the webview that change the form; a locked form takes none of them. */
const EDIT_MESSAGES: ReadonlySet<string> = new Set([
  'updateValue', 'updateProperty', 'acceptModifiedField', 'cancelModifiedField', 'resolveAddedRemovedItem',
  'acceptAllChanges', 'rejectAllChanges', 'addComponent', 'deleteComponent', 'duplicateComponent',
  'addTableRow', 'deleteTableRow', 'updateTableCell', 'formLinkAction'
]);

class XtformDocument implements vscode.CustomDocument {
  private _content: string;
  private _dirty: boolean = false;
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  public readonly onDidChange = this._onDidChange.event;

  constructor(
    public readonly uri: vscode.Uri,
    initialContent: string
  ) {
    this._content = initialContent;
  }

  get content(): string {
    return this._content;
  }

  setContent(content: string): void {
    if (this._content !== content) {
      this._content = content;
      this._dirty = true;
      this._onDidChange.fire();
    }
  }

  async save(): Promise<void> {
    const encoder = new TextEncoder();
    const data = encoder.encode(this._content);
    await vscode.workspace.fs.writeFile(this.uri, data);
    this._dirty = false;
  }

  async saveAs(destination: vscode.Uri): Promise<void> {
    const encoder = new TextEncoder();
    const data = encoder.encode(this._content);
    await vscode.workspace.fs.writeFile(destination, data);
    this._dirty = false;
  }

  async revert(): Promise<void> {
    const content = await vscode.workspace.fs.readFile(this.uri);
    this._content = new TextDecoder().decode(content);
    this._dirty = false;
    this._onDidChange.fire();
  }

  async backup(destination: vscode.Uri): Promise<vscode.CustomDocumentBackup> {
    await this.saveAs(destination);
    return {
      id: destination.toString(),
      delete: async () => {
        await vscode.workspace.fs.delete(destination);
      }
    };
  }

  dispose(): void {
    this._onDidChange.dispose();
  }
}

/**
 * Custom editor provider for .xtform files with manual save
 */
export class XtformEditorProvider implements vscode.CustomEditorProvider<XtformDocument> {
  public static readonly viewType = 'xtform.editor';

  private readonly _onDidChangeCustomDocument = new vscode.EventEmitter<vscode.CustomDocumentContentChangeEvent<XtformDocument>>();
  public readonly onDidChangeCustomDocument = this._onDidChangeCustomDocument.event;

  /** Open editors by document uri, used to select a component after following a relation. */
  private readonly editors = new Map<string, XtformEditor>();
  /** Component to select once the form at a uri has loaded (key: uri string). */
  private readonly pendingReveals = new Map<string, string>();

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly catalog: ComponentRegistry,
    private readonly viewLoader: ViewLoader,
    private readonly output: vscode.LogOutputChannel,
    private readonly locks: FormLocks
  ) { }

  /**
   * Opens a custom document
   */
  async openCustomDocument(
    uri: vscode.Uri,
    openContext: vscode.CustomDocumentOpenContext,
    _token: vscode.CancellationToken
  ): Promise<XtformDocument> {
    const content = await vscode.workspace.fs.readFile(uri);
    const textContent = new TextDecoder().decode(content);
    return new XtformDocument(uri, textContent);
  }

  /**
   * Resolves a custom editor
   */
  async resolveCustomEditor(
    document: XtformDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): Promise<void> {
    // Configure webview
    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')]
    };

    // Set initial HTML
    webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview);

    // Listen to document changes and notify VS Code for dirty state tracking
    const changeSubscription = document.onDidChange(() => {
      this._onDidChangeCustomDocument.fire({
        document,
        undo: async () => {},
        redo: async () => {}
      });
    });

    // Create editor instance
    const key = document.uri.toString();
    const editor = new XtformEditor(
      document, webviewPanel, this.catalog, this.viewLoader, this.output, this.locks,
      target => this.openRelationTarget(target),
      () => {
        const uuid = this.pendingReveals.get(key);
        this.pendingReveals.delete(key);
        return uuid;
      }
    );
    this.editors.set(key, editor);

    // Dispose when panel closes
    webviewPanel.onDidDispose(() => {
      changeSubscription.dispose();
      this.editors.delete(key);
      editor.dispose();
    });
  }

  /**
   * Opens the target of a relation: a form in this editor (selecting the
   * linked component, if any) or any other file in the default editor.
   */
  private async openRelationTarget(target: RelationTarget): Promise<void> {
    const uri = vscode.Uri.file(target.path);
    if (target.kind !== 'xtform') {
      await vscode.window.showTextDocument(uri);
      return;
    }
    const key = uri.toString();
    if (target.componentUuid) {
      this.pendingReveals.set(key, target.componentUuid);
    }
    await vscode.commands.executeCommand('vscode.openWith', uri, XtformEditorProvider.viewType);
    this.editors.get(key)?.revealPending();
  }

  /**
   * Saves a custom document
   */
  async saveCustomDocument(
    document: XtformDocument,
    cancellation: vscode.CancellationToken
  ): Promise<void> {
    await document.save();
  }

  /**
   * Saves a custom document to a new location
   */
  async saveCustomDocumentAs(
    document: XtformDocument,
    destination: vscode.Uri,
    cancellation: vscode.CancellationToken
  ): Promise<void> {
    await document.saveAs(destination);
  }

  /**
   * Reverts a custom document to its saved state
   */
  async revertCustomDocument(
    document: XtformDocument,
    cancellation: vscode.CancellationToken
  ): Promise<void> {
    await document.revert();
  }

  /**
   * Backs up a custom document
   */
  async backupCustomDocument(
    document: XtformDocument,
    context: vscode.CustomDocumentBackupContext,
    cancellation: vscode.CancellationToken
  ): Promise<vscode.CustomDocumentBackup> {
    return document.backup(context.destination);
  }

  /**
   * Generates HTML for webview
   */
  private getHtmlForWebview(webview: vscode.Webview): string {
    // Use a nonce to whitelist scripts for CSP
    const nonce = getNonce();

    // Cache-busting version
    const version = Date.now();

    // Script and style URIs
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'index.js')
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'main.css')
    );

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <link rel="stylesheet" href="${styleUri}?v=${version}" />
  <title>XTForm Viewer</title>
</head>
<body data-xtform-scale="${getScale()}">
  <div class="lock-banner" id="lock-banner" role="status" hidden>
    <span class="lock-spinner" aria-hidden="true"></span>
    <div class="lock-text">
      <div class="lock-head"><span id="lock-title"></span><span id="lock-status"></span></div>
      <div class="lock-reason" id="lock-reason"></div>
    </div>
    <button type="button" class="lock-cancel" id="lock-cancel" hidden>Cancel</button>
  </div>
  <div class="xtform-app">
    <div class="component-palette">
      <div class="palette-tabs">
        <!-- Tabs come from the component catalog (populated by webview script) -->
      </div>
      <div class="palette-components" id="palette-components">
        <!-- Populated dynamically by webview script -->
      </div>
    </div>

    <div class="editor-container">
      <!-- Floating toggle button for when property editor is collapsed -->
      <button class="property-toggle-float" id="property-toggle-float" style="display: none;">▶</button>

      <div class="property-editor" id="property-editor">
        <div class="property-header">
          <h3>Properties</h3>
          <button class="collapse-btn" id="collapse-properties">◀</button>
        </div>
        <div class="property-content" id="property-content">
          <p class="no-selection">No component selected</p>
        </div>
      </div>

      <div class="form-preview" id="form-preview">
        <!-- Form components rendered here -->
      </div>
    </div>
  </div>
  <script nonce="${nonce}" src="${scriptUri}?v=${version}"></script>
</body>
</html>`;
  }
}

/**
 * Manages a single xtform editor instance
 */
class XtformEditor extends Disposable {
  private editQueue = Promise.resolve();
  private webviewReady = false;

  constructor(
    private readonly document: XtformDocument,
    private readonly panel: vscode.WebviewPanel,
    private readonly catalog: ComponentRegistry,
    private readonly viewLoader: ViewLoader,
    private readonly output: vscode.LogOutputChannel,
    private readonly locks: FormLocks,
    private readonly openTarget: (target: RelationTarget) => Promise<void>,
    private readonly takePendingReveal: () => string | undefined
  ) {
    super();

    // A form another extension works on is shown as closed (and is again open when it lets go)
    this._disposables.push(
      this.locks.onDidChange(key => {
        if (key === lockKey(this.document.uri.fsPath)) {
          this.updateWebview();
        }
      }),
      this.locks.onDidChangeStatus(key => {
        if (key === lockKey(this.document.uri.fsPath)) {
          this.panel.webview.postMessage({ type: 'lockStatus', locked: this.lockState() });
        }
      })
    );

    // Re-send the catalog when a catalog file or registration changes
    this._disposables.push(this.catalog.onDidChange(() => this.updateWebview()));

    // Custom view files (.xtform/views) are re-sent whenever they change
    this._disposables.push(this.viewLoader.onDidChange(() => this.sendViews()));

    // Re-send state (including the scale) when the size setting changes
    this._disposables.push(
      vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('xtform.scale')) {
          this.updateWebview();
        }
      })
    );

    // Listen for messages from webview
    this._disposables.push(
      this.panel.webview.onDidReceiveMessage(message => this.onMessage(message))
    );

    // Listen for document changes
    this._disposables.push(
      this.document.onDidChange(() => {
        this.updateWebview();
      })
    );

    // Listen for view state changes (when user switches to/from this editor)
    this._disposables.push(
      this.panel.onDidChangeViewState(() => {
        if (this.panel.visible) {
          // Refresh webview when it becomes visible
          this.updateWebview();
        }
      })
    );

    // Watch for external file changes using a glob pattern
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
    if (workspaceFolder) {
      const relativePath = vscode.workspace.asRelativePath(document.uri, false);
      const fileWatcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(workspaceFolder, relativePath)
      );

      this._disposables.push(
        fileWatcher.onDidChange(async () => {
          // File changed externally - reload it
          await this.reloadFromDisk();
        })
      );

      this._disposables.push(fileWatcher);
    }

    // Send initial content
    this.updateWebview();
  }

  /**
   * Reloads document content from disk
   */
  private async reloadFromDisk(): Promise<void> {
    try {
      const content = await vscode.workspace.fs.readFile(this.document.uri);
      const textContent = new TextDecoder().decode(content);
      this.document.setContent(textContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to reload file: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles messages from webview
   */
  private async onMessage(message: any): Promise<void> {
    // The webview shows a closed form as read-only; an edit that still arrives (an old view, a custom view) is not applied
    if (EDIT_MESSAGES.has(message.type) && this.lockReason() !== undefined) {
      this.output.info(`Ignored "${String(message.type)}": the form is locked (${this.lockReason()})`);
      this.updateWebview();
      return;
    }
    switch (message.type) {
      case 'cancelLocked':
        this.locks.cancel(lockKey(this.document.uri.fsPath));
        break;

      case 'ready':
        // Webview is ready, send custom views first so the first render already uses them
        this.webviewReady = true;
        this.sendViews();
        this.updateWebview();
        this.revealPending();
        break;

      case 'getRelations':
        this.handleGetRelations(String(message.uuid));
        break;

      case 'openRelation':
        await this.handleOpenRelation(String(message.uuid), String(message.to));
        break;

      case 'viewError':
        this.output.warn(`Custom view ${String(message.file)} failed: ${String(message.message)}`);
        break;

      case 'updateValue':
        // Update a node's value
        this.editQueue = this.editQueue.then(async () => {
          await this.handleUpdateValue(message.uuid, message.value);
        });
        await this.editQueue;
        break;

      case 'updateProperty':
        // Update any node property
        this.editQueue = this.editQueue.then(async () => {
          await this.handleUpdateProperty(message.uuid, message.property, message.value);
        });
        await this.editQueue;
        break;

      case 'acceptModifiedField':
        // Metadata popup Accept — write the user's resolved per-field
        // selection and clear `changes` (spec/xtdraft-format.md, "Modified
        // fields"). Not an Agent command — the Viewer does this itself.
        this.editQueue = this.editQueue.then(async () => {
          await this.handleAcceptModifiedField(message.uuid, message.values);
        });
        await this.editQueue;
        break;

      case 'cancelModifiedField':
        // Metadata popup Reject — revert to `changes.prev` and clear
        // `changes` (spec/xtdraft-format.md, "Modified fields"). Not an
        // Agent command — the Viewer does this itself.
        this.editQueue = this.editQueue.then(async () => {
          await this.handleCancelModifiedField(message.uuid);
        });
        await this.editQueue;
        break;

      case 'resolveAddedRemovedItem':
        // Added/Removed status popup Accept/Reject, including the "Paired
        // items" auto-resolution (spec/xtdraft-format.md, "Added /
        // Removed"). Not an Agent command — the Viewer does this itself.
        this.editQueue = this.editQueue.then(async () => {
          await this.handleResolveAddedRemovedItem(message.uuid, message.action);
        });
        await this.editQueue;
        break;

      case 'acceptAllChanges':
        // Draft toolbar Accept All — resolves every pending change in the
        // document at once (spec/xtdraft-format.md, "Accept All"). Not an
        // Agent command — the Viewer does this itself.
        this.editQueue = this.editQueue.then(async () => {
          await this.handleAcceptAllChanges();
        });
        await this.editQueue;
        break;

      case 'rejectAllChanges':
        // Draft toolbar Reject All — rejects every pending change in the
        // document at once (spec/xtdraft-format.md, "Reject All"). Not an
        // Agent command — the Viewer does this itself.
        this.editQueue = this.editQueue.then(async () => {
          await this.handleRejectAllChanges();
        });
        await this.editQueue;
        break;

      case 'addComponent':
        // Add new component from palette
        this.editQueue = this.editQueue.then(async () => {
          await this.handleAddComponent(message.parentUuid, message.node);
        });
        await this.editQueue;
        break;

      case 'deleteComponent':
        // Delete component
        this.editQueue = this.editQueue.then(async () => {
          await this.handleDeleteComponent(message.uuid);
        });
        await this.editQueue;
        break;

      case 'duplicateComponent':
        // Duplicate component
        this.editQueue = this.editQueue.then(async () => {
          await this.handleDuplicateComponent(message.uuid);
        });
        await this.editQueue;
        break;

      case 'addTableRow':
        // Add a new record to a Table component
        this.editQueue = this.editQueue.then(async () => {
          await this.handleAddTableRow(message.tableUuid, message.row);
        });
        await this.editQueue;
        break;

      case 'deleteTableRow':
        // Remove a record from a Table component
        this.editQueue = this.editQueue.then(async () => {
          await this.handleDeleteTableRow(message.tableUuid, message.rowUuid);
        });
        await this.editQueue;
        break;

      case 'updateTableCell':
        // Update a single cell within a Table component's record
        this.editQueue = this.editQueue.then(async () => {
          await this.handleUpdateTableCell(message.tableUuid, message.rowUuid, message.columnUuid, message.value);
        });
        await this.editQueue;
        break;

      case 'formLinkAction':
        // FormLink button action (Select or Create)
        await this.handleFormLinkAction(message.uuid, message.action);
        break;

      case 'runCommand':
        // Quick action from the form header menu, or the universal Apply
        // button (`show_apply_action`) — Agent commands the Viewer just
        // renders and dispatches.
        await this.handleRunCommand(message.command, message.args);
        break;

      case 'runInteractionAction':
        // Interaction-form button (e.g. Clarify's Apply/Cancel) declared in
        // `xtaurida.interactionFormActions[form_kind]`. Waits for pending
        // edits so they're included in the save, but runs outside the edit
        // queue — the command may be long-running (Apply runs Refine).
        await this.editQueue;
        await this.handleRunInteractionAction(message.command);
        break;

      case 'runFormAction':
        // A button of an ActionRow inside the form; same rules as the header buttons.
        await this.editQueue;
        await this.handleRunFormAction(message.command, message.args);
        break;

      case 'error':
        // Show error from webview
        vscode.window.showErrorMessage(`XTForm Error: ${message.message}`);
        break;
    }
  }

  /**
   * Runs an Agent command (from the form header quick-menu, or the
   * universal Apply button) against this document. `command` is the full
   * command id as declared by whichever extension contributed it (see
   * `getFormQuickActions`/`getFormApplyAction`) — resolves the target file
   * from the active editor tab, which is this custom editor's panel.
   */
  private async handleRunCommand(command: string, args?: unknown[]): Promise<void> {
    try {
      await vscode.commands.executeCommand(command, ...(args ?? []));
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to run "${command}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Runs the command of an ActionRow button with this document's uri and the
   * button's arguments ({ action, tab }). Only commands declared for the
   * document's own `form_kind` are run; unsaved edits (e.g. the reply the
   * user just typed) are saved first because the Agent reads the file.
   */
  private async handleRunFormAction(command: string, args: unknown): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const declared = getInteractionActionsForForm(getInteractionFormActions(), doc.form_kind);
      if (!declared.some(action => action.command === command)) {
        throw new Error('command is not declared for this form');
      }
      await vscode.workspace.save(this.document.uri);
      await vscode.commands.executeCommand(command, this.document.uri, args);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to run "${command}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Runs an interaction-form button's command (e.g. `xtaurida.clarifyApply`)
   * with this document's uri as its argument. The command must be one of
   * those declared for the document's own `form_kind`. Unsaved edits are
   * saved first, since the Agent command reads the form from disk — e.g.
   * Clarify's Apply would otherwise miss answers the user just typed.
   */
  private async handleRunInteractionAction(command: string): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const declared = getInteractionActionsForForm(getInteractionFormActions(), doc.form_kind);
      if (!declared.some(action => action.command === command)) {
        throw new Error('command is not declared for this form');
      }
      await vscode.workspace.save(this.document.uri);
      await vscode.commands.executeCommand(command, this.document.uri);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to run "${command}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles updating a node's value
   */
  private async handleUpdateValue(uuid: string, value: any): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = updateNodeValue(doc, uuid, value);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to update value: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles updating any node property
   */
  private async handleUpdateProperty(uuid: string, property: string, value: any): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = updateNodeProperty(doc, uuid, property, value);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to update property: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles the modified-field metadata popup's Accept — writes the user's
   * resolved per-field selection and clears `changes` for that item.
   */
  private async handleAcceptModifiedField(uuid: string, values: Record<string, any>): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = acceptModifiedField(doc, uuid, values);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to accept changes: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles the modified-field metadata popup's Reject — reverts that item
   * to its `changes.prev` snapshot and clears `changes`.
   */
  private async handleCancelModifiedField(uuid: string): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = cancelModifiedField(doc, uuid);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to cancel changes: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles the added/removed status popup's Accept/Reject, including
   * auto-resolving a paired item (see `resolveAddedRemovedItem`).
   */
  private async handleResolveAddedRemovedItem(uuid: string, action: 'accept' | 'reject'): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = resolveAddedRemovedItem(doc, uuid, action);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to ${action} change: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles the draft toolbar's Accept All — resolves every pending change
   * in the document at once, then saves, since Accept All is a one-shot
   * resolution the user expects to be committed immediately rather than
   * left as an unsaved edit.
   */
  private async handleAcceptAllChanges(): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = acceptAllChanges(doc);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
      await vscode.workspace.save(this.document.uri);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to accept all changes: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles the draft toolbar's Reject All — rejects every pending change
   * in the document at once, then saves (see `handleAcceptAllChanges`).
   */
  private async handleRejectAllChanges(): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = rejectAllChanges(doc);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
      await vscode.workspace.save(this.document.uri);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to reject all changes: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles adding a new component
   */
  private async handleAddComponent(parentUuid: string | null, node: XtformNode): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = addNode(doc, parentUuid, node);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to add component: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles deleting a component
   */
  private async handleDeleteComponent(uuid: string): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = deleteNode(doc, uuid);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to delete component: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles duplicating a component
   */
  private async handleDuplicateComponent(uuid: string): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);

      // Find the node to duplicate
      const nodeToDuplicate = findNode(doc, uuid);
      if (!nodeToDuplicate || !('type' in nodeToDuplicate) || nodeToDuplicate.type === 'Form') {
        throw new Error('Cannot duplicate root form or node not found');
      }

      // Deep clone the node
      const clonedNode: XtformNode = JSON.parse(JSON.stringify(nodeToDuplicate));

      // Generate new UUID for cloned node and all descendants
      function regenerateUuids(node: XtformNode): void {
        node.uuid = 'f-' + Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
        if (node.items && Array.isArray(node.items)) {
          for (const child of node.items) {
            regenerateUuids(child);
          }
        }
      }
      regenerateUuids(clonedNode);

      // Find parent of original node to add cloned node as sibling
      function findParentUuid(doc: XtformDocumentType, targetUuid: string): string | null {
        function search(node: XtformNode | XtformDocumentType, parentUuid: string | null): string | null {
          if (node.items && Array.isArray(node.items)) {
            for (const child of node.items) {
              if (child.uuid === targetUuid) {
                return parentUuid;
              }
              const result = search(child, node.uuid);
              if (result !== null) {
                return result;
              }
            }
          }
          return null;
        }
        return search(doc, null);
      }

      const parentUuid = findParentUuid(doc, uuid);
      const newDoc = addNode(doc, parentUuid, clonedNode);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to duplicate component: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles adding a new record to a Table component
   */
  private async handleAddTableRow(tableUuid: string, row: XtformTableRow): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = addTableRow(doc, tableUuid, row);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to add table row: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles removing a record from a Table component
   */
  private async handleDeleteTableRow(tableUuid: string, rowUuid: string): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = deleteTableRow(doc, tableUuid, rowUuid);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to delete table row: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles updating a single cell within a Table component's record
   */
  private async handleUpdateTableCell(tableUuid: string, rowUuid: string, columnUuid: string, value: any): Promise<void> {
    try {
      const doc = parseXtformDocument(this.document.content);
      const newDoc = updateTableCell(doc, tableUuid, rowUuid, columnUuid, value);
      const newContent = serializeXtformDocument(newDoc);
      this.document.setContent(newContent);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to update table cell: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Handles FormLink button actions (Select or Create)
   */
  private async handleFormLinkAction(uuid: string, action: string): Promise<void> {
    try {
      if (action === 'select') {
        vscode.window.showInformationMessage(`FormLink Select clicked for component ${uuid}`);
        // TODO: Implement form selection dialog
      } else if (action === 'create') {
        vscode.window.showInformationMessage(`FormLink Create clicked for component ${uuid}`);
        // TODO: Implement form creation
      }
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to handle FormLink action: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Selects the component a followed relation points at, once the webview is ready
   */
  public revealPending(): void {
    if (!this.webviewReady) {
      return;
    }
    const uuid = this.takePendingReveal();
    if (uuid) {
      this.panel.webview.postMessage({ type: 'select', uuid });
    }
  }

  /**
   * Finds the ASM database that holds relation targets: the nearest
   * `.xtaurida/asm.db` above this form, or else above a workspace folder.
   */
  private createRelationLookup(): RelationLookup | undefined {
    const starts = [
      path.dirname(this.document.uri.fsPath),
      ...(vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath)
    ];
    for (const start of starts) {
      const dbFile = findAsmDb(start, fs.existsSync);
      if (dbFile) {
        return new AsmRelationLookup(dbFile, openAsmDatabase, error => {
          this.output.warn(`Cannot read ${dbFile}: ${error instanceof Error ? error.message : String(error)}`);
        });
      }
    }
    return undefined;
  }

  /**
   * Resolves the relations of one item and sends them to the webview for its dropdown
   */
  private handleGetRelations(uuid: string): void {
    const node = findNode(parseXtformDocument(this.document.content), uuid);
    const lookup = this.createRelationLookup();
    const resolved = resolveRelations(parseRelations(node?.relations), lookup ?? { find: () => undefined });
    this.panel.webview.postMessage({
      type: 'relations',
      uuid,
      asmFound: lookup !== undefined,
      items: resolved.map(relation => ({
        type: relation.type,
        to: relation.to,
        kind: relation.target?.kind,
        label: relation.target?.label
      }))
    });
  }

  /**
   * Follows one relation of an item. The target is resolved again here, and
   * only identifiers listed in the item's own `relations` are accepted.
   */
  private async handleOpenRelation(uuid: string, to: string): Promise<void> {
    const node = findNode(parseXtformDocument(this.document.content), uuid);
    if (!parseRelations(node?.relations).some(relation => relation.to === to)) {
      return;
    }
    const target = this.createRelationLookup()?.find(to);
    if (!target) {
      vscode.window.showWarningMessage(`Relation target ${to} was not found.`);
      return;
    }
    try {
      await this.openTarget(target);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Cannot open ${target.path}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Sends the custom view files (`.xtform/views`) to the webview
   */
  private sendViews(): void {
    this.panel.webview.postMessage({ type: 'views', files: this.viewLoader.getFiles() });
  }

  private lockState() {
    return this.locks.state(lockKey(this.document.uri.fsPath)) ?? null;
  }

  private lockReason(): string | undefined {
    return this.locks.reason(lockKey(this.document.uri.fsPath));
  }

  /**
   * Sends updated content to webview
   */
  private updateWebview(): void {
    this.panel.webview.postMessage({
      type: 'update',
      content: this.document.content,
      quickActions: getFormQuickActions(),
      applyAction: getFormApplyAction() ?? null,
      interactionFormActions: getInteractionFormActions(),
      catalog: this.catalog.getSnapshot(),
      scale: getScale(),
      locked: this.lockState()
    });
  }
}
