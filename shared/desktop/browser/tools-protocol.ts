/**
 * @file 定义桌面浏览器 Agent 工具调用协议、参数校验与分操作时限。
 * @implementation 仅在桌面 IPC 接受 Gemini 预期草稿，通用工具参数维持原有边界。聚焦已核对的提及草稿。
 * @updated 2027-01-02T14:27:08+08:00
 */
import { z } from 'zod';
import {
  desktopBrowserProjectIdSchema,
  desktopBrowserProtocolVersion,
  desktopBrowserRequestIdSchema,
  desktopBrowserUrlSchema,
} from './state.js';

const callHeader = {
  type: z.literal('desktop-browser-call'),
  protocolVersion: z.literal(desktopBrowserProtocolVersion),
  id: desktopBrowserRequestIdSchema,
  projectId: desktopBrowserProjectIdSchema,
  runId: z.uuid(),
  tabId: z.uuid().optional(),
  allowedOrigins: z
    .array(
      desktopBrowserUrlSchema.refine(
        (value) => URL.canParse(value) && new URL(value).origin === value,
      ),
    )
    .max(256)
    .optional(),
};
const reference = z
  .string()
  .regex(/^r[1-9]\d*-[1-9]\d*$/)
  .max(64);
const snapshotFindSchema = z
  .strictObject({
    role: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(240).optional(),
    exact: z.boolean().optional(),
    editable: z.literal(true).optional(),
  })
  .refine(
    (query) => Boolean(query.role || query.name || query.editable),
    '请至少指定一个查找条件。',
  );

export type DesktopBrowserSnapshotFind = z.infer<typeof snapshotFindSchema>;

export const desktopBrowserAccessibilitySnapshotSchema = z
  .strictObject({
    rootRef: reference.optional(),
    maxNodes: z.int().min(10).max(600).optional(),
    find: snapshotFindSchema
      .optional()
      .describe(
        'Search all controls in the page instead of printing the tree. Do not combine with rootRef.',
      ),
  })
  .refine(({ rootRef, find }) => !(rootRef && find), '定向查找不能与子树引用同时使用。');

const targetSchema = z.strictObject({
  target: reference.optional(),
  ref: reference.optional(),
  element: z.string().max(4_000).optional(),
});
const hasTarget = (value: z.infer<typeof targetSchema>) =>
  Boolean(value.target || value.ref) && (!value.target || !value.ref || value.target === value.ref);

