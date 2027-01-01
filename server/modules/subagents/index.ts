/**
 * @file 提供动态角色目录、确认新建、委派解析和受限业务操作入口。
 * @implementation 暴露点名快照与复核入口，不向接口层泄露文件扫描和授权原语。
 * @updated 2027-01-01T00:03:00+08:00
 */
export { listSubagents } from './registry.js';
export { prepareSubagentBindings, assertSubagentBindings } from './bindings.js';
export { createSubagentCreationService } from './creation/service.js';
export { resolveRunSubagents } from './resolve-run.js';
export { invokeSubagentOperation } from './operations/service.js';
export { previewSubagentDraft } from './draft.js';
export { previewTools } from './tool-preview.js';
