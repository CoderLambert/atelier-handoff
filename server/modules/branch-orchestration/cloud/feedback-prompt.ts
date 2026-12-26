/**
 * @file 构造单分支隔离验收失败后的云端会话回灌提示词。
 * @implementation 拼接失败命令尾部输出、越界文件告警、独占路径约束与补充说明，供单分支自动回灌与人工回灌共用。
 * @updated 2026-12-26T12:40:00+08:00
 */
import type { VerificationCommandResult } from '#shared/branch-orchestration/index.js';

export function buildVerificationFailureFeedbackPrompt(options: {
  branchName: string;
  exclusivePaths: string[];
  commandResults: VerificationCommandResult[];
  outOfScopeFiles: string[];
  extraNote?: string;
}): string {
  const sections: string[] = [
    `本地隔离验收未通过，请在分支 \`${options.branchName}\` 上修复以下问题后重新提交并推送：`,
  ];

  const failedCommands = options.commandResults.filter((r) => r.exitCode !== 0 || r.timedOut);
  if (failedCommands.length > 0) {
    sections.push('### 失败的验收命令');
    for (const item of failedCommands) {
      const tail = item.output.trim().slice(-1_500);
      const statusLabel = item.timedOut ? '超时' : `退出码 ${item.exitCode}`;
      sections.push(
        `- 命令：\`${item.command}\`（${statusLabel}）\n\`\`\`\n${tail || '(无输出)'}\n\`\`\``,
      );
    }
  }

  if (options.outOfScopeFiles.length > 0) {
    sections.push(
      `### 越界修改告警\n以下文件超出了约定路径边界，请还原或移回约定目录：\n${options.outOfScopeFiles
        .slice(0, 30)
        .map((f) => `- ${f}`)
        .join('\n')}`,
    );
  }

  if (options.exclusivePaths.length > 0) {
    sections.push(
      `### 路径约束\n请仅修改以下路径范围内的文件：${options.exclusivePaths.join(', ')}`,
    );
  }

  if (options.extraNote?.trim()) {
    sections.push(`### 补充说明\n${options.extraNote.trim()}`);
  }

  return sections.join('\n\n').slice(0, 12_000);
}