export const desktopBrowserArgs = {
  browser_open_tab: z.strictObject({
    url: desktopBrowserUrlSchema,
    waitUntil: z.enum(['domcontentloaded', 'load']).optional(),
    activate: z.boolean().optional(),
    geminiRestore: z.literal(true).optional(),
    geminiStartupRecovery: z.literal(true).optional(),
  }),
  browser_navigate: z.strictObject({
    url: desktopBrowserUrlSchema,
    waitUntil: z.enum(['domcontentloaded', 'load']).optional(),
    includeSnapshot: z.boolean().optional(),
  }),
  browser_navigate_history: z.strictObject({
    action: z.enum(['back', 'forward', 'reload']),
    includeSnapshot: z.boolean().optional(),
  }),
  browser_snapshot: desktopBrowserAccessibilitySnapshotSchema
    .safeExtend({
      geminiTask: z.literal(true).optional(),
    })
    .refine(
      ({ geminiTask, rootRef, find, maxNodes }) =>
        !geminiTask || (rootRef === undefined && find === undefined && maxNodes === undefined),
      'Gemini 固定字段观察不能与通用快照参数同时使用。',
    ),
  browser_take_screenshot: z.strictObject({
    type: z.literal('png').optional(),
    filename: z.string().max(512).optional(),
    fullPage: z.boolean().optional(),
  }),
  browser_click: z
    .strictObject({
      ...targetSchema.shape,
      doubleClick: z.boolean().optional(),
      button: z.enum(['left', 'right', 'middle']).optional(),
      includeSnapshot: z.boolean().optional(),
    })
    .refine(hasTarget, '请提供当前页面的有效引用。'),
  browser_type: z
    .strictObject({
      ...targetSchema.shape,
      text: z.string().max(32_000),
      clear: z.boolean().optional(),
      submit: z.boolean().optional(),
      slowly: z.literal(false).optional(),
      includeSnapshot: z.boolean().optional(),
    })
    .refine(hasTarget, '请提供当前页面的有效引用。'),
  browser_fill_form: z.strictObject({
    fields: z
      .array(
        z
          .strictObject({
            target: reference.optional(),
            ref: reference.optional(),
            value: z.string().max(4_000),
            clear: z.boolean().optional(),
          })
          .refine(hasTarget, '请提供当前页面的有效引用。'),
      )
      .min(1)
      .max(30),
    includeSnapshot: z.boolean().optional(),
  }),
  browser_hover: z
    .strictObject({
      ...targetSchema.shape,
      includeSnapshot: z.boolean().optional(),
    })
    .refine(hasTarget, '请提供当前页面的有效引用。'),
  browser_scroll: z.strictObject({
    direction: z.enum(['up', 'down', 'left', 'right']).optional(),
    amount: z.number().finite().min(1).max(10_000).optional(),
    target: reference.optional(),
    ref: reference.optional(),
    includeSnapshot: z.boolean().optional(),
  }),
  browser_press_key: z.strictObject({
    key: z.string().min(1).max(64),
    modifiers: z
      .array(z.enum(['Control', 'Shift', 'Alt', 'Meta']))
      .max(4)
      .optional(),
    includeSnapshot: z.boolean().optional(),
  }),
  browser_select_option: z
    .strictObject({
      ...targetSchema.shape,
      value: z.string().max(1_000).optional(),
      label: z.string().max(1_000).optional(),
      includeSnapshot: z.boolean().optional(),
    })
    .refine(hasTarget, '请提供当前页面的有效引用。')
    .refine(
      (value) => value.value !== undefined || value.label !== undefined,
      '请提供要选中的选项值或文本。',
    ),
  browser_wait_for: z
    .strictObject({
      text: z.string().min(1).max(500).optional(),
      textGone: z.string().min(1).max(500).optional(),
      timeoutMs: z.int().min(100).max(25_000).optional(),
      includeSnapshot: z.boolean().optional(),
    })
    .refine(
      (value) =>
        value.text !== undefined || value.textGone !== undefined || value.timeoutMs !== undefined,
      '请提供等待的文本条件或等待时长。',
    ),
  browser_handle_dialog: z.strictObject({
    accept: z.boolean(),
    promptText: z.string().max(4_000).optional(),
    includeSnapshot: z.boolean().optional(),
  }),
};
export type DesktopBrowserToolName = keyof typeof desktopBrowserArgs;

const desktopBrowserReadOnlyTools = new Set<DesktopBrowserToolName>([
  'browser_snapshot',
  'browser_take_screenshot',
  'browser_scroll',
  'browser_hover',
  'browser_wait_for',
]);

const desktopBrowserInputTools = new Set<DesktopBrowserToolName>([
  'browser_click',
  'browser_type',
  'browser_fill_form',
  'browser_press_key',
  'browser_select_option',
  'browser_handle_dialog',
]);

export const isDesktopBrowserReadOnlyTool = (name: DesktopBrowserToolName): boolean =>
  desktopBrowserReadOnlyTools.has(name);

export const isDesktopBrowserInputTool = (name: DesktopBrowserToolName): boolean =>
  desktopBrowserInputTools.has(name);

export const desktopBrowserTimeoutMs = (name: DesktopBrowserToolName) =>
  name === 'browser_open_tab' || name === 'browser_navigate' || name === 'browser_navigate_history'
    ? 60_000
    : 30_000;
export const desktopBrowserIpcGraceMs = 5_000;
export const desktopBrowserErrorCodeSchema = z.enum([
  'DESKTOP_BROWSER_TIMEOUT',
  'DESKTOP_BROWSER_RENDERER_GONE',
  'PLUGIN_DISABLED',
]);

