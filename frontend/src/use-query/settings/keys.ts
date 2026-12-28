/**
 * @file 定义应用设置的查询与修改键。
 * @implementation 集中提供配置快照、模型和快捷偏好的缓存键及配置保存的 mutation key。
 * @updated 2026-12-15T23:25:00+08:00
 */
export const settingsKeys = {
  config: ['config'] as const,
  models: ['models'] as const,
  updateConfig: ['config', 'update'] as const,
  testWebSearch: ['config', 'web-search-test'] as const,
  testVoiceStt: ['config', 'voice-stt-test'] as const,
  testVoiceTts: ['config', 'voice-tts-test'] as const,
  discoverVoiceTts: ['config', 'voice-tts-discover'] as const,
  designVoiceTts: ['config', 'voice-tts-design'] as const,
  saveVoiceTtsPreset: ['config', 'voice-tts-preset-save'] as const,
  presetAudioVoiceTts: ['config', 'voice-tts-preset-audio'] as const,
  deleteVoiceTtsPreset: ['config', 'voice-tts-preset-delete'] as const,
  gatewayLogin: ['config', 'gateway-login'] as const,
  taskPlanning: ['settings', 'task-planning'] as const,
  shortcuts: ['settings', 'shortcuts'] as const,
  quickActions: ['settings', 'quick-actions'] as const,
  worktreeRoot: ['settings', 'worktree-root'] as const,
};
