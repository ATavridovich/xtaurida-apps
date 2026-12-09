import { CustomView, registerView, unregisterViewsFromFile } from './components/registry';

/** One custom view source file, as sent by the extension host. */
export interface ViewFile {
  /** Path relative to the views folder; identifies the file across reloads. */
  file: string;
  /** Script text (`.js`) or stylesheet text (`.css`). */
  content: string;
}

/** Reports a script that failed while loading. */
export type ViewErrorReporter = (file: string, message: string) => void;

declare global {
  interface Window {
    xtform?: { registerView(type: string, view: CustomView): void };
  }
}

const FILE_ATTRIBUTE = 'data-xtform-view-file';

/**
 * Makes the files the current set of custom views: removes whatever earlier
 * versions registered or injected, then runs every script and applies every
 * stylesheet. Scripts run as nonce'd inline scripts (the page's CSP allows
 * nothing else) and call `xtform.registerView`. A script that throws is
 * reported and registers nothing, so its views fall back to the base
 * component.
 */
export function loadViewFiles(files: ViewFile[], nonce: string, report: ViewErrorReporter): void {
  document.querySelectorAll(`[${FILE_ATTRIBUTE}]`).forEach(element => {
    unregisterViewsFromFile(element.getAttribute(FILE_ATTRIBUTE) ?? '');
    element.remove();
  });

  let currentFile = '';
  window.xtform = { registerView: (type, view) => registerView(type, view, currentFile) };

  for (const { file, content } of files) {
    currentFile = file;
    const isStyle = file.endsWith('.css');
    const element = document.createElement(isStyle ? 'style' : 'script');
    element.setAttribute(FILE_ATTRIBUTE, file);
    if (!isStyle) {
      element.nonce = nonce;
    }
    element.textContent = content;

    let failure: string | undefined;
    const onError = (event: ErrorEvent): void => {
      failure = event.message;
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      document.head.appendChild(element);
    } finally {
      window.removeEventListener('error', onError);
    }
    if (failure !== undefined) {
      unregisterViewsFromFile(file);
      report(file, failure);
    }
  }
}
