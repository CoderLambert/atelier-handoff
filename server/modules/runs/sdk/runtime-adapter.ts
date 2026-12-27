/**
 * @file 定义可替换的 AgentRuntimeAdapter 接口与默认 ClaudeAgentSdkAdapter 封装。
 * @implementation 将 AgentRunner 与底层 Claude Agent SDK 的启动和流消费解耦，提供适配器注册表以支持后续接入其他 SDK 或自研 Agent Loop。
 * @updated 2026-12-01T00:32:00-06:00
 */
import { query, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ReasoningEffort } from '#shared/types.js';
import { consumeSdkStream, type SdkStreamConsumerDeps } from './stream-consumer.js';

export type AgentRuntimeConnection = ReturnType<typeof query>;

export interface AgentRuntimeStartParams {
  prompt: AsyncIterable<SDKUserMessage>;
  cwd: string;
  model: string;
  effort?: ReasoningEffort;
  maxTurns?: number;
  resumeSessionId?: string;
  sessionId?: string;
  env: NodeJS.ProcessEnv;
  abortController: AbortController;
  systemPrompt?: Options['systemPrompt'];
  toolOptions: Options;
  nativeOptions?: Partial<Options>;
  hooks: Options['hooks'];
  spawnClaudeCodeProcess: Options['spawnClaudeCodeProcess'];
}

export interface AgentRuntimeAdapter {
  readonly id: string;
  start(params: AgentRuntimeStartParams): AgentRuntimeConnection;
  consume(deps: SdkStreamConsumerDeps): Promise<{ failure: string | null }>;
}

export class ClaudeAgentSdkAdapter implements AgentRuntimeAdapter {
  readonly id = 'claude-agent-sdk';

  start(params: AgentRuntimeStartParams): AgentRuntimeConnection {
    return query({
      prompt: params.prompt,
      options: {
        cwd: params.cwd,
        model: params.model,
        ...(params.effort === 'off'
          ? { thinking: { type: 'disabled' as const } }
          : params.effort
            ? { effort: params.effort }
            : {}),
        ...params.toolOptions,
        includePartialMessages: true,
        extraArgs: { 'replay-user-messages': null },
        ...(params.maxTurns !== undefined ? { maxTurns: params.maxTurns } : {}),
        ...(params.resumeSessionId
          ? { resume: params.resumeSessionId }
          : params.sessionId
            ? { sessionId: params.sessionId }
            : {}),
        env: params.env,
        abortController: params.abortController,
        ...(params.systemPrompt !== undefined ? { systemPrompt: params.systemPrompt } : {}),
        ...(params.nativeOptions ?? {}),
        hooks: params.hooks,
        settingsDelivery: 'initialize',
        spawnClaudeCodeProcess: params.spawnClaudeCodeProcess,
      },
    });
  }

  consume(deps: SdkStreamConsumerDeps): Promise<{ failure: string | null }> {
    return consumeSdkStream(deps);
  }
}

export const defaultAgentRuntimeAdapter: AgentRuntimeAdapter = new ClaudeAgentSdkAdapter();

export class AgentRuntimeRegistry {
  private readonly adapters = new Map<string, AgentRuntimeAdapter>();

  constructor(
    initial: readonly AgentRuntimeAdapter[] = [defaultAgentRuntimeAdapter],
    private readonly fallbackId = defaultAgentRuntimeAdapter.id,
  ) {
    for (const adapter of initial) {
      this.adapters.set(adapter.id, adapter);
    }
  }

  register(adapter: AgentRuntimeAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  get(id?: string): AgentRuntimeAdapter {
    const resolved = (id ? this.adapters.get(id) : undefined) ?? this.adapters.get(this.fallbackId);
    if (!resolved) {
      throw new Error(`Unknown agent runtime adapter: ${id ?? this.fallbackId}`);
    }
    return resolved;
  }

  list(): string[] {
    return [...this.adapters.keys()];
  }
}
