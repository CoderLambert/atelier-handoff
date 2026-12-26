/**
 * @file 聚合导出检查器面板、追踪工具与系统设置双语词条目录。
 * @implementation 按子域拆分为面板预览、追踪与工具、常规设置、模型与供应商设置以及语音设置五个子目录后聚合导出，保持原有 key 路径 100% 兼容。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { inspectorPanel } from './inspector/panel.js';
import { inspectorPreview } from './inspector/preview.js';
import { inspectorTrace } from './inspector/trace.js';
import { inspectorTools } from './inspector/tools.js';
import { inspectorSettingsVoice } from './inspector/settings-voice.js';
import { inspectorSettingsProviders } from './inspector/settings-providers.js';
import { inspectorSettingsGeneral } from './inspector/settings-general.js';

export const inspector = {
  ...inspectorPanel,
  ...inspectorPreview,
  ...inspectorTrace,
  ...inspectorTools,
  ...inspectorSettingsVoice,
  ...inspectorSettingsProviders,
  ...inspectorSettingsGeneral,
} as const;
