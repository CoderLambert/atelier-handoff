/**
 * @file Adapts the Excalidraw editor to a project-scoped text document.
 * @implementation Binds scene load, immediate save and flush to the trusted writer and displays persistence failures above the canvas.
 * @updated 2027-01-01T02:34:55+08:00
 */
import { installFrame } from '../frame-rpc.js';
import { createTextDocument } from '../sdk/document-session.js';
function report(error: unknown | null) {
  const existing = document.getElementById('orca-save-error');
  if (error === null) {
    existing?.remove();
    return;
  }
  const alert = existing ?? document.createElement('div');
  alert.id = 'orca-save-error';
  alert.className = 'orca-excalidraw-save';
  alert.setAttribute('role', 'alert');
  alert.textContent =
    (document.documentElement.lang.startsWith('zh')
      ? '白板存储失败 · '
      : 'Drawing storage failed · ') + String(error);
  document.body.append(alert);
}
installFrame(({ call }) => {
  const doc = createTextDocument(
    {
      load: () => call('drawing.load'),
      save: (content) => call('drawing.save', content),
      flush: () => call('drawing.flush'),
    },
    report,
  );
  return { document: doc.api, dispose: doc.dispose };
});
