/**
 * @file 外部独立插件管理模块薄门面导出。
 * @implementation 保留原路径显式命名导出，底层实现已按职责拆入 external-plugin/ 子目录。
 * @updated 2026-12-26T06:31:00-08:00
 */
export {
  OFFICIAL_PLUGIN_EXAMPLES,
  type OfficialExampleDescriptionKey,
  type OfficialExampleTitleKey,
  type OfficialPluginExample,
} from './external-plugin/catalog';
export {
  ExternalPluginInstallDialog,
  type ExternalPluginInstallDialogProps,
} from './external-plugin/install-dialog';
export {
  ExternalPluginRowActions,
  type ExternalPluginRowActionsProps,
} from './external-plugin/row-actions';
