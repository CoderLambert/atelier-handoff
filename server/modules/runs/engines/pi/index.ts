/**
 * @file 探测 Pi 原生模型并为工作台绑定独立的只读 RPC 会话。
 * @implementation 由 CLI 使用本机登录，按项目、配置与会话派生独立文件，恢复时复核会话和模型。只接受文本并在原生稳定终态汇总用量。
 * @updated 2027-01-01T20:45:00+08:00
 */
import { piMeter } from '../router/native-usage.js';
import { acceptsText } from '#shared/sessions/interop/text-policy.js';
import { createHash, randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  engineBindingSchema,
  engineInputSchema,
  type EngineEvent,
} from '#shared/sessions/interop/index.js';
import { identifier } from '#shared/sessions/interop/binding.js';
import { hasErrorCode } from '#shared/utils/async.js';
import type { EngineContext, EngineFactory, EngineSession } from '../router/types.js';
import { openRpc, type Options } from './rpc.js';

const model = z.object({ provider: identifier.regex(/^[a-zA-Z0-9._-]+$/u), id: identifier });
const catalog = z.object({ models: z.array(model).max(16384) });
const state = z.object({ sessionId: identifier, sessionFile: z.string() });
type Rpc = Awaited<ReturnType<typeof openRpc>>;
function name(m: z.infer<typeof model>) {
  return identifier.parse(m.provider + '/' + m.id);
}
async function available(rpc: Rpc) {
  const data = await rpc.request('get_available_models');
  return new Map(catalog.parse(data).models.map((m) => [name(m), m]));
}
export async function inspectPi(options: Options, signal = new AbortController().signal) {
  try {
    const rpc = await openRpc(options, signal);
    try {
      const models = [...(await available(rpc)).keys()];
      signal.throwIfAborted();
      return {
        available: models.length > 0,
        reason: models.length ? undefined : 'login_required',
        models,
      };
    } finally {
      await rpc.close();
    }
  } catch {
    return {
      available: false,
      reason: signal.aborted ? 'aborted' : 'unsupported_profile',
      models: [],
    };
  }
}

const delta = z.object({ type: z.literal('text_delta'), delta: z.string() });
const assistant = z.object({ role: z.literal('assistant') });
const end = z.object({
  role: z.literal('assistant'),
  stopReason: z.string().min(1),
  usage: z.unknown().optional(),
});
const accepted = z.object({
  command: z.literal('prompt'),
  id: z.literal('prompt'),
  success: z.literal(true),
  data: z.object({ disposition: z.literal('started') }),
});
function createTurn(context: EngineContext, rpc: Rpc): EngineSession['run'] {
  let started = false;
  return async function* (runId, raw, signal) {
    const { binding, run } = context;
    const input = engineInputSchema.parse(raw);
    if (
      started ||
      runId !== run.id ||
      input.type !== 'start' ||
      input.model !== run.config.model ||
      !acceptsText('pi', input.text)
    )
      throw new Error('invalid_input');
    started = true;
    const stopped = AbortSignal.any([context.signal, signal]);
    const turnId = randomUUID();
    let seq = 0;
    const event = (payload: EngineEvent['payload']): EngineEvent => ({
      sessionId: run.sessionId,
      generation: binding.generation,
      runId,
      turnId,
      seq: ++seq,
      payload,
    });
    await context.verifyDispatch();
    stopped.throwIfAborted();
    stopped.addEventListener('abort', rpc.cancel, { once: true });
    try {
      rpc.send('prompt', { message: input.text });
      yield event({ type: 'started' });
      const meter = piMeter();
      let confirmed = false;
      let reason: string | undefined;
      for await (const frame of rpc.frames) {
        if (frame.type === 'response') {
          if (frame.command === 'abort' && stopped.aborted) continue;
          if (confirmed || !accepted.safeParse(frame).success) throw new Error('pi_prompt_failed');
          confirmed = true;
        } else if (frame.type === 'message_update' && !stopped.aborted) {
          const chunk = delta.safeParse(frame.assistantMessageEvent);
          if (chunk.success)
            yield event({ type: 'message.delta', itemId: turnId, text: chunk.data.delta });
        } else if (frame.type === 'message_end') {
          const result = end.safeParse(frame.message);
          if (result.success) {
            reason = result.data.stopReason;
            meter.add(result.data.usage);
          } else if (assistant.safeParse(frame.message).success) throw new Error('pi_unconfirmed');
        } else if (frame.type === 'agent_settled') {
          if (
            frame.aborted !== true &&
            (!confirmed || stopped.aborted || frame.aborted !== false || !reason)
          )
            throw new Error('pi_unconfirmed');
          const usage = meter.result();
          if (usage && confirmed) yield event(usage);
          if (frame.aborted === true) yield event({ type: 'finished', status: 'stopped' });
          else if (reason === 'stop') yield event({ type: 'finished', status: 'completed' });
          else yield event({ type: 'finished', status: 'failed', reason: 'pi_model_failed' });
          return;
        } else if (frame.type === 'tool_execution_start' || frame.type === 'extension_ui_request')
          throw new Error('unsafe_policy');
      }
    } finally {
      stopped.removeEventListener('abort', rpc.cancel);
    }
  };
}

export function createPiFactory(options: Options): EngineFactory {
  return async (context) => {
    const { run, signal } = context;
    const binding = engineBindingSchema.parse(context.binding);
    if (
      binding.engine !== 'pi' ||
      !binding.profileId ||
      binding.sessionId !== run.sessionId ||
      binding.scope.kind !== 'workspace' ||
      binding.scope.projectId !== run.projectId ||
      binding.scope.worktreeId ||
      run.mode !== 'readonly' ||
      run.executor === 'native-v1' ||
      run.approvalMode
    )
      throw new Error('unsafe_policy');
    await context.verifyDispatch();
    const key = createHash('sha256')
      .update(JSON.stringify([binding.profileId, run.projectId, run.sessionId]))
      .digest('hex');
    const file = join(options.home, key + '.jsonl');
    const stat = await lstat(file).catch((error) => {
      if (!hasErrorCode(error, 'ENOENT')) throw error;
      return undefined;
    });
    if (
      binding.nativeSessionId
        ? !stat?.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.()
        : !!stat
    )
      throw new Error('resume_unavailable');
    const rpc = await openRpc(options, signal, file);
    try {
      const info = state.parse(await rpc.request('get_state'));
      if (
        info.sessionFile !== file ||
        (binding.nativeSessionId && binding.nativeSessionId !== info.sessionId)
      )
        throw new Error('resume_unavailable');
      const selected = (await available(rpc)).get(run.config.model);
      if (!selected) throw new Error('model_unavailable');
      const selectedModel = await rpc.request('set_model', {
        provider: selected.provider,
        modelId: selected.id,
      });
      if (name(model.parse(selectedModel)) !== run.config.model)
        throw new Error('model_unavailable');
      await context.verifyDispatch();
      signal.throwIfAborted();
      rpc.ready();
      return {
        binding: { ...binding, nativeSessionId: info.sessionId },
        capabilities: { resume: true, approvals: false, steer: false, mcp: [] },
        run: createTurn(context, rpc),
        reply: () => false,
        close: rpc.close,
      };
    } catch (error) {
      await rpc.close();
      throw error;
    }
  };
}
