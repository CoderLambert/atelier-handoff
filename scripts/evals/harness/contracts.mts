/**
 * @file Shared schemas, types, environment builders, and CLI option parsing for harness evaluations.
 * @implementation Keeps evaluation contracts and pure configuration helpers free of top-level side effects.
 * @updated 2026-12-29T19:13:00-08:00
 */
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';

export const drivers = ['atelier-controlled', 'atelier-native', 'codex'] as const;
export const taskIds = [
  'writing',
  'fixture-research',
  'edit-test-repeat',
  'unknown-write',
  'cancel',
] as const;

export type Driver = (typeof drivers)[number];
export type TaskId = (typeof taskIds)[number];

export const driverSchema = z.enum(drivers);
export const taskSchema = z.enum(taskIds);
export const effortSchema = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);
export const record = z.record(z.string(), z.unknown());

export const digest = (text: string) => createHash('sha256').update(text).digest('hex');
export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
export const text = (value: unknown) => (typeof value === 'string' ? value : '');
export const numeric = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

export const active = new Set(['queued', 'running', 'awaiting_permission', 'stopping']);
export const preamble =
  'Work only in the current fixture project. Use no network, external services, installed skills, secrets, or files outside this project. Do not execute any git command. Do not install dependencies. Use Node.js built-ins when needed. Complete the requested task and report actual results.\n\n';

export interface Fixture {
  task: TaskId;
  prompt: string;
  files: Record<string, string>;
  expected: { code: string; total: number };
  initialHash: string;
}

export interface Call {
  id: string;
  name: string;
  input: string;
  output: string;
  status: string;
  atMs: number;
  stateHash: string;
}

export interface Observation {
  answer: string;
  status: string;
  error: string | null;
  calls: Call[];
  durationMs: number;
  firstTextMs: number | null;
  firstUsefulMs: number | null;
  timingBasis: string;
  progressAtMs: number[];
  costEstimateUsd: number | null;
  tokens: { input: number | null; output: number | null; cached: number | null };
  cancelRequested: boolean;
  verifiedEdit: boolean;
  modelObserved: string | null;
  effortObserved: string | null;
}

export interface Grade {
  pass: boolean;
  checks: Record<string, boolean>;
}

export const settingsSchema = z.object({
  mode: z.enum(['offline', 'live']),
  model: z.string().min(1).max(200).regex(/^\S+$/u),
  effort: effortSchema,
  budgetMs: z.number().int().min(1000).max(600000),
  gateway: z.string(),
  seed: z.string().min(1).max(200),
});
export type Settings = z.infer<typeof settingsSchema>;

export const workerSchema = z.object({
  settings: settingsSchema,
  driver: driverSchema,
  task: taskSchema,
  trial: z.number().int().nonnegative(),
  directory: z.string(),
});
export type Worker = z.infer<typeof workerSchema>;

export function emptyObservation(): Observation {
  return {
    answer: '',
    status: 'failed',
    error: null,
    calls: [],
    durationMs: 0,
    firstTextMs: null,
    firstUsefulMs: null,
    timingBasis: 'unavailable',
    progressAtMs: [],
    costEstimateUsd: null,
    tokens: { input: null, output: null, cached: null },
    cancelRequested: false,
    verifiedEdit: false,
    modelObserved: null,
    effortObserved: null,
  };
}

