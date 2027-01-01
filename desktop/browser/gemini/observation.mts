/**
 * @file 执行限定 Gemini 来源的桌面只读快照并登记原生控件引用。
 * @implementation 通过 CDP 顶层隔离世界执行固定观测，校验固定字段与文档身份，再把真实控件登记为既有 backend node 引用，覆盖 Neon 模型选择。
 * @updated 2027-01-02T03:03:54+08:00
 */
import { z } from 'zod';
import {
  geminiObservationSchema,
  geminiWebOrigin,
  type GeminiObservation,
} from '#shared/desktop/gemini-observation.js';
import { tryParseUrl } from '#shared/security/url-guard.js';
import type {
  BrowserRefTarget,
  CdpCommandSender,
  GeminiControlRef,
} from '#desktop/browser/cdp-driver/ax-find.mjs';
import { observeGeminiPage } from './page-observation.mjs';

const frameSchema = z.object({
  frameTree: z.object({ frame: z.object({ id: z.string(), url: z.string() }) }),
});
const contextSchema = z.object({ executionContextId: z.int() });
const evaluateSchema = z.object({
  result: z.object({ objectId: z.string().optional() }),
  exceptionDetails: z.unknown().optional(),
});
const propertiesSchema = z.object({
  result: z.array(
    z.object({
      name: z.string(),
      value: z
        .object({
          value: z.unknown().optional(),
          objectId: z.string().optional(),
          subtype: z.string().optional(),
        })
        .optional(),
    }),
  ),
});
const nodeSchema = z.object({ node: z.object({ backendNodeId: z.int().positive() }) });
const controlKeys = ['taskRef', 'inputRef', 'sendRef', 'modelRef', 'neonRef'] as const;
const observationPayloadSchema = geminiObservationSchema.omit({
  taskRef: true,
  inputRef: true,
  sendRef: true,
  modelRef: true,
  neonRef: true,
});
export const geminiObjectGroup = 'atelier-gemini-observation';

interface ReadGeminiPageOptions {
  readonly send: CdpCommandSender;
  readonly getUrl: () => string;
  readonly interaction?: Parameters<typeof observeGeminiPage>[1];
  readonly objectGroup?: string;
}

export function assertGeminiOrigin(url: string): void {
  const parsed = tryParseUrl(url);
  if (
    parsed?.protocol !== 'https:' ||
    parsed.origin !== geminiWebOrigin ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('Gemini 观测仅支持 https://gemini.google.com。');
  }
}

export function geminiDialogObservation(url: string): { text: string } {
  assertGeminiOrigin(url);
  const observation: GeminiObservation = {
    url,
    mode: 'unknown',
    inputReady: false,
    inputText: '',
    generating: false,
    userCount: 0,
    lastUserText: '',
    replyCount: 0,
    lastReplyText: '',
    blocked: 'approval',
  };
  return { text: JSON.stringify(observation) };
}

export async function resolveGeminiWorld({ send, getUrl }: ReadGeminiPageOptions): Promise<number> {
  assertGeminiOrigin(getUrl());
  const {
    frameTree: { frame },
  } = frameSchema.parse(await send('Page.getFrameTree'));
  assertGeminiOrigin(frame.url);
  const { executionContextId } = contextSchema.parse(
    await send('Page.createIsolatedWorld', { frameId: frame.id, worldName: geminiObjectGroup }),
  );
  return executionContextId;
}

export async function releaseGeminiObjects(
  send: CdpCommandSender,
  objectGroup = geminiObjectGroup,
): Promise<void> {
  await send('Runtime.releaseObjectGroup', { objectGroup }).catch(() => {
    // Navigation or debugger detach has already released renderer objects.
  });
}

export async function readGeminiPage(
  { send, getUrl, interaction, objectGroup = geminiObjectGroup }: ReadGeminiPageOptions,
  keys: readonly GeminiControlRef[] = controlKeys,
): Promise<{
  observation: z.infer<typeof observationPayloadSchema>;
  controls: ReadonlyMap<GeminiControlRef, number>;
}> {
  const url = getUrl();
  const executionContextId = await resolveGeminiWorld({ send, getUrl });
  try {
    const { result, exceptionDetails } = evaluateSchema.parse(
      await send('Runtime.evaluate', {
        expression: `(${observeGeminiPage.toString()})(${JSON.stringify(geminiWebOrigin)}, ${JSON.stringify(interaction ?? null)})`,
        contextId: executionContextId,
        objectGroup,
      }),
    );
    if (!result.objectId || exceptionDetails) throw new Error('无法读取 Gemini 页面状态。');
    const { result: properties } = propertiesSchema.parse(
      await send('Runtime.getProperties', { objectId: result.objectId, ownProperties: true }),
    );
    const payload = z
      .string()
      .parse(properties.find(({ name }) => name === 'observation')?.value?.value);
    const observation = observationPayloadSchema.parse(JSON.parse(payload));
    const controlIds = await Promise.all(
      keys.map(async (key) => {
        const value = properties.find(({ name }) => name === key)?.value;
        if (!value?.objectId || value.subtype !== 'node') return undefined;
        const { node } = nodeSchema.parse(
          await send('DOM.describeNode', { objectId: value.objectId }),
        );
        return [key, node.backendNodeId] as const;
      }),
    );
    if (observation.url !== url || getUrl() !== url)
      throw new Error('Gemini 页面已切换，请重新读取页面。');
    const controls = new Map(controlIds.filter((entry) => entry !== undefined));
    return { observation, controls };
  } finally {
    await releaseGeminiObjects(send, objectGroup);
  }
}

export async function snapshotGeminiPage(
  options: ReadGeminiPageOptions & {
    readonly refs: Map<string, BrowserRefTarget>;
    readonly revision: number;
    readonly assertTabOwned: () => void;
    readonly signal: AbortSignal;
  },
): Promise<{ text: string }> {
  const { refs, revision, assertTabOwned, signal } = options;
  signal.throwIfAborted();
  assertTabOwned();
  refs.clear();
  const { observation, controls } = await readGeminiPage(options);
  signal.throwIfAborted();
  assertTabOwned();
  if (options.getUrl() !== observation.url) throw new Error('Gemini 页面已切换，请重新读取页面。');
  const result: GeminiObservation = { ...observation };
  const { url, mode, inputText, userCount, replyCount } = observation;
  for (const [control, id] of controls) {
    const ref = `r${revision}-${refs.size + 1}`;
    const editable = control === 'inputRef';
    refs.set(ref, {
      id,
      editable,
      role: editable ? 'textbox' : 'button',
      gemini: { control, observation: { url, mode, inputText, userCount, replyCount } },
    });
    result[control] = ref;
  }
  return { text: JSON.stringify(result) };
}
