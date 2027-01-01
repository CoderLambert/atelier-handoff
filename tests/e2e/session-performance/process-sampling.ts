/**
 * @file 采集长会话基线期间的 Linux 主机压力和隔离进程内存。
 * @implementation 有界读取 procfs，将驱动及子孙进程按固定类别汇总，只输出计数和资源用量，预留 70 分钟采样容量。
 * @updated 2027-01-01T16:32:00+08:00
 */
import { readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { basename } from 'node:path';

const intervalMs = 2_000;
const maxSamples = 2_100;
const maxProcesses = 256;
const maxThreads = 2_048;
const bytesPerKiB = 1024;

type ProcessRole =
  | 'driver'
  | 'runtime'
  | 'compiler'
  | 'browser'
  | 'renderer'
  | 'gpu'
  | 'utility'
  | 'zygote'
  | 'git'
  | 'other';

type CpuCounter = { total: number; busy: number };
type ProcessCounter = { identity: string; role: ProcessRole; ticks: number; rssBytes: number };
type ProcessGroup = {
  count: number;
  rssBytes: number;
  cpuPercentOfHost: number | null;
  cpuProcessesTracked: number;
};
type ProcessSample = {
  epochMs: number;
  collectionMs: number;
  host: {
    cpuBusyPercent: number | null;
    memoryTotalBytes: number | null;
    memoryAvailableBytes: number | null;
    memorySomeStallPercent10s: number | null;
    memoryFullStallPercent10s: number | null;
  };
  treeTruncated: boolean;
  tree: Partial<Record<ProcessRole, ProcessGroup>>;
};

function readProc(path: string) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    // Children can exit between enumeration and the corresponding procfs read.
    return undefined;
  }
}

function readHostCpu(): CpuCounter | undefined {
  const line = readProc('/proc/stat')?.split('\n', 1)[0];
  const ticks = line?.trim().split(/\s+/).slice(1, 9).map(Number);
  if (!ticks || ticks.length < 8 || ticks.some((value) => !Number.isFinite(value))) return;
  const total = ticks.reduce((sum, tick) => sum + tick, 0);
  const busy = total - (ticks[3] ?? 0) - (ticks[4] ?? 0);
  return { total, busy };
}

function readHostMemory() {
  const meminfo = readProc('/proc/meminfo') ?? '';
  const pressure = readProc('/proc/pressure/memory') ?? '';
  const kibibytes = (match: RegExpExecArray | null) =>
    match ? Number(match[1]) * bytesPerKiB : null;
  const percent = (match: RegExpExecArray | null) => (match ? Number(match[1]) : null);
  return {
    memoryTotalBytes: kibibytes(/^MemTotal:\s+(\d+) kB$/m.exec(meminfo)),
    memoryAvailableBytes: kibibytes(/^MemAvailable:\s+(\d+) kB$/m.exec(meminfo)),
    memorySomeStallPercent10s: percent(/^some avg10=(\d+\.\d+)/m.exec(pressure)),
    memoryFullStallPercent10s: percent(/^full avg10=(\d+\.\d+)/m.exec(pressure)),
  };
}

function processRole(pid: number): ProcessRole {
  if (pid === process.pid) return 'driver';
  const args = readProc(`/proc/${pid}/cmdline`)?.split('\0') ?? [];
  const commandTokens = args.join(' ').split(/\s+/);
  let executable = basename(args[0] ?? '');
  try {
    executable = basename(readlinkSync(`/proc/${pid}/exe`));
  } catch {
    // A process may exit before its executable can be classified.
  }
  for (const [flag, role] of [
    ['--type=renderer', 'renderer'],
    ['--type=gpu-process', 'gpu'],
    ['--type=utility', 'utility'],
    ['--type=zygote', 'zygote'],
  ] as const) {
    if (commandTokens.includes(flag)) return role;
  }
  if (
    /^(?:electron|chrome(?:-headless-shell)?|headless_shell|chromium(?:-browser)?)(?:\.exe)?$/.test(
      executable,
    )
  )
    return 'browser';
  if (executable === 'git') return 'git';
  if (args.some((arg) => /(?:^|\/)typescript\/bin\/tsc$/.test(arg))) return 'compiler';
  if (args.some((arg) => /(?:^|\/)server\/main\.(?:ts|js|mjs)$/.test(arg))) return 'runtime';
  return 'other';
}

