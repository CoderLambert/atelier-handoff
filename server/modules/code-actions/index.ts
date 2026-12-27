/**
 * @file 暴露 server/modules/code-actions 的公共具名导出入口，禁止通配重导出。
 * @implementation 聚合上下文组装、路径校验、逆序补丁应用、虚拟 URI Dry-Run 门禁与无状态修复编排器。
 * @updated 2026-12-27T10:14:00-08:00
 */
export {
  buildAstFixContext,
  extractTopImportBlock,
  extractViolationWindow,
  validateAstFixFilePath,
  wrapUntrustedRuleHint,
  type AstFixContext,
  type BuildAstFixContextParams,
} from './context-builder.js';
export {
  applyNonOverlappingTextEdits,
  buildVirtualDryRunSiblingPath,
  runAstFixDryRunGate,
  type DryRunGateParams,
  type DryRunGateResult,
  type VirtualTsCheckParams,
} from './dry-run-gate.js';
export {
  runAstFixSession,
  type AstFixGenerateParams,
  type AstFixGenerateResult,
  type RunAstFixSessionParams,
} from './ast-fix-runner.js';