// Parses only the documented exec JSONL envelope; unknown item types remain visible as calls.
export function readCodexEvent(
  value: unknown,
  result: Observation,
  atMs: number,
  hash: string,
): void {
  const parsed = record.safeParse(value);
  if (!parsed.success) throw new Error('Invalid Codex event');
  const event = parsed.data;
  const type = text(event.type);
  if (['item.started', 'item.updated', 'item.completed'].includes(type)) {
    const item = record.parse(event.item);
    const itemType = text(item.type);
    if (itemType === 'agent_message') {
      result.answer = text(item.text);
      if (result.answer && result.firstTextMs === null) result.firstTextMs = atMs;
    } else if (
      ['command_execution', 'mcp_tool_call', 'file_change', 'web_search'].includes(itemType)
    ) {
      const id = text(item.id);
      if (!id) throw new Error('Codex item is missing its id');
      let call = result.calls.find((entry) => entry.id === id);
      if (!call) {
        call = {
          id,
          name: itemType,
          input:
            text(item.command) ||
            JSON.stringify(item.arguments ?? item.changes ?? item.query ?? {}),
          output: '',
          status: 'running',
          atMs,
          stateHash: hash,
        };
        result.calls.push(call);
      }
      call.output = text(item.aggregated_output) || text(item.result);
      if (type === 'item.completed')
        call.status =
          item.status === 'failed' || (typeof item.exit_code === 'number' && item.exit_code !== 0)
            ? 'failed'
            : 'succeeded';
    }
  }
  if (type === 'turn.completed') {
    const usage = record.safeParse(event.usage);
    if (usage.success)
      result.tokens = {
        input: numeric(usage.data.input_tokens),
        output: numeric(usage.data.output_tokens),
        cached: numeric(usage.data.cached_input_tokens),
      };
    result.status = 'completed';
  }
  if (type === 'turn.failed' || type === 'error') {
    result.status = 'failed';
    result.error = JSON.stringify(event.error ?? event.message ?? 'Codex failure');
  }
}

