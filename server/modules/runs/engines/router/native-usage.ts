/**
 * @file 归一 OpenCode 和 Pi 明确返回的本轮用量。
 * @implementation ACP 输入包含缓存，Pi 单项输入不含缓存，多次回答只在结算后汇总，缺报不推算。
 * @updated 2027-01-01T20:45:00+08:00
 */
import { z } from 'zod';
import type { EngineEvent } from '#shared/sessions/interop/index.js';

type Usage = Extract<EngineEvent['payload'], { type: 'usage' }>;
const count = z.int().nonnegative();
const acp = z.object({
  usage: z.object({
    inputTokens: count,
    outputTokens: count,
    totalTokens: count,
    cachedReadTokens: count.nullish(),
    cachedWriteTokens: count.nullish(),
  }),
});
export function promptUsage(response: unknown): Usage | undefined {
  const result = acp.safeParse(response);
  if (!result.success) return;
  const { inputTokens, outputTokens, totalTokens, cachedReadTokens, cachedWriteTokens } =
    result.data.usage;
  if (!totalTokens || inputTokens + outputTokens !== totalTokens) return;
  const net = inputTokens - (cachedReadTokens ?? 0) - (cachedWriteTokens ?? 0);
  if (net < 0) return;
  return {
    type: 'usage',
    inputTokens: net,
    outputTokens,
    cacheReadTokens: cachedReadTokens ?? null,
    cacheCreationTokens: cachedWriteTokens ?? null,
    costUsd: null,
  };
}
const pi = z.object({ input: count, output: count, cacheRead: count, cacheWrite: count });
export function piMeter() {
  let input = 0,
    output = 0,
    read = 0,
    write = 0;
  let complete = true;
  return {
    add(raw: unknown) {
      const result = pi.safeParse(raw);
      if (!result.success) {
        complete = false;
        return;
      }
      const u = result.data;
      if (!u.input && !u.output && !u.cacheRead && !u.cacheWrite) complete = false;
      input += u.input;
      output += u.output;
      read += u.cacheRead;
      write += u.cacheWrite;
    },
    result(): Usage | undefined {
      const total = input + output + read + write;
      if (!total || !complete || !Number.isSafeInteger(total)) return;
      return {
        type: 'usage',
        inputTokens: input,
        outputTokens: output,
        cacheReadTokens: read,
        cacheCreationTokens: write,
        costUsd: null,
      };
    },
  };
}
