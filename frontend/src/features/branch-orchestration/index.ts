/**
 * @file 分支编排特性模块统一出口（barrel）。
 * @implementation 向 app/browser 等外部调用方暴露 BranchWaveDialog 组件与聚焦目标类型，隔离内部面板实现细节。
 * @updated 2026-12-26T02:10:00-06:00
 */
export { BranchWaveDialog, type BranchWaveFocusTarget } from './branch-wave-dialog';
