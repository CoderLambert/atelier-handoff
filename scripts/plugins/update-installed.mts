/**
 * @file 从工作台运行时内部一键更新全部已安装的本机外部插件。
 * @implementation 读取运行时注入的自动化 origin 与单动作令牌，调用 update-all-local 窄口，按共享 Schema 校验结果并输出摘要与失败退出码。
 * @updated 2026-12-19T00:10:00+08:00
 */
import {
  externalPluginAutomationTokenHeader,
  externalPluginUpdateAllLocalPath,
  externalPluginUpdateAllLocalResponseSchema,
} from '#shared/plugins/external-api.js';

const origin = process.env.ATELIER_AUTOMATION_ORIGIN?.trim();
const token = process.env.ATELIER_AUTOMATION_TOKEN?.trim();

if (!origin || !token) {
  console.error(
    '未检测到工作台运行时注入的自动化地址或令牌，请在 Atelier 的脚本任务中运行本脚本。',
  );
  process.exitCode = 1;
} else {
  const response = await fetch(new URL(externalPluginUpdateAllLocalPath, origin), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [externalPluginAutomationTokenHeader]: token,
    },
    body: '{}',
  });

  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const detail =
      payload && typeof payload === 'object' && 'error' in payload ? payload.error : undefined;
    const message =
      detail && typeof detail === 'object' && 'message' in detail ? detail.message : undefined;
    console.error(
      `更新本地插件失败（HTTP ${response.status}）：${typeof message === 'string' ? message : '响应不可读'}`,
    );
    process.exitCode = 1;
  } else {
    const parsed = externalPluginUpdateAllLocalResponseSchema.safeParse(payload);
    if (!parsed.success) {
      console.error('更新接口返回了无法识别的结果。');
      process.exitCode = 1;
    } else {
      const result = parsed.data;
      console.log(
        `本地插件共 ${result.total} 个：更新 ${result.updatedCount}，已最新 ${result.upToDateCount}，待确认 ${result.needsConfirmationCount}，失败 ${result.failedCount}。`,
      );
      for (const item of result.results) {
        const version =
          item.version && item.version !== item.previousVersion
            ? `${item.previousVersion} -> ${item.version}`
            : item.previousVersion;
        console.log(
          `- [${item.status}] ${item.name} ${version}${item.reason ? `：${item.reason}` : ''}`,
        );
      }
      if (result.failedCount > 0) process.exitCode = 1;
    }
  }
}
