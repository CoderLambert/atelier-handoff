/**
 * @file 统一解析插件快捷命令的双语标题与描述。
 * @implementation 优先读取插件通过 Manifest 或 Host SDK 声明的 titleZh/description/descriptionZh，并对已知官方社区插件提供中文与英文兜底文案，消除快捷入口中英文混杂与裸插件 ID 展示。
 * @updated 2026-12-27T22:00:00-08:00
 */
export interface PluginCommandCopyInput {
  readonly pluginId: string;
  readonly id: string;
  readonly title: string;
  readonly titleZh?: string;
  readonly description?: string;
  readonly descriptionZh?: string;
}

interface BilingualCommandCopy {
  readonly zh: { readonly title: string; readonly description: string };
  readonly en: { readonly title: string; readonly description: string };
}

const KNOWN_PLUGIN_COMMAND_COPY: Readonly<Record<string, BilingualCommandCopy>> = {
  'community.code-explorer-ide:open-diff': {
    zh: {
      title: '代码工作台：打开 Git 差异',
      description: '在代码工作台中查看文件的 Git 变更差异',
    },
    en: {
      title: 'Code Explorer: Open Git Diff',
      description: 'Inspect Git changes for the current file in Code Explorer',
    },
  },
  'community.code-explorer-ide:open-search': {
    zh: {
      title: '代码工作台：工作区搜索',
      description: '在当前项目中搜索文本或 AST 结构代码',
    },
    en: {
      title: 'Code Explorer: Search in Workspace',
      description: 'Search text or AST patterns across the workspace',
    },
  },
  'community.code-explorer-ide:open-replace': {
    zh: {
      title: '代码工作台：工作区替换',
      description: '在当前项目中批量查找并替换代码',
    },
    en: {
      title: 'Code Explorer: Replace in Workspace',
      description: 'Find and replace across files in the workspace',
    },
  },
  'community.code-explorer-ide:focus-outline': {
    zh: {
      title: '代码工作台：跳转代码符号',
      description: '在文件大纲中快速定位函数、类与符号',
    },
    en: {
      title: 'Code Explorer: Go to Symbol in Outline',
      description: 'Jump to functions, classes, and symbols in the outline',
    },
  },
  'community.code-explorer-ide:quick-open': {
    zh: {
      title: '代码工作台：快速打开文件',
      description: '按文件名模糊搜索并打开项目文件',
    },
    en: {
      title: 'Code Explorer: Quick Open File',
      description: 'Fuzzy-search and open project files by name',
    },
  },
  'community.git-release-pilot:open-pilot': {
    zh: {
      title: 'Git 发布助手：打开提交与发布台',
      description: '查看变更、生成提交说明并管理版本发布',
    },
    en: {
      title: 'Git Release Pilot: Open Commit & Release Studio',
      description: 'Review changes, craft commits, and manage releases',
    },
  },
  'community.git-release-pilot:open-diff': {
    zh: {
      title: 'Git 发布助手：打开文件差异',
      description: '在提交与发布台中查看文件变更差异',
    },
    en: {
      title: 'Git Release Pilot: Open File Diff',
      description: 'Inspect file changes inside Git Release Pilot',
    },
  },
  'community.notify-hub:open-hub': {
    zh: {
      title: '通知中心：配置 Webhook 与通知',
      description: '管理飞书、钉钉、Slack 与自定义 Webhook 通知',
    },
    en: {
      title: 'Notify Hub: Configure Webhooks & Notifications',
      description: 'Manage Feishu, DingTalk, Slack, and custom webhooks',
    },
  },
  'community.api-studio:open-studio': {
    zh: {
      title: 'API 工作台：打开接口调试台',
      description: '调试 HTTP 接口、管理文档与本地 Mock 服务',
    },
    en: {
      title: 'API Studio: Open API Workbench',
      description: 'Debug HTTP endpoints, API docs, and local mock servers',
    },
  },
  'community.agent-guard:open-console': {
    zh: {
      title: '安全守卫：打开安全与审计控制台',
      description: '查看拦截记录、切换守卫模式与管理路径规则',
    },
    en: {
      title: 'Agent Guard: Open Security & Audit Console',
      description: 'Inspect blocked calls, guard modes, and path policies',
    },
  },
  'community.project-memory:open-studio': {
    zh: {
      title: '项目记忆：打开记忆工作台',
      description: '管理项目级长期记忆、自动注入与知识条目',
    },
    en: {
      title: 'Project Memory: Open Memory Studio',
      description: 'Manage project-level memories and auto-injection rules',
    },
  },
  'community.task-runner:open-console': {
    zh: {
      title: '任务运行器：打开任务与测试控制台',
      description: '发现并运行项目脚本、构建命令与测试任务',
    },
    en: {
      title: 'Task Runner: Open Task & Test Console',
      description: 'Discover and run project scripts, builds, and tests',
    },
  },
};

export function resolvePluginCommandCopy(
  cmd: PluginCommandCopyInput,
  locale: string,
): { title: string; subtitle: string } {
  const known = KNOWN_PLUGIN_COMMAND_COPY[`${cmd.pluginId}:${cmd.id}`];
  if (locale.toLowerCase().startsWith('zh')) {
    const title = cmd.titleZh?.trim() || known?.zh.title || cmd.title;
    const subtitle =
      cmd.descriptionZh?.trim() ||
      known?.zh.description ||
      cmd.description?.trim() ||
      known?.en.description ||
      cmd.pluginId;
    return { title, subtitle };
  }
  const title = cmd.title;
  const subtitle = cmd.description?.trim() || known?.en.description || cmd.pluginId;
  return { title, subtitle };
}
