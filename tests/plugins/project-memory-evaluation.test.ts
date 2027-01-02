/**
 * @file Project Memory 真实隔离安装的双语离线评测。
 * @implementation 逐条比对宿主最终提供集合和工作台建议，分别统计冷启动、稳态 Hook 耗时和未覆盖的语义任务。
 * @updated 2027-01-01T01:07:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { createPluginAgentHooksDispatcher } from '#server/modules/plugins/index.js';
import { createWorkbenchPluginRuntime } from '#server/runtime/plugin-hooks.js';
import { createPluginHostServicesRuntime } from '#server/runtime/plugin-host-services.js';
import { Store } from '#server/store.js';
import { projectMemoryPluginId, type MemoryTrace } from '#shared/run/memory.js';
import {
  corpus,
  defaults,
  exceptions,
  learningCases,
  recallCases,
  semanticProbes,
} from '../fixtures/project-memory/cases.js';

async function install(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-memory-evaluation-'));
  const dataDir = join(root, 'data');
  await mkdir(dataDir);
  const store = new Store(dataDir);
  const {
    pluginLifecycle: lifecycle,
    externalPluginWorkerHost: workerHost,
    externalPluginInstaller: installer,
  } = createWorkbenchPluginRuntime({
    store,
    dataDir,
    publicSourceFetch: async () => {
      throw new Error('offline fixture');
    },
  });
  const projects = new Map<string, string>();
  const services = createPluginHostServicesRuntime({
    dataDir,
    lifecycle,
    terminalSupported: false,
    projects: {
      getProject: (id) => {
        const path = projects.get(id);
        return path
          ? { id, path, name: id, branch: 'main', available: true, createdAt: '', updatedAt: '' }
          : undefined;
      },
    },
    worktrees: {
      activeWriteSummary: () => ({ activeCount: 0, projectIds: [] }),
      writeCheckout: async () => {
        throw new Error('unexpected checkout');
      },
    },
  });
  workerHost.bindHostServices(services.container);
  t.after(async () => {
    await workerHost.terminateAndWait(projectMemoryPluginId);
    services.dispose();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
  const source = resolve(import.meta.dirname, '../../examples/plugins/project-memory');
  installer.authorizeLocalPath(source);
  const candidate = (await installer.scanLocal(source)).plugins.find(
    (p) => p.id === projectMemoryPluginId,
  );
  assert.ok(candidate);
  const preview = await installer.preview(candidate.source);
  await installer.install({
    source: candidate.source,
    expectedDigest: preview.packageDigest,
    grantedPermissions: preview.manifest.permissions,
    confirmPermissions: true,
    confirmTrustedHost: true,
  });

  async function seed(projectId: string, records: readonly { title: string; content: string }[]) {
    const path = join(root, projectId);
    projects.set(projectId, path);
    await mkdir(join(path, '.atelier'), { recursive: true });
    const items = records.map((record, i) => ({
      id: 'note-' + i,
      updatedAt: '2026-12-29T10:00:00Z',
      category: 'note',
      ...record,
    }));
    await writeFile(
      join(path, '.atelier/project-memory.json'),
      JSON.stringify({ version: 1, autoInject: true, items }),
    );
  }
  await seed('corpus', corpus);
  await seed('defaults', defaults);
  await seed('learning', []);
  const hooks = createPluginAgentHooksDispatcher({ lifecycle, workerHost });
  const call = (method: string, params: unknown = {}) =>
    workerHost.call(projectMemoryPluginId, method, params, { projectId: 'learning' });
  return { hooks, call, version: preview.manifest.version };
}

const suggestionWire = z.object({
  items: z.array(z.unknown()).length(0),
  suggestion: z.object({ content: z.string() }).optional(),
});

async function learn(
  { hooks, call }: Awaited<ReturnType<typeof install>>,
  sample: (typeof learningCases)[number],
) {
  // Reset only the isolated project's pending/ignored state between independent samples.
  await call('memory.setAutoInject', { enabled: false });
  await call('memory.setAutoInject', { enabled: true });
  const step = async (sessionId: string, inputText: string) => {
    const context = await hooks.runBeforePromptAssemble(
      {
        projectId: 'learning',
        sessionId,
        runId: crypto.randomUUID(),
        mode: sample.readonly ? 'readonly' : 'edit',
      },
      {
        inputText,
        resumeExisting: false,
        learn: !sample.untrusted,
        onMemory: (trace) => assert.notEqual(trace.status, 'unavailable', sample.input),
      },
    );
    assert.equal(context, '', 'unconfirmed preference escaped into context');
    return suggestionWire.parse(await call('memory.list')).suggestion?.content ?? null;
  };
  if (sample.first) assert.equal(await step('first', sample.first), null, sample.first);
  return step(sample.sameSession ? 'first' : 'second', sample.input);
}

test('Project Memory offline evaluation: bilingual recall, exceptions and bounded learning', async (t) => {
  const fixture = await install(t);
  const errors: string[] = [];
  const warmMs: number[] = [];
  const hits = { actual: 0, total: 0 };
  const unrelated = { actual: 0, total: 0 };
  const measured = async (inputText: string, projectId: string) => {
    const reports: MemoryTrace[] = [];
    const start = performance.now();
    const context = await fixture.hooks.runBeforePromptAssemble(
      {
        projectId,
        mode: 'edit',
        sessionId: 'recall',
        runId: crypto.randomUUID(),
      },
      {
        inputText: 'Agent: update Plane and run CI.\n' + inputText,
        taskText: inputText,
        resumeExisting: false,
        onMemory: (trace) => reports.push(trace),
      },
    );
    const elapsed = performance.now() - start;
    assert.equal(reports[0]?.status, 'checked', inputText);
    return { elapsed, context };
  };
  t.diagnostic(
    `project-memory ${fixture.version}; isolated host hook (IPC, file read, matching and host selection); no SDK or model`,
  );
  for (const [id, cases] of [
    ['corpus', recallCases],
    ['defaults', exceptions],
  ] as const) {
    const cold = await measured('初始化', id);
    t.diagnostic(`${id} cold start ${cold.elapsed.toFixed(2)}ms`);
    for (const [prompt, expected] of cases) {
      const { context, elapsed } = await measured(prompt, id);
      warmMs.push(elapsed);
      const actual = context ? context.split('\n').slice(2).sort() : [];
      const wanted = expected
        .map((title) => {
          const record = [...corpus, ...defaults].find((entry) => entry.title === title);
          assert.ok(record, title);
          const tags = 'tags' in record ? ' [' + record.tags.join(', ') + ']' : '';
          return '- [NOTE] ' + title + ': ' + record.content + tags;
        })
        .sort();
      const correct = expected.length
        ? context.startsWith('[' + projectMemoryPluginId + ']\n[Project Memory]\n') &&
          isDeepStrictEqual(actual, wanted)
        : context === '';
      if (expected.length) {
        hits.total++;
        if (correct) hits.actual++;
      } else {
        unrelated.total++;
        if (!correct) unrelated.actual++;
      }
      if (!correct) errors.push(JSON.stringify({ prompt, expected, actual }));
    }
  }
  warmMs.sort((a, b) => a - b);
  const p95 = warmMs[Math.ceil(0.95 * warmMs.length) - 1];
  assert.ok(p95 !== undefined);
  t.diagnostic(`steady P95 ${p95.toFixed(2)}ms (n=${warmMs.length}, target ≤50ms)`);
  t.diagnostic(
    `applicable exact sets ${hits.actual}/${hits.total}; unrelated false positives ${unrelated.actual}/${unrelated.total}`,
  );

  let proposed = 0;
  let correct = 0;
  let expected = 0;
  for (const sample of learningCases) {
    const actual = await learn(fixture, sample);
    if (sample.candidate) expected++;
    if (actual) {
      proposed++;
      if (actual === sample.candidate) correct++;
    }
    if (actual !== sample.candidate)
      errors.push(JSON.stringify({ input: sample.input, expected: sample.candidate, actual }));
  }
  t.diagnostic(
    `bounded learning n=${learningCases.length}; candidate precision ${correct}/${proposed}; coverage ${correct}/${expected}`,
  );
  const exploration = [];
  for (const probe of semanticProbes) {
    const actual = await learn(fixture, probe);
    if (actual !== probe.candidate) exploration.push({ probe, actual });
  }
  const semanticHits = semanticProbes.length - exploration.length;
  t.diagnostic(
    `separate semantic probes (2.4) ${semanticHits}/${semanticProbes.length}; misses ${JSON.stringify(exploration)}`,
  );
  t.diagnostic(
    `coverage including semantic probes ${correct + semanticHits}/${expected + semanticProbes.length}`,
  );
  assert.ok(warmMs.length + learningCases.length >= 50);
  assert.deepEqual(errors, []);
});
