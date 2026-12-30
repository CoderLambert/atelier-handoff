/**
 * @file 紧凑布局验收的纯数据夹具、双语文案与合成渲染入口脚本。
 * @implementation 集中定义项目、会话、运行记录、工具调用、交付物、模型目录、快照构造与合成桌面桥接脚本；模块顶层无任何 IO 副作用。
 * @updated 2026-12-29T21:14:00-06:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type {
  AppConfig,
  Artifact,
  GatewayModelCatalog,
  Message,
  Project,
  Run,
  Session,
  ToolCall,
} from '#shared/types.js';

export type Locale = 'zh-CN' | 'en';

export interface CaseResult {
  locale: Locale;
  width: number;
  height: number;
  checks: string[];
  measurements?: Record<string, number>;
  conversationRows?: string;
  screenshot?: string;
  error?: string;
}

export const firstId = '22222222-2222-4222-8222-222222222222';
export const secondId = '22222222-2222-4222-8222-333333333333';
export const otherId = '22222222-2222-4222-8222-444444444444';
const at = '2026-11-26T10:00:00.000Z';
export const draftText = '保留的草稿 / Preserved draft';
export const longTitle =
  '紧凑布局验收 — A deliberately long session title that must stay readable without widening the workspace or pushing its controls away';

export const projects: [Project, Project] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Alpha workspace',
    path: '/fixture/alpha',
    branch: 'fixture-alpha',
    available: true,
    createdAt: at,
  },
  {
    id: '11111111-1111-4111-8111-222222222222',
    name: 'Beta workspace',
    path: '/fixture/beta',
    branch: 'fixture-beta',
    available: true,
    createdAt: at,
  },
];

export const firstProject = projects[0];
export const otherProject = projects[1];
assert.ok(firstProject && otherProject);

export function createFixtureSession(id: string, projectId: string, title: string): Session {
  return {
    id,
    projectId,
    title,
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: {
      text: draftText,
      mode: 'readonly',
      model: 'fixture-model',
      contextPaths: [],
      attachmentIds: [],
    },
  };
}

export const originalSessions: Session[] = [
  createFixtureSession(firstId, firstProject.id, longTitle),
  createFixtureSession(secondId, firstProject.id, 'Alpha follow-up session'),
  createFixtureSession(otherId, otherProject.id, 'Beta project session'),
];

export const config: AppConfig = {
  gateway: 'http://fixture.invalid',
  model: 'fixture-model',
  maxTurns: 1,
  timeoutMs: 1000,
};

export const run: Run = {
  id: '33333333-3333-4333-8333-333333333333',
  sessionId: firstId,
  projectId: firstProject.id,
  prompt: 'Review the compact workspace layout.',
  status: 'completed',
  mode: 'readonly',
  createdAt: at,
  startedAt: at,
  endedAt: at,
  reason: null,
  error: null,
  retryOf: null,
  contextPaths: [],
  attachmentIds: [],
  plan: [],
  usage: null,
  config,
};

export const tool: ToolCall = {
  id: '55555555-5555-4555-8555-555555555555',
  runId: run.id,
  sessionId: firstId,
  name: 'Read',
  inputSummary: 'layout-report.txt',
  status: 'succeeded',
  output: 'Fixture read completed.',
  startedAt: at,
  endedAt: at,
};

const artifactText = 'Compact layout review: navigation, keyboard access and viewport sizing.';

export const artifact: Artifact = {
  id: '66666666-6666-4666-8666-666666666666',
  runId: run.id,
  sessionId: firstId,
  projectId: firstProject.id,
  name: 'layout-report.txt',
  mime: 'text/plain',
  size: Buffer.byteLength(artifactText),
  fingerprint: createHash('sha256').update(artifactText).digest('hex'),
  availability: 'available',
  createdAt: at,
};

export const failedRun: Run = {
  ...run,
  id: '33333333-3333-4333-8333-444444444444',
  sessionId: secondId,
  status: 'failed',
  error: 'Fixture execution failed.',
};

const failedMessages: Message[] = [
  {
    id: '44444444-4444-4444-8444-333333333333',
    sessionId: secondId,
    runId: failedRun.id,
    role: 'user',
    text: '验证失败后仍能查看执行轨迹并重新开始。',
    createdAt: at,
  },
];

const messages: Message[] = [
  {
    id: '44444444-4444-4444-8444-111111111111',
    sessionId: firstId,
    runId: run.id,
    role: 'user',
    text: '检查会话、项目和输入框是否始终可达。',
    createdAt: at,
  },
  {
    id: '44444444-4444-4444-8444-222222222222',
    sessionId: firstId,
    runId: run.id,
    role: 'assistant',
    text: 'The fixture contains two projects, a long session title, and a saved draft. No model is called.',
    createdAt: at,
  },
];

export const catalog: GatewayModelCatalog = {
  defaultModel: config.model,
  routesAvailable: true,
  models: [{ id: config.model }],
  discovery: {
    routes: { status: 'ready', modelCount: 1 },
    codex: { status: 'ready', modelCount: 0 },
  },
};

export const labels = {
  'zh-CN': {
    navigation: '工作空间导航',
    menu: '会话与项目',
    all: '全部会话',
    projects: '工作空间设置',
    openProjects: '打开工作空间设置',
    projectDialog: '绑定项目目录',
    search: '搜索项目或会话',
    closeSearch: '关闭搜索',
    collapse: '收起侧栏',
    expand: '展开侧栏',
    conversation: '会话',
    trace: '执行轨迹',
    artifacts: '交付物',
    runs: '执行记录',
    extensions: '扩展',
    agents: '智能体',
    settings: '工作台设置',
    mode: '运行模式',
    readonly: '只读',
    model: '模型与推理深度',
    terminal: '终端',
    browser: '浏览器',
    closeTerminal: '收起终端面板',
    closeBrowser: '收起浏览器面板',
    context: '上下文',
    upload: '上传附件',
    currentConversation: '当前会话内容',
    viewTrace: '查看执行轨迹',
    runResult: '本轮运行结果',
    retry: '只读续接',
    previewArtifact: '预览：layout-report.txt',
    downloadArtifact: '下载：layout-report.txt',
    toolSummary: '1 / 1 项工具',
  },
  en: {
    navigation: 'Workspace navigation',
    menu: 'Sessions and projects',
    all: 'All sessions',
    projects: 'Workspace settings',
    openProjects: 'Open workspace settings',
    projectDialog: 'Bind a project directory',
    search: 'Search projects or sessions',
    closeSearch: 'Close search',
    collapse: 'Collapse sidebar',
    expand: 'Expand sidebar',
    conversation: 'Conversation',
    trace: 'Activity',
    artifacts: 'Deliverables',
    runs: 'Run history',
    extensions: 'Extensions',
    agents: 'Agents',
    settings: 'Workbench settings',
    mode: 'Run mode',
    readonly: 'Read only',
    model: 'Model and reasoning effort',
    terminal: 'Terminal',
    browser: 'Browser',
    closeTerminal: 'Hide terminal panel',
    closeBrowser: 'Hide browser panel',
    context: 'Context',
    upload: 'Upload attachment',
    currentConversation: 'Current conversation',
    viewTrace: 'View execution trace',
    runResult: 'Run result for this turn',
    retry: 'Resume read-only',
    previewArtifact: 'Preview: layout-report.txt',
    downloadArtifact: 'Download: layout-report.txt',
    toolSummary: '1 / 1 tool',
  },
} as const;

export function createSnapshot(current: Session) {
  const project = projects.find(({ id }) => id === current.projectId);
  assert.ok(project);
  return {
    session: current,
    project,
    runs: current.id === firstId ? [run] : current.id === secondId ? [failedRun] : [],
    messages: current.id === firstId ? messages : current.id === secondId ? failedMessages : [],
    tools: current.id === firstId ? [tool] : [],
    permissions: [],
    artifacts: current.id === firstId ? [artifact] : [],
    attachments: [],
    events: [],
    cursor: 0,
  };
}

// The browser bridge is deliberately synthetic. The real React desktop path still renders.
export const fixtureEntry = `
const locale = new URLSearchParams(location.search).get('locale') === 'en' ? 'en' : 'zh-CN';
localStorage.clear();
localStorage.setItem('atelier.ui-language.v1', locale);
const listeners = new Set();
window.atelierDesktop = {
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  async command(projectId) {
    const state = {projectId,tabs:[],activeTabId:null,agentTabId:null,url:'',title:'',control:false,busy:false,transferring:false};
    for (const listener of listeners) listener(state);
  },
  layout() {}
};
await import('/src/main.tsx');
`;