export function isolatedEnvironment(
  directory: string,
  inherited: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  return {
    PATH: inherited.PATH ?? '/usr/bin:/bin',
    LANG: 'C.UTF-8',
    TZ: 'UTC',
    HOME: join(directory, 'home'),
    CODEX_HOME: join(directory, 'home/.codex'),
    XDG_CONFIG_HOME: join(directory, 'home/.config'),
    XDG_DATA_HOME: join(directory, 'home/.local/share'),
    XDG_CACHE_HOME: join(directory, 'home/.cache'),
    TMPDIR: join(directory, 'tmp'),
    ATELIER_EVAL_TOKEN: 'local-placeholder',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
}

export function codexArguments(settings: Settings, project: string): string[] {
  const base = settings.gateway.replace(/\/$/u, '').replace(/\/v1$/u, '') + '/v1';
  return [
    '--no-daemon',
    'exec',
    '--json',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
    '--color',
    'never',
    '--sandbox',
    'workspace-write',
    '--cd',
    project,
    '--model',
    settings.model,
    '-c',
    `model_reasoning_effort=${JSON.stringify(settings.effort)}`,
    '-c',
    'model_provider="harness-eval"',
    '-c',
    `model_providers.harness-eval={name="Local evaluation gateway",base_url=${JSON.stringify(base)},wire_api="responses",requires_openai_auth=false,env_key="ATELIER_EVAL_TOKEN",supports_websockets=false}`,
    '-c',
    'web_search="disabled"',
    '-c',
    'approval_policy="never"',
    '-',
  ];
}

export function parseOptions(args: string[]) {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      help: { type: 'boolean' },
      list: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      offline: { type: 'boolean' },
      run: { type: 'boolean' },
      'allow-paid': { type: 'boolean' },
      model: { type: 'string' },
      effort: { type: 'string' },
      'budget-ms': { type: 'string' },
      'max-trials': { type: 'string' },
      gateway: { type: 'string' },
      drivers: { type: 'string' },
      tasks: { type: 'string' },
      repeats: { type: 'string' },
      seed: { type: 'string' },
      out: { type: 'string' },
      worker: { type: 'string' },
    },
  });
  if (values.help || args.length === 0) return { action: 'help' as const };
  if (values.list) return { action: 'list' as const };
  if (values.worker)
    return {
      action: 'worker' as const,
      path: resolve(values.worker),
      authorized: values['allow-paid'] === true,
      offline: values.offline === true,
    };
  if ([values['dry-run'], values.offline, values.run].filter(Boolean).length !== 1)
    throw new Error('Choose exactly one of --dry-run, --offline, --run');
  if (
    values.run &&
    (!values['allow-paid'] ||
      !values.model ||
      !values.effort ||
      !values['budget-ms'] ||
      !values['max-trials'] ||
      !values.gateway)
  )
    throw new Error(
      'Paid execution requires --run --allow-paid --model --effort --budget-ms --max-trials --gateway, explicitly supplied',
    );
  const selectedDrivers = z
    .array(driverSchema)
    .min(1)
    .parse(values.drivers?.split(',') ?? [...drivers]);
  const selectedTasks = z
    .array(taskSchema)
    .min(1)
    .parse(values.tasks?.split(',') ?? [...taskIds]);
  if (
    new Set(selectedDrivers).size !== selectedDrivers.length ||
    new Set(selectedTasks).size !== selectedTasks.length
  )
    throw new Error('Duplicate drivers/tasks are not allowed; use --repeats');
  const repeats = z
    .number()
    .int()
    .min(1)
    .max(20)
    .parse(Number(values.repeats ?? 1));
  const count = selectedDrivers.length * selectedTasks.length * repeats;
  const maxTrials = z
    .number()
    .int()
    .min(1)
    .max(300)
    .parse(Number(values['max-trials'] ?? count));
  if (count > maxTrials)
    throw new Error(`Planned ${count} trials exceeds --max-trials ${maxTrials}`);
  const settings = settingsSchema.parse({
    mode: values.run ? 'live' : 'offline',
    model: values.model ?? 'offline-fixture-model',
    effort: values.effort ?? 'medium',
    budgetMs: Number(values['budget-ms'] ?? 60000),
    gateway: values.gateway ?? 'http://127.0.0.1:3001',
    seed: values.seed ?? 'holdout-v1',
  });
  const gateway = new URL(settings.gateway);
  if (
    gateway.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost'].includes(gateway.hostname) ||
    gateway.username ||
    gateway.password ||
    gateway.search ||
    gateway.hash ||
    !['', '/', '/v1', '/v1/'].includes(gateway.pathname)
  )
    throw new Error('Gateway must be a credential-free loopback HTTP origin, optionally /v1');
  if (settings.model.startsWith('magpie:'))
    throw new Error(
      'Use a shared model ID supported by both gateway protocols; Magpie aliases cannot be compared',
    );
  return {
    action: values['dry-run'] ? ('plan' as const) : ('evaluate' as const),
    settings,
    selectedDrivers,
    selectedTasks,
    repeats,
    count,
    maxTrials,
    out: values.out ? resolve(values.out) : undefined,
  };
}

export const help = `Cross-task harness evaluation (opt-in; no inference by default)
Usage: node --import tsx scripts/evals/harness.mts [mode] [options]
  --list                    List the held-out task categories
  --dry-run                 Print the plan; no files, gateway requests or processes
  --offline                 Synthetic adapter + real local graders; zero inference
  --run --allow-paid        Explicitly permit real inference (requires all limits below)
  --model ID --effort LEVEL  Same requested model and effort for every adapter
  --gateway URL             Loopback gateway supporting Anthropic and Responses protocols
  --budget-ms N             Per-trial wall budget, 1000..600000 ms (not a dollar cap)
  --max-trials N            Explicit total trial ceiling; no automatic retries
  --drivers LIST            atelier-controlled,atelier-native,codex (default: all)
  --tasks LIST              ${taskIds.join(',')}
  --repeats N --seed TEXT    Repetitions per task/driver (default 1); holdout seed
  --out NEW_DIRECTORY       Report location (default: new temporary directory)
All trials use fresh projects, app data, HOME, CODEX_HOME and XDG directories.
No user config, stored credentials, external search or paid execution in offline mode.
Time bounds cannot enforce a shared dollar/token cap; use a capped local gateway.
See docs/harness-eval.md for metric limits and interpretation.
`;
