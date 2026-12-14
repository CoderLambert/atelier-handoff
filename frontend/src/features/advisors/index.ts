/**
 * @file 专家顾问前端特性唯一对外出口。
 * @implementation 暴露选择器触发器、已挂载 Chip、冲突横幅、首次信任弹窗、单轮快照胶囊、组合 Hook 与纯逻辑校验函数。
 * @updated 2026-12-11T05:00:00-08:00
 */
export { ActiveAdvisorChip } from './components/active-advisor-chip';
export { AdvisorConflictBanner } from './components/advisor-conflict-banner';
export { AdvisorGithubImportDialog } from './components/advisor-github-import-dialog';
export { AdvisorPickerTrigger } from './components/advisor-picker-popover';
export { AdvisorSnapshotPill } from './components/advisor-snapshot-pill';
export { AdvisorTrustDialog } from './components/advisor-trust-dialog';
export { useComposerAdvisor } from './use-composer-advisor';
export {
  advisorTrustKey,
  filterAdvisorItems,
  formatAdvisorSnapshotTooltip,
  isAdvisorNativeConflict,
  parseAdvisorSlashCommand,
  readTrustedAdvisorKeys,
  requiresProjectAdvisorTrust,
  resolveCompositeMemberLabels,
  saveTrustedAdvisorKey,
} from './advisor-ui-model';
