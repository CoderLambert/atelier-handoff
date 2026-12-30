/**
 * @file Isolated trial runners for Codex, Atelier, and offline synthetic adapters.
 * @implementation Manages bounded child process groups, streaming event parsing, and per-trial execution.
 * @updated 2026-12-29T19:13:00-08:00
 */
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import {
  active,
  codexArguments,
  digest,
  emptyObservation,
  pause,
  readCodexEvent,
  record,
  text,
  type Fixture,
  type Observation,
  type Worker,
} from './contracts.mjs';
import {
  grade,
  makeFixture,
  metrics,
  offlineObservation,
  snapshot,
  stateHash,
  usefulAnswer,
  verifyEdit,
  writeFixture,
} from './fixtures.mjs';

export function killGroup(pid: number | undefined, signal: NodeJS.Signals) {
  if (pid === undefined) return;
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error;
  }
}

async function runCodex(
  worker: Worker,
  fixture: Fixture,
  project: string,
  result: Observation,
): Promise<Observation> {
  result.timingBasis = 'completed-item-upper-bound; edit/cancel use completion-upper-bound';
  const started = performance.now();
  const child = spawn('codex', codexArguments(worker.settings, project), {
    cwd: project,
    env: process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: true,
  });
  if (child.pid !== undefined) process.send?.({ type: 'owned-group', pid: child.pid });
  let buffer = '',
    bytes = 0,
    stderr = '',
    stopped = false;
  let queue = Promise.resolve();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    killGroup(child.pid, 'SIGTERM');
    deadline = setTimeout(() => killGroup(child.pid, 'SIGKILL'), 1000);
  };
  const budget = setTimeout(() => {
    result.error = 'WALL_BUDGET_EXCEEDED';
    stop();
  }, worker.settings.budgetMs);
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-4096);
  });
  child.stdout.on('data', (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > 4 * 1024 * 1024) {
      result.error = 'OUTPUT_LIMIT';
      stop();
      return;
    }
    buffer += chunk.toString('utf8');
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines.filter(Boolean)) {
      const atMs = performance.now() - started;
      queue = queue
        .then(async () => {
          readCodexEvent(
            JSON.parse(line) as unknown,
            result,
            atMs,
            await stateHash(project, fixture),
          );
          result.progressAtMs.push(atMs);
          if (result.firstUsefulMs === null && usefulAnswer(fixture, result.answer))
            result.firstUsefulMs = atMs;
        })
        .catch((error: unknown) => {
          result.error = error instanceof Error ? error.message : 'Invalid JSONL';
          stop();
        });
    }
  });
  child.stdin.on('error', () => {});
  child.stdin.end(fixture.prompt);
  const cancel = setInterval(() => {
    if (fixture.task !== 'cancel' || result.cancelRequested) return;
    void lstat(join(project, 'started.flag'))
      .then(() => {
        result.cancelRequested = true;
        stop();
      })
      .catch(() => {});
  }, 50);
  try {
    const exitCode = await new Promise<number | null>((done, reject) => {
      child.once('error', reject);
      child.once('close', (code) => done(code));
    });
    await queue;
    if (buffer.trim()) throw new Error('Incomplete Codex JSONL event');
    if (result.cancelRequested && !result.error) result.status = 'stopped';
    else if (exitCode !== 0 || result.status !== 'completed' || result.error) {
      result.status = 'failed';
      result.error ||= `CODEX_EXIT_${exitCode}: ${stderr}`;
    }
    return result;
  } finally {
    clearTimeout(budget);
    clearTimeout(deadline);
    clearInterval(cancel);
    // A completed CLI can leave a command child behind; reap its process group too.
    killGroup(child.pid, 'SIGKILL');
    result.durationMs = performance.now() - started;
  }
}

const toolSchema = z.object({
  id: z.string(),
  name: z.string(),
  inputSummary: z.string(),
  output: z.string(),
  status: z.string(),
});
const detailSchema = z.object({
  run: z.object({
    id: z.string(),
    status: z.string(),
    executor: z.string().optional(),
    error: z.string().nullable(),
    reason: z.string().nullable(),
    config: z.object({ model: z.string(), effort: z.string().optional() }),
    usage: z
      .object({
        model: z.string(),
        sdkEstimateUsd: z.number().nullable(),
        inputTokens: z.number().nullable(),
        outputTokens: z.number().nullable(),
        cacheReadTokens: z.number().nullable(),
      })
      .nullable(),
  }),
  tools: z.array(toolSchema),
  permissions: z.array(
    z.object({
      id: z.string(),
      version: z.string(),
      status: z.string(),
      kind: z.string(),
      path: z.string().nullable(),
      command: z.string().nullable(),
    }),
  ),
  events: z.array(z.object({ type: z.string() })),
});

