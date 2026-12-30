/**
 * @file Thin CLI entry for opt-in, isolated cross-task evaluations of Atelier and installed Codex.
 * @implementation Orchestrates isolated worker processes while delegating contracts, fixtures, and runners to submodules.
 * @updated 2026-12-29T19:13:00-08:00
 */
import { execFile, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import {
  codexArguments,
  drivers,
  emptyObservation,
  help,
  isolatedEnvironment,
  parseOptions,
  readCodexEvent,
  record,
  taskIds,
  workerSchema,
  type Call,
  type Driver,
  type Fixture,
  type Grade,
  type Observation,
  type TaskId,
  type Worker,
} from './harness/contracts.mjs';
import {
  grade,
  makeFixture,
  metrics,
  snapshot,
  usefulAnswer,
  verifyEdit,
  writeFixture,
} from './harness/fixtures.mjs';
import { killGroup, runWorker } from './harness/runners.mjs';

export {
  codexArguments,
  drivers,
  grade,
  isolatedEnvironment,
  makeFixture,
  metrics,
  parseOptions,
  readCodexEvent,
  snapshot,
  taskIds,
  usefulAnswer,
  verifyEdit,
  writeFixture,
  type Call,
  type Driver,
  type Fixture,
  type Grade,
  type Observation,
  type TaskId,
};

const source = fileURLToPath(new URL('../../', import.meta.url));
const script = fileURLToPath(import.meta.url);
const exec = promisify(execFile);

async function main() {
  const options = parseOptions(process.argv.slice(2));
  if (options.action === 'help') {
    console.log(help);
    return;
  }
  if (options.action === 'list') {
    console.log(taskIds.join('\n'));
    return;
  }
  if (options.action === 'worker') {
    const worker = workerSchema.parse(JSON.parse(await readFile(options.path, 'utf8')) as unknown);
    if (worker.settings.mode === 'live' && !options.authorized)
      throw new Error('Worker refuses real inference without --allow-paid');
    if (worker.settings.mode === 'offline' && !options.offline)
      throw new Error('Worker requires --offline');
    await writeFile(
      join(worker.directory, 'result.json'),
      JSON.stringify(await runWorker(worker, source), null, 2) + '\n',
      { flag: 'wx' },
    );
    if (process.connected) process.disconnect();
    return;
  }
  const plan = {
    ...options,
    schemaVersion: 1,
    taskVersion: 'holdout-v1',
    requestedModel: options.settings.model,
    requestedEffort: options.settings.effort,
    maximumWallMs: options.count * options.settings.budgetMs,
    budgetBasis: 'per-trial wall time plus up to 5s shutdown; no hard monetary cap',
    modelEffortParity:
      'requested IDs only; gateway alias mapping and applied effort require provider verification',
    taskSet:
      'held apart from SDK contract/desktop smoke cases; synthetic fixture data, seeded answers',
  };
  if (options.action === 'plan') {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  if (
    options.settings.mode === 'live' &&
    options.selectedDrivers.includes('atelier-native') &&
    process.platform !== 'linux'
  )
    throw new Error('Native Atelier evaluation requires Linux');
  if (options.settings.mode === 'live' && options.selectedDrivers.includes('codex')) {
    const { stdout } = await exec('codex', ['exec', '--help'], {
      timeout: 5000,
      maxBuffer: 64 * 1024,
    });
    for (const flag of [
      '--json',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      '--sandbox',
    ])
      if (!stdout.includes(flag)) throw new Error(`Installed Codex does not support ${flag}`);
  }
  const output = options.out ?? (await mkdtemp(join(tmpdir(), 'atelier-harness-eval-report-')));
  if (options.out) await mkdir(output); // Existing destinations, including user data roots, are refused.
  const report: { plan: typeof plan; environment: Record<string, string>; results: unknown[] } = {
    plan,
    environment: { node: process.version, platform: process.platform },
    results: [],
  };
  if (options.settings.mode === 'live' && options.selectedDrivers.includes('codex'))
    report.environment.codex = (
      await exec('codex', ['--version'], { timeout: 5000 })
    ).stdout.trim();
  let currentPid: number | undefined;
  const ownedGroups = new Set<number>();
  const interrupted = new AbortController();
  const interrupt = () => {
    interrupted.abort();
    for (const pid of ownedGroups) killGroup(pid, 'SIGTERM');
    killGroup(currentPid, 'SIGTERM');
  };
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    for (let trial = 0; trial < options.repeats; trial++)
      for (const task of options.selectedTasks) {
        // Rotate order across tasks/repeats to reduce systematic warm-cache/order bias.
        const offset =
          (trial + options.selectedTasks.indexOf(task)) % options.selectedDrivers.length;
        const ordered = [
          ...options.selectedDrivers.slice(offset),
          ...options.selectedDrivers.slice(0, offset),
        ];
        for (const driver of ordered) {
          interrupted.signal.throwIfAborted();
          const directory = await mkdtemp(join(tmpdir(), 'atelier-harness-eval-trial-'));
          try {
            const env = isolatedEnvironment(directory, process.env);
            for (const location of [
              env.HOME,
              env.CODEX_HOME,
              env.XDG_CONFIG_HOME,
              env.XDG_DATA_HOME,
              env.XDG_CACHE_HOME,
              env.TMPDIR,
            ])
              if (location) await mkdir(location, { recursive: true });
            const worker: Worker = { settings: options.settings, task, driver, trial, directory };
            const config = join(directory, 'worker.json');
            await writeFile(config, JSON.stringify(worker), { flag: 'wx' });
            const workerStarted = performance.now();
            const child = spawn(
              process.execPath,
              [
                '--import',
                pathToFileURL(join(source, 'node_modules/tsx/dist/loader.mjs')).href,
                script,
                '--worker',
                config,
                options.settings.mode === 'live' ? '--allow-paid' : '--offline',
              ],
              { cwd: directory, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], detached: true },
            );
            currentPid = child.pid;
            child.on('message', (value: unknown) => {
              const group = z
                .object({ type: z.literal('owned-group'), pid: z.number().int().positive() })
                .safeParse(value);
              if (group.success) ownedGroups.add(group.data.pid);
            });
            let diagnostic = '';
            child.stdout?.on('data', (chunk: Buffer) => {
              diagnostic = (diagnostic + chunk.toString('utf8')).slice(-4096);
            });
            child.stderr?.on('data', (chunk: Buffer) => {
              diagnostic = (diagnostic + chunk.toString('utf8')).slice(-4096);
            });
            const timeout = setTimeout(() => {
              for (const pid of ownedGroups) killGroup(pid, 'SIGKILL');
              killGroup(child.pid, 'SIGKILL');
            }, options.settings.budgetMs + 5000);
            try {
              const code = await new Promise<number | null>((done, reject) => {
                child.once('error', reject);
                child.once('close', done);
              });
              if (code !== 0) throw new Error(`WORKER_EXIT_${code}: ${diagnostic}`);
              report.results.push(
                record.parse(
                  JSON.parse(await readFile(join(directory, 'result.json'), 'utf8')) as unknown,
                ),
              );
            } catch (error) {
              const failed = emptyObservation();
              failed.error = error instanceof Error ? error.message : String(error);
              failed.durationMs = performance.now() - workerStarted;
              report.results.push({
                driver,
                task,
                trial,
                inference:
                  options.settings.mode === 'offline'
                    ? 'none; synthetic adapter'
                    : 'real; explicitly opted in',
                fixtureHash: makeFixture(task, `${options.settings.seed}:${trial}:${task}`)
                  .initialHash,
                grade: { pass: false, checks: { workerCompleted: false } },
                observation: failed,
                metrics: metrics(failed),
              });
            } finally {
              clearTimeout(timeout);
              for (const pid of ownedGroups) killGroup(pid, 'SIGKILL');
              ownedGroups.clear();
              killGroup(child.pid, 'SIGKILL');
              currentPid = undefined;
            }
            await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
            console.log(`${options.settings.mode}: ${driver} / ${task} / ${trial + 1} recorded`);
          } finally {
            await rm(directory, { recursive: true, force: true });
          }
        }
      }
  } finally {
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);
  }
  console.log(`Report: ${join(output, 'report.json')}`);
  if (
    report.results.some(
      (value) => !z.object({ grade: z.object({ pass: z.boolean() }) }).parse(value).grade.pass,
    )
  )
    process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
