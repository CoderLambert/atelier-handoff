/**
 * @file examples/plugins/task-runner/src/worker/discovery.ts
 * @implementation Task Runner 工作区任务发现（package.json / Makefile / pyproject.toml / Cargo.toml）。
 * @updated 2026-12-26
 */

import { isRecord } from './output';
import { bridge, type DiscoveredTask, type TaskSource } from './types';

export async function readWorkspaceFile(path: string): Promise<string | null> {
  try {
    const content = await bridge.hostCall('fs', 'readFile', { path });
    return typeof content === 'string' ? content : String(content ?? '');
  } catch {
    return null;
  }
}

export function parsePackageJsonTasks(content: string): DiscoveredTask[] {
  const tasks: DiscoveredTask[] = [];
  try {
    const pkg: unknown = JSON.parse(content);
    const scripts = isRecord(pkg) && isRecord(pkg.scripts) ? pkg.scripts : null;
    if (!scripts) return tasks;
    for (const [name, scriptBody] of Object.entries(scripts)) {
      if (!name || typeof scriptBody !== 'string') continue;
      tasks.push({
        id: `npm:${name}`,
        name,
        command: `npm run ${name}`,
        detail: scriptBody.trim(),
        source: 'npm',
        file: 'package.json',
      });
    }
  } catch {
    /* Ignore malformed package.json. */
  }
  return tasks;
}

export function parseMakefileTasks(content: string): DiscoveredTask[] {
  const tasks: DiscoveredTask[] = [];
  const seen = new Set<string>();
  const lines = content.replace(/\r\n/gu, '\n').split('\n');
  for (const line of lines) {
    const match = /^([a-zA-Z0-9_.-]+)\s*:(?![=:])/u.exec(line);
    if (!match || !match[1]) continue;
    const target = match[1];
    if (target.startsWith('.') || seen.has(target)) continue;
    seen.add(target);
    tasks.push({
      id: `make:${target}`,
      name: target,
      command: `make ${target}`,
      detail: `Makefile target ${target}`,
      source: 'make',
      file: 'Makefile',
    });
  }
  return tasks;
}

export function parsePyprojectTasks(content: string): DiscoveredTask[] {
  const tasks: DiscoveredTask[] = [];
  const seen = new Set<string>();
  const lines = content.replace(/\r\n/gu, '\n').split('\n');
  let inProjectScripts = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[')) {
      inProjectScripts = /^\[project\.scripts\]\s*(?:#.*)?$/u.test(line);
      continue;
    }
    if (inProjectScripts) {
      const m = /^["']?([a-zA-Z0-9_.-]+)["']?\s*=\s*["']([^"']+)["']/u.exec(line);
      if (m && m[1] && m[2]) {
        const name = m[1];
        if (!seen.has(name)) {
          seen.add(name);
          tasks.push({
            id: `python:${name}`,
            name,
            command: name,
            detail: m[2],
            source: 'python',
            file: 'pyproject.toml',
          });
        }
      }
    }
  }

  if (/\[tool\.pytest(?:\.|\])/u.test(content) && !seen.has('pytest')) {
    tasks.push({
      id: 'python:pytest',
      name: 'pytest',
      command: 'pytest',
      detail: 'Run pytest test suite',
      source: 'python',
      file: 'pyproject.toml',
    });
  }

  return tasks;
}

export function parseCargoTasks(content: string): DiscoveredTask[] {
  if (!content.trim()) return [];
  return [
    {
      id: 'cargo:test',
      name: 'cargo test',
      command: 'cargo test',
      detail: 'Run Cargo unit and integration tests',
      source: 'cargo',
      file: 'Cargo.toml',
    },
    {
      id: 'cargo:check',
      name: 'cargo check',
      command: 'cargo check',
      detail: 'Check Cargo package for compilation errors',
      source: 'cargo',
      file: 'Cargo.toml',
    },
    {
      id: 'cargo:build',
      name: 'cargo build',
      command: 'cargo build',
      detail: 'Compile Cargo package',
      source: 'cargo',
      file: 'Cargo.toml',
    },
  ];
}

export async function discoverTasks() {
  const [pkgContent, makeContent, pyContent, cargoContent] = await Promise.all([
    readWorkspaceFile('package.json'),
    readWorkspaceFile('Makefile'),
    readWorkspaceFile('pyproject.toml'),
    readWorkspaceFile('Cargo.toml'),
  ]);

  const tasks: DiscoveredTask[] = [
    ...(pkgContent ? parsePackageJsonTasks(pkgContent) : []),
    ...(makeContent ? parseMakefileTasks(makeContent) : []),
    ...(pyContent ? parsePyprojectTasks(pyContent) : []),
    ...(cargoContent ? parseCargoTasks(cargoContent) : []),
  ];

  const counts: Record<'total' | TaskSource, number> = {
    total: tasks.length,
    npm: 0,
    make: 0,
    python: 0,
    cargo: 0,
  };
  for (const t of tasks) {
    counts[t.source] += 1;
  }
  return { tasks, counts };
}

export function findDiscoveredTask(
  tasks: readonly DiscoveredTask[],
  query: unknown,
): DiscoveredTask | null {
  const needle = String(query || '').trim();
  if (!needle) return null;
  const lower = needle.toLowerCase();
  return (
    tasks.find((t) => t.name === needle || t.id === needle || t.command === needle) ??
    tasks.find((t) => t.name.toLowerCase() === lower || t.id.toLowerCase() === lower) ??
    null
  );
}

/* ── WS Stream Backpressure Helpers ── */