function readProcess(pid: number, roles: Map<string, ProcessRole>): ProcessCounter | undefined {
  const stat = readProc(`/proc/${pid}/stat`);
  if (!stat) return;
  const endName = stat.lastIndexOf(')');
  if (endName < 0) return;
  const fields = stat
    .slice(endName + 1)
    .trim()
    .split(/\s+/);
  const started = fields[19];
  const ticks = Number(fields[11]) + Number(fields[12]);
  if (!started || !Number.isFinite(ticks)) return;
  const identity = `${pid}:${started}`;
  const role = roles.get(identity) ?? processRole(pid);
  const status = readProc(`/proc/${pid}/status`);
  if (!status) return;
  const rssBytes = Number(/^VmRSS:\s+(\d+) kB$/m.exec(status)?.[1] ?? 0) * bytesPerKiB;
  return { identity, role, ticks, rssBytes };
}

function readTree(roles: Map<string, ProcessRole>) {
  const pending = [process.pid];
  const visited = new Set(pending);
  const rows: ProcessCounter[] = [];
  let threads = 0;
  let truncated = false;
  for (const pid of pending) {
    const row = readProcess(pid, roles);
    if (!row) continue;
    rows.push(row);
    let threadIds: string[];
    try {
      threadIds = readdirSync(`/proc/${pid}/task`);
    } catch {
      continue;
    }
    for (const tid of threadIds) {
      if (++threads > maxThreads) {
        truncated = true;
        break;
      }
      const children = readProc(`/proc/${pid}/task/${tid}/children`)?.trim();
      if (!children) continue;
      for (const value of children.split(/\s+/)) {
        const child = Number(value);
        if (!Number.isSafeInteger(child) || child < 1 || visited.has(child)) continue;
        if (pending.length >= maxProcesses) {
          truncated = true;
          break;
        }
        visited.add(child);
        pending.push(child);
      }
    }
  }
  return { rows, truncated };
}

export function startProcessSampling() {
  const available =
    process.platform === 'linux' &&
    readProc('/proc/stat') !== undefined &&
    readProc('/proc/self/task/' + process.pid + '/children') !== undefined;
  const samples: ProcessSample[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;
  let previousCpu: CpuCounter | undefined;
  let previousTicks = new Map<string, number>();
  let roles = new Map<string, ProcessRole>();
  const report = {
    available,
    intervalMs,
    maxSamples,
    limits: { processesPerSample: maxProcesses, threadsPerSample: maxThreads },
    units: { clock: 'unix milliseconds', memory: 'bytes', cpuAndPressure: 'percent' },
    notes: [
      'Host CPU and memory pressure come from Linux procfs. Missing counters are null.',
      'Process CPU is the share of total host CPU capacity between samples. Fresh or exited processes can lack a CPU delta.',
      'Tree RSS adds resident sets by process role and can count shared pages more than once.',
      'Only the sampler process and descendants found at each sample are included.',
    ],
    samples,
  };

  function sample() {
    const start = performance.now();
    const cpu = readHostCpu();
    const memory = readHostMemory();
    const { rows, truncated } = readTree(roles);
    const cpuSpan = cpu && previousCpu ? cpu.total - previousCpu.total : 0;
    const tree: ProcessSample['tree'] = {};
    const ticks = new Map<string, number>();
    const activeRoles = new Map<string, ProcessRole>();
    for (const row of rows) {
      const group = (tree[row.role] ??= {
        count: 0,
        rssBytes: 0,
        cpuPercentOfHost: null,
        cpuProcessesTracked: 0,
      });
      group.count++;
      group.rssBytes += row.rssBytes;
      const previous = previousTicks.get(row.identity);
      if (previous !== undefined && cpuSpan > 0 && row.ticks >= previous) {
        group.cpuProcessesTracked++;
        group.cpuPercentOfHost =
          (group.cpuPercentOfHost ?? 0) + (100 * (row.ticks - previous)) / cpuSpan;
      }
      ticks.set(row.identity, row.ticks);
      activeRoles.set(row.identity, row.role);
    }
    samples.push({
      epochMs: performance.timeOrigin + start,
      collectionMs: performance.now() - start,
      host: {
        ...memory,
        cpuBusyPercent:
          cpu && previousCpu && cpuSpan > 0
            ? (100 * (cpu.busy - previousCpu.busy)) / cpuSpan
            : null,
      },
      treeTruncated: truncated,
      tree,
    });
    previousCpu = cpu;
    previousTicks = ticks;
    roles = activeRoles;
  }

  let stopped = false;
  if (available) {
    sample();
    timer = setInterval(() => {
      sample();
      if (samples.length === maxSamples) clearInterval(timer);
    }, intervalMs).unref();
  }
  return {
    stop() {
      if (!stopped) {
        stopped = true;
        clearInterval(timer);
        if (available && samples.length < maxSamples) sample();
      }
      return report;
    },
  };
}