export const desktopBrowserCallSchema = z.discriminatedUnion('name', [
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_open_tab'),
    args: desktopBrowserArgs.browser_open_tab,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_navigate'),
    args: desktopBrowserArgs.browser_navigate,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_navigate_history'),
    args: desktopBrowserArgs.browser_navigate_history,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_snapshot'),
    args: desktopBrowserArgs.browser_snapshot,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_take_screenshot'),
    args: desktopBrowserArgs.browser_take_screenshot,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_click'),
    args: desktopBrowserArgs.browser_click,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_type'),
    args: desktopBrowserArgs.browser_type.safeExtend({
      geminiReplaceDraft: z.string().min(1).max(32_000).optional(),
    }),
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_fill_form'),
    args: desktopBrowserArgs.browser_fill_form,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_hover'),
    args: desktopBrowserArgs.browser_hover,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_scroll'),
    args: desktopBrowserArgs.browser_scroll,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_press_key'),
    args: desktopBrowserArgs.browser_press_key.safeExtend({
      geminiMentionDraft: z.string().min(1).max(32_000).optional(),
    }),
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_select_option'),
    args: desktopBrowserArgs.browser_select_option,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_wait_for'),
    args: desktopBrowserArgs.browser_wait_for,
  }),
  z.strictObject({
    ...callHeader,
    name: z.literal('browser_handle_dialog'),
    args: desktopBrowserArgs.browser_handle_dialog,
  }),
]);

export const desktopBrowserCancelSchema = z.strictObject({
  type: z.literal('desktop-browser-cancel'),
  protocolVersion: z.literal(desktopBrowserProtocolVersion),
  id: desktopBrowserRequestIdSchema,
});

export const desktopBrowserDisposeSchema = z.strictObject({
  type: z.literal('desktop-browser-dispose'),
  protocolVersion: z.literal(desktopBrowserProtocolVersion),
  projectId: desktopBrowserProjectIdSchema.optional(),
  excludeProjectIds: z.array(desktopBrowserProjectIdSchema).max(512).optional(),
});

export const desktopBrowserPluginPolicySchema = z.strictObject({
  type: z.literal('desktop-browser-plugin-policy'),
  protocolVersion: z.literal(desktopBrowserProtocolVersion),
  globalEnabled: z.boolean(),
  byProject: z
    .record(desktopBrowserProjectIdSchema, z.boolean())
    .refine((entries) => Object.keys(entries).length <= 512, {
      message: 'byProject policy entries exceed maximum of 512',
    }),
});

const resultHeader = {
  type: z.literal('desktop-browser-result'),
  protocolVersion: z.literal(desktopBrowserProtocolVersion),
  id: desktopBrowserRequestIdSchema,
};
// Only identifies a pending call when the rest of its response is malformed.
export const desktopBrowserResultIdentitySchema = z.object(resultHeader);
export const desktopBrowserResultSchema = z.union([
  z.strictObject({
    ...resultHeader,
    text: z.string(),
    png: z.never().optional(),
    error: z.never().optional(),
  }),
  z.strictObject({
    ...resultHeader,
    png: z
      .base64()
      .min(1)
      .max(32 * 1024 * 1024),
    text: z.never().optional(),
    error: z.never().optional(),
  }),
  z.strictObject({
    ...resultHeader,
    error: z.string().min(1),
    errorCode: desktopBrowserErrorCodeSchema.optional(),
    text: z.never().optional(),
    png: z.never().optional(),
  }),
]);

export type DesktopBrowserCall = z.infer<typeof desktopBrowserCallSchema>;
export type DesktopBrowserDispose = z.infer<typeof desktopBrowserDisposeSchema>;
export type DesktopBrowserPluginPolicy = z.infer<typeof desktopBrowserPluginPolicySchema>;
export type DesktopBrowserResult = z.infer<typeof desktopBrowserResultSchema>;
