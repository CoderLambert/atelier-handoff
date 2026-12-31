/**
 * @file 文档截图流水线的 CLI 参数解析与场景清单定义。
 * @implementation 维护 10 个核心模块截图的场景 ID 与文件名映射，解析 --list、--only（支持逗号分隔与重复传参，自动去除 .jpg 后缀并校验未知 ID）与 --skip-compress 参数，供 capture-readme-screenshots.mts 增量重拍与单测复用。
 * @updated 2026-12-30T21:40:00-06:00
 */

export interface ShowcaseShotSpec {
  readonly id: string;
  readonly filename: string;
  readonly label: string;
}

export const SHOWCASE_SHOTS: readonly ShowcaseShotSpec[] = [
  { id: 'hero-workbench', filename: 'hero-workbench.jpg', label: '工作台全景（对话 + Git 差异）' },
  {
    id: 'agent-chat-permissions',
    filename: 'agent-chat-permissions.jpg',
    label: '对话流与四档权限选择器',
  },
  {
    id: 'code-workbench-markdown',
    filename: 'code-workbench-markdown.jpg',
    label: '代码工作台 Markdown 分屏与悬浮目录',
  },
  {
    id: 'code-workbench-problems',
    filename: 'code-workbench-problems.jpg',
    label: '代码工作台 TypeScript 与问题面板',
  },
  {
    id: 'terminal-workbench',
    filename: 'terminal-workbench.jpg',
    label: '代码工作台 Task Runner 控制台',
  },
  {
    id: 'git-workspace-history',
    filename: 'git-workspace-history.jpg',
    label: 'Git 分支历史与提交差异',
  },
  {
    id: 'plugins-api-studio',
    filename: 'plugins-api-studio.jpg',
    label: 'API Studio 本地接口调试',
  },
  {
    id: 'plugins-settings-hub',
    filename: 'plugins-settings-hub.jpg',
    label: '设置中心插件管理视图',
  },
  {
    id: 'automation-schedules',
    filename: 'automation-schedules.jpg',
    label: '定时自动化双执行器任务台',
  },
  {
    id: 'quick-actions-palette',
    filename: 'quick-actions-palette.jpg',
    label: 'Ctrl+Shift+K 快捷指令面板',
  },
] as const;

export const VALID_SHOT_IDS = new Set<string>(SHOWCASE_SHOTS.map((shot) => shot.id));

export interface ScreenshotCliOptions {
  readonly listOnly: boolean;
  readonly skipCompress: boolean;
  readonly selectedIds: ReadonlySet<string>;
}

function normalizeShotToken(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.endsWith('.jpg') || trimmed.endsWith('.png') ? trimmed.slice(0, -4) : trimmed;
}

export function parseScreenshotCliArgs(argv: readonly string[]): ScreenshotCliOptions {
  let listOnly = false;
  let skipCompress = false;
  const requested: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--list') {
      listOnly = true;
    } else if (arg === '--skip-compress') {
      skipCompress = true;
    } else if (arg.startsWith('--only=')) {
      const value = arg.slice('--only='.length);
      requested.push(...value.split(',').map(normalizeShotToken).filter(Boolean));
    } else if (arg === '--only') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing value for --only (expected comma-separated shot IDs).');
      }
      i += 1;
      requested.push(...next.split(',').map(normalizeShotToken).filter(Boolean));
    } else if (arg === '--help' || arg === '-h') {
      listOnly = true;
    } else {
      throw new Error(
        `Unknown CLI argument: "${arg}". Supported: --list, --only <ids>, --skip-compress`,
      );
    }
  }

  if (requested.length === 0) {
    return {
      listOnly,
      skipCompress,
      selectedIds: new Set(SHOWCASE_SHOTS.map((shot) => shot.id)),
    };
  }

  const unknown = requested.filter((id) => !VALID_SHOT_IDS.has(id));
  if (unknown.length > 0) {
    const validList = SHOWCASE_SHOTS.map((shot) => shot.id).join(', ');
    throw new Error(`Unknown shot ID(s): ${unknown.join(', ')}. Valid IDs: ${validList}`);
  }

  return {
    listOnly,
    skipCompress,
    selectedIds: new Set(requested),
  };
}
