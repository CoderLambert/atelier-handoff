/**
 * @file 对 SP12 单视口流式预验收原始记录逐方向重算延迟预算。
 * @implementation 拒绝旧口径、缺样与无进展数据，按原始帧和交替切换位置计算，超标返回非零。
 * @updated 2027-01-01T16:36:00+08:00
 */
import { readFile } from 'node:fs/promises';
import { ok } from 'node:assert/strict';
import { z } from 'zod';
import { percentiles } from '#e2e/session-performance/browser-probe.js';

const duration = z.number().finite().nonnegative();
const frames = z.array(z.object({ ms: duration }));
const report = z.object({
  profile: z.literal('large'),
  syntheticRecordCounts: z.object({ messages: z.literal(10000), tools: z.literal(50000) }),
  mockGatewayWrites: z.literal(0),
  traffic: z.array(z.string()),
  switchReadyCondition: z.literal('viewport-editor-two-frames'),
  switchTimes: z.array(duration).length(100),
  streamResult: z.object({
    stress: z.literal(true),
    subscribers: z.literal(1),
    events: z.number().int().positive(),
    finalTick: z.number().int().positive(),
    inputFrames: frames.length(100),
    scroll: z.object({ frames: frames.min(1) }),
    scrollRequests: z.number().int().positive(),
    refreshes: z.array(z.object({ elapsedMs: duration })).min(1),
    compilerMs: duration.positive(),
    updates: z.array(z.object({ tick: z.number() })).min(2),
    processUsage: z.object({
      samples: z.array(
        z.object({
          host: z.object({ cpuBusyPercent: duration.nullable() }),
        }),
      ),
    }),
  }),
});
const file = process.argv[2];
ok(file, 'Expected --profile large --stream --stress --switches 100 JSON file');
const {
  traffic,
  switchTimes,
  streamResult: s,
} = report.parse(JSON.parse(await readFile(file, 'utf8')));
ok(
  !traffic.includes('') && traffic.filter((path) => path === '/transcript').length === 1,
  'Expected one initial history read and no full snapshot',
);
ok(s.events === 10 * s.finalTick, 'Incomplete ten-stream replay');
ok(new Set(s.updates.map((row) => row.tick)).size >= 2, 'Stream did not advance during input');
function metric(samples: number[], limitMs: number) {
  const stats = percentiles(samples);
  ok(stats.p95 !== undefined);
  return { ...stats, limitMs, exceeded: stats.p95 > limitMs };
}
const latency = {
  input: metric(
    s.inputFrames.map((row) => row.ms),
    50,
  ),
  scroll: metric(
    s.scroll.frames.map((row) => row.ms),
    33,
  ),
  toHistory: metric(
    switchTimes.filter((_, i) => i % 2 === 1),
    100,
  ),
  toEmpty: metric(
    switchTimes.filter((_, i) => i % 2 === 0),
    100,
  ),
};
const hostCpuPercent = percentiles(
  s.processUsage.samples.flatMap((row) => row.host.cpuBusyPercent ?? []),
);
console.log(JSON.stringify({ latency, hostCpuPercent }, null, 2));
if (Object.values(latency).some((row) => row.exceeded)) process.exitCode = 1;