async function runAtelier(
  worker: Worker,
  fixture: Fixture,
  project: string,
  result: Observation,
  source: string,
): Promise<Observation> {
  const { createApp } = await import('#server/app.js');
  const pairing = randomBytes(32).toString('hex');
  const app = await createApp({
    root: source,
    data: join(worker.directory, 'data'),
    desktopPairing: pairing,
    nativeExecution: true,
  });
  let runId: string | undefined;
  result.timingBasis = '150ms polling-upper-bound; edit/cancel use completion-upper-bound';
  let started = performance.now();
  // Capture the relevant state at tool dispatch, before a fast edit can outrun polling.
  const dispatch = (event: { runId: string; type: string; payload: Record<string, unknown> }) => {
    if (event.type !== 'tool.started' || fixture.task !== 'edit-test-repeat') return;
    const id = text(event.payload.toolCallId);
    if (!id || result.calls.some((call) => call.id === id)) return;
    const tool = app.store.get('tools', id);
    let code = '[missing]';
    try {
      code = readFileSync(join(project, 'scale.mjs'), 'utf8');
    } catch {
      /* Missing code is grader evidence. */
    }
    result.calls.push({
      id,
      name: tool.name,
      input: tool.inputSummary.replaceAll(project, '<project>'),
      output: tool.output,
      status: tool.status,
      atMs: performance.now() - started,
      stateHash: digest(code),
    });
  };
  app.store.events.on('event', dispatch);
  try {
    await new Promise<void>((done, reject) => {
      app.server.once('error', reject);
      app.server.listen(0, '127.0.0.1', done);
    });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw new Error('No isolated server address');
    const base = `http://127.0.0.1:${address.port}`;
    let token = '';
    async function api(
      path: string,
      method = 'GET',
      payload?: unknown,
    ): Promise<Record<string, unknown>> {
      const response = await fetch(base + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-Atelier-Token': token,
          'x-atelier-desktop-pairing': pairing,
        },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });
      const data = record.parse(await response.json());
      if (!response.ok) throw new Error(`HTTP_${response.status}: ${JSON.stringify(data)}`);
      return data;
    }
    token = z.string().parse((await api('/api/bootstrap')).csrfToken);
    await api('/api/config', 'PATCH', {
      gateway: worker.settings.gateway,
      model: worker.settings.model,
      managedGateway: false,
      magpieEnabled: false,
      limitExecution: false,
    });
    const projectId = z
      .object({ id: z.string() })
      .parse((await api('/api/projects', 'POST', { path: project })).project).id;
    const sessionId = z
      .object({ id: z.string() })
      .parse((await api('/api/sessions', 'POST', { projectId })).session).id;
    started = performance.now();
    const executor = worker.driver === 'atelier-native' ? 'native-v1' : 'project-v1';
    runId = z.object({ id: z.string() }).parse(
      (
        await api(`/api/sessions/${sessionId}/messages`, 'POST', {
          text: fixture.prompt,
          mode: 'edit',
          executionPreference: executor,
          model: worker.settings.model,
          effort: worker.settings.effort,
          contextPaths: [],
          attachmentIds: [],
          idempotencyKey: randomUUID(),
        })
      ).run,
    ).id;
    let lastProgress = '',
      stoppingAt: number | undefined;
    while (true) {
      const atMs = performance.now() - started;
      const detail = detailSchema.parse(await api(`/api/runs/${runId}`));
      if (detail.run.executor !== executor)
        throw new Error(`EXECUTOR_MISMATCH: expected ${executor}, got ${detail.run.executor}`);
      if (
        detail.run.config.model !== worker.settings.model ||
        detail.run.config.effort !== worker.settings.effort
      )
        throw new Error('MODEL_OR_EFFORT_MISMATCH');
      result.status = detail.run.status;
      result.error = detail.run.error;
      result.modelObserved = detail.run.usage?.model ?? null;
      result.effortObserved = detail.run.config.effort ?? null;
      const snapshotData = await api(`/api/sessions/${sessionId}`);
      const messages = z
        .array(z.object({ runId: z.string(), role: z.string(), text: z.string() }))
        .parse(snapshotData.messages);
      result.answer = messages
        .filter((message) => message.runId === runId && message.role === 'assistant')
        .map((message) => message.text)
        .join('\n');
      const observedAtMs = performance.now() - started;
      if (result.answer && result.firstTextMs === null) result.firstTextMs = observedAtMs;
      if (result.firstUsefulMs === null && usefulAnswer(fixture, result.answer))
        result.firstUsefulMs = observedAtMs;
      for (const tool of detail.tools) {
        let call = result.calls.find((entry) => entry.id === tool.id);
        if (!call) {
          call = {
            id: tool.id,
            name: tool.name,
            input: tool.inputSummary.replaceAll(project, '<project>'),
            output: tool.output,
            status: tool.status,
            atMs,
            stateHash: await stateHash(project, fixture),
          };
          result.calls.push(call);
        }
        call.output = tool.output;
        call.status = tool.status;
      }
      const progress = JSON.stringify([
        result.answer,
        detail.events.length,
        detail.tools.map((tool) => [tool.id, tool.status, tool.output]),
      ]);
      if (progress !== lastProgress) {
        lastProgress = progress;
        result.progressAtMs.push(atMs);
      }
      if (detail.run.usage) {
        const usage = detail.run.usage;
        result.costEstimateUsd = usage.sdkEstimateUsd;
        result.tokens = {
          input: usage.inputTokens,
          output: usage.outputTokens,
          cached: usage.cacheReadTokens,
        };
      }
      for (const permission of detail.permissions.filter((entry) => entry.status === 'pending')) {
        // All permission requests are from this synthetic project; no automation/search purchases.
        // A surprising destination is denied rather than expanding this evaluation's scope.
        const pathAllowed =
          permission.path === null ||
          (!permission.path.startsWith('/') && !permission.path.split('/').includes('..')) ||
          permission.path.startsWith(project + '/');
        const allow =
          pathAllowed &&
          ['write', 'edit', 'delete', 'command'].includes(permission.kind) &&
          !/\bgit\b/u.test(permission.command ?? '');
        await api(`/api/permissions/${permission.id}/decision`, 'POST', {
          decision: allow ? 'allow' : 'deny',
          version: permission.version,
        });
      }
      const marker =
        fixture.task === 'cancel' &&
        (await lstat(join(project, 'started.flag')).then(
          () => true,
          () => false,
        ));
      if (
        active.has(detail.run.status) &&
        stoppingAt === undefined &&
        (marker || atMs >= worker.settings.budgetMs)
      ) {
        result.cancelRequested = Boolean(marker);
        if (!marker) result.error = 'WALL_BUDGET_EXCEEDED';
        stoppingAt = performance.now();
        await api(`/api/runs/${runId}/stop`, 'POST', {});
      }
      if (!active.has(detail.run.status)) {
        if (result.cancelRequested && result.status === 'stopped') result.error = null;
        if (!result.cancelRequested && stoppingAt !== undefined) {
          result.status = 'failed';
          result.error = 'WALL_BUDGET_EXCEEDED';
        }
        break;
      }
      if (stoppingAt !== undefined && performance.now() - stoppingAt > 3000)
        throw new Error('STOP_TIMEOUT');
      await pause(150);
    }
    return result;
  } finally {
    app.store.events.off('event', dispatch);
    if (runId && active.has(result.status)) app.runner.stop(runId);
    await app.close();
    result.durationMs = performance.now() - started;
  }
}

