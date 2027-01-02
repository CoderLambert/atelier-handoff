/**
 * @file 外部预览页的独立沙箱滚轮监听。
 * @implementation 只转交分屏观察期间的可信滚动增量，不向网页暴露工作台桥接。
 * @updated 2027-01-02T13:59:00+08:00
 */
import { ipcRenderer } from 'electron';

let observing = false;
ipcRenderer.on('preview:observe', (_, enabled: unknown) => {
  observing = enabled === true;
});
window.addEventListener(
  'wheel',
  (event) => {
    if (!observing || !event.isTrusted || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 600 : 1;
    const horizontal = event.shiftKey && !event.deltaX;
    ipcRenderer.send(
      'preview:wheel',
      (horizontal ? event.deltaY : event.deltaX) * unit,
      horizontal ? 0 : event.deltaY * unit,
    );
  },
  { capture: true, passive: false },
);
