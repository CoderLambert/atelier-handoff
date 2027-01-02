/**
 * @file M4 CloudSessionWatcher 与并行分支编排服务测试共享 Git 替身与内存仓储。
 * @implementation 提供临时远端裸仓库夹具（含远端分支提交推送与清理）、git 命令执行器及内存版 BranchOrchestrationRepository。
 * @updated 2027-01-01T23:18:00-08:00
 */
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';

type OrchestrationWave = Parameters<BranchOrchestrationRepository['createWave']>[0];
type BranchTaskCard = Parameters<BranchOrchestrationRepository['upsertTask']>[0];

export const execFileAsync = promisify(execFile);

export async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

export async function setupRemoteGitFixture() {
  const root = mkdtempSync(join(tmpdir(), 'atelier-m4-'));
  const bareDir = join(root, 'origin.git');
  const repoDir = join(root, 'repo');
  const worktreeRoot = join(root, 'managed-worktrees');
  mkdirSync(bareDir, { recursive: true });
  mkdirSync(repoDir, { recursive: true });
  mkdirSync(worktreeRoot, { recursive: true });

  await git(bareDir, ['init', '--bare', '--initial-branch=main']);
  await git(repoDir, ['init', '--initial-branch=main']);
  await git(repoDir, ['config', 'user.name', 'Atelier Test']);
  await git(repoDir, ['config', 'user.email', 'test@atelier.local']);
  await git(repoDir, ['remote', 'add', 'origin', bareDir]);

  writeFileSync(join(repoDir, 'README.md'), '# M4 Repo\n');
  await git(repoDir, ['add', '.']);
  await git(repoDir, ['commit', '-m', 'chore: initial']);
  await git(repoDir, ['push', '-u', 'origin', 'main']);
  const baseCommit = await git(repoDir, ['rev-parse', 'HEAD']);

  return {
    root,
    repoDir,
    worktreeRoot,
    baseCommit,
    async pushRemoteBranchCommit(branchName: string, filePath: string, content: string) {
      const workDir = join(
        root,
        `remote-pusher-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      );
      await git(root, ['clone', bareDir, workDir]);
      await git(workDir, ['config', 'user.name', 'Cloud Agent']);
      await git(workDir, ['config', 'user.email', 'cloud@atelier.local']);
      await git(workDir, ['checkout', '-B', branchName, 'origin/main']);
      const fullPath = join(workDir, filePath);
      mkdirSync(join(fullPath, '..'), { recursive: true });
      writeFileSync(fullPath, content);
      await git(workDir, ['add', '.']);
      await git(workDir, ['commit', '-m', `feat: ${branchName}`]);
      await git(workDir, ['push', '-u', 'origin', branchName]);
      const sha = await git(workDir, ['rev-parse', 'HEAD']);
      rmSync(workDir, { recursive: true, force: true });
      return sha;
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export function createMemoryRepo(): BranchOrchestrationRepository {
  const waves = new Map<string, OrchestrationWave>();
  const tasks = new Map<string, BranchTaskCard>();
  return {
    createWave(wave) {
      waves.set(wave.id, { ...wave });
      return { ...wave };
    },
    createWaveWithTasks(wave, initialTasks) {
      waves.set(wave.id, { ...wave });
      const created: BranchTaskCard[] = [];
      for (const task of initialTasks) {
        tasks.set(task.id, { ...task });
        created.push({ ...task });
      }
      return { wave: { ...wave }, tasks: created };
    },
    getWave(projectId, waveId) {
      const w = waves.get(waveId);
      return w && w.projectId === projectId ? { ...w } : undefined;
    },
    listActiveWaves() {
      return [...waves.values()].filter((w) => w.status !== 'archived');
    },
    listWavesByProject(projectId) {
      return [...waves.values()].filter((w) => w.projectId === projectId);
    },
    updateWaveBaseCommit(projectId, waveId, baseCommit, updatedAt) {
      const wave = waves.get(waveId);
      if (!wave || wave.projectId !== projectId) return false;
      waves.set(waveId, { ...wave, baseCommit, updatedAt });
      return true;
    },
    updateWaveStatus(projectId, waveId, status, updatedAt, checkpointCommit) {
      const w = waves.get(waveId);
      if (!w || w.projectId !== projectId) return false;
      waves.set(waveId, {
        ...w,
        status,
        updatedAt,
        checkpointCommit: checkpointCommit !== undefined ? checkpointCommit : w.checkpointCommit,
      });
      return true;
    },
    deleteWave(projectId, waveId) {
      const w = waves.get(waveId);
      if (!w || w.projectId !== projectId) return false;
      waves.delete(waveId);
      for (const [id, t] of tasks.entries()) {
        if (t.waveId === waveId) tasks.delete(id);
      }
      return true;
    },
    upsertTask(task) {
      tasks.set(task.id, { ...task });
      return { ...task };
    },
    getTask(waveId, taskId) {
      const t = tasks.get(taskId);
      return t && t.waveId === waveId ? { ...t } : undefined;
    },
    listTasksByWave(waveId) {
      return [...tasks.values()].filter((t) => t.waveId === waveId);
    },
    updateTaskStatus(waveId, taskId, status, updatedAt) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.set(taskId, { ...t, status, updatedAt });
      return true;
    },
    bindTaskTicket(waveId, taskId, ticketId, updatedAt) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.set(taskId, { ...t, ticketId, updatedAt });
      return true;
    },
    updateWaveCoordinatorSession(waveId, coordinatorSessionId, updatedAt) {
      const wave = waves.get(waveId);
      if (!wave) return false;
      waves.set(waveId, { ...wave, coordinatorSessionId, updatedAt });
      return true;
    },
    appendEvent(input) {
      return {
        id: 1,
        waveId: input.waveId,
        taskId: input.taskId ?? null,
        category: input.category,
        kind: input.kind,
        actor: input.actor,
        title: input.title,
        summary: input.summary ?? null,
        commitSha: input.commitSha ?? null,
        logStreamId: input.logStreamId ?? null,
        sessionId: input.sessionId ?? null,
        payload: input.payload,
        createdAt: input.createdAt,
      };
    },
    listEventsByWave() {
      return { events: [], hasMore: false, nextBeforeId: null };
    },
    deleteTask(waveId, taskId) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.delete(taskId);
      return true;
    },
  };
}