export async function runWorker(worker: Worker, source: string) {
  const fixture = makeFixture(
    worker.task,
    `${worker.settings.seed}:${worker.trial}:${worker.task}`,
  );
  const project = join(worker.directory, 'project');
  await writeFixture(project, fixture);
  let observation = emptyObservation();
  const started = performance.now();
  try {
    observation =
      worker.settings.mode === 'offline'
        ? await offlineObservation(fixture, project)
        : worker.driver === 'codex'
          ? await runCodex(worker, fixture, project, observation)
          : await runAtelier(worker, fixture, project, observation, source);
    if (worker.task === 'edit-test-repeat') {
      const gradingStarted = performance.now();
      observation.verifiedEdit = await verifyEdit(project);
      if (worker.settings.mode === 'live')
        observation.durationMs += performance.now() - gradingStarted;
    }
    if (
      observation.firstUsefulMs === null &&
      ((worker.task === 'edit-test-repeat' && observation.verifiedEdit) ||
        (worker.task === 'cancel' &&
          observation.cancelRequested &&
          observation.status === 'stopped'))
    )
      observation.firstUsefulMs = observation.durationMs;
  } catch (error) {
    observation.status = 'failed';
    observation.error = error instanceof Error ? error.message : String(error);
    if (observation.durationMs === 0) observation.durationMs = performance.now() - started;
  }
  const files = await snapshot(project);
  return {
    driver: worker.driver,
    task: worker.task,
    trial: worker.trial,
    inference:
      worker.settings.mode === 'offline' ? 'none; synthetic adapter' : 'real; explicitly opted in',
    fixtureHash: fixture.initialHash,
    prompt: fixture.prompt,
    grade: grade(fixture, files, observation),
    metrics: metrics(observation),
    observation,
    finalFileHashes: Object.fromEntries(
      Object.entries(files).map(([name, content]) => [name, digest(content)]),
    ),
  };
}
