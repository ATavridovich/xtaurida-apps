import * as vscode from 'vscode';
import { XtformEditorProvider } from './xtformEditorProvider';
import { ComponentRegistry } from './components';
import { XtformApi } from './api';
import { ViewLoader } from './viewLoader';

/**
 * Extension activation point
 */
export async function activate(context: vscode.ExtensionContext): Promise<XtformApi> {
  console.log('XTForm extension is now active');

  const output = vscode.window.createOutputChannel('XTForm', { log: true });
  const registry = new ComponentRegistry(context.extensionUri, output);
  await registry.initialize();
  const viewLoader = new ViewLoader(output);
  await viewLoader.reload();
  context.subscriptions.push(
    output,
    registry,
    viewLoader,
    vscode.commands.registerCommand('xtform.reloadComponentCatalog', () => registry.reload())
  );

  // Register custom editor provider
  const provider = new XtformEditorProvider(context.extensionUri, registry, viewLoader, output);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      XtformEditorProvider.viewType,
      provider,
      {
        webviewOptions: { retainContextWhenHidden: true },
        supportsMultipleEditorsPerDocument: false
      }
    )
  );

  return { apiVersion: 1, components: registry };
}

/**
 * Extension deactivation point
 */
export function deactivate() {
  console.log('XTForm extension is now deactivated');
}
