/**
 * @file 声明桌面端 Git 操作域（23 条通道）的 Typed RPC 契约。
 * @implementation 复用 shared/desktop-git.ts 既有通道与返回结构，为所有入参补齐严格 Zod schema，彻底消除主进程手写参数解析与类型断言；git.status 对非仓库目录返回 null。
 * @updated 2026-12-14T17:30:00+08:00
 */
import { z } from 'zod';
import {
  desktopGitChannels,
  gitCommitStatsSchema,
  gitDeleteRemoteBranchRequestSchema,
  gitMergeRequestSchema,
  gitMergeResultSchema,
  gitOpResultSchema,
  gitRepoStatusSchema,
  gitResetModeSchema,
  gitStashItemSchema,
} from '../desktop/git.js';
import { defineRpcProcedure } from './types.js';

const gitCwdSchema = z.strictObject({
  cwd: z.string().min(1),
});

const gitCwdHashSchema = z.strictObject({
  cwd: z.string().min(1),
  hash: z.string().min(1),
});

const gitFetchInputSchema = z.strictObject({
  cwd: z.string().min(1),
  remote: z.string().optional(),
  prune: z.boolean().optional(),
});

const gitPullInputSchema = z.strictObject({
  cwd: z.string().min(1),
  rebase: z.boolean().optional(),
  autoStash: z.boolean().optional(),
});

const gitPushInputSchema = z.strictObject({
  cwd: z.string().min(1),
  setUpstream: z.boolean().optional(),
  forceWithLease: z.boolean().optional(),
  remote: z.string().optional(),
  branch: z.string().optional(),
});

const gitCreateBranchInputSchema = z.strictObject({
  cwd: z.string().min(1),
  name: z.string().min(1),
  startPoint: z.string().optional(),
});

const gitCheckoutBranchInputSchema = z.strictObject({
  cwd: z.string().min(1),
  name: z.string().min(1),
  autoStash: z.boolean().optional(),
  startPoint: z.string().min(1).optional(),
});

const gitRenameBranchInputSchema = z.strictObject({
  cwd: z.string().min(1),
  oldName: z.string().min(1),
  newName: z.string().min(1),
});

const gitDeleteBranchInputSchema = z.strictObject({
  cwd: z.string().min(1),
  name: z.string().min(1),
  force: z.boolean().optional(),
});

const gitResetInputSchema = z.strictObject({
  cwd: z.string().min(1),
  hash: z.string().min(1),
  mode: gitResetModeSchema,
});

const gitCommitInputSchema = z.strictObject({
  cwd: z.string().min(1),
  message: z.string().min(1),
  stageAll: z.boolean().optional(),
});

const gitStashPushInputSchema = z.strictObject({
  cwd: z.string().min(1),
  message: z.string().optional(),
});

const gitStashIndexInputSchema = z.strictObject({
  cwd: z.string().min(1),
  index: z.number().int().nonnegative().optional(),
});

const gitStashListResultSchema = z.array(gitStashItemSchema);

export const gitRpcContract = {
  'git.status': defineRpcProcedure({
    channel: desktopGitChannels.status,
    input: gitCwdSchema,
    output: gitRepoStatusSchema.nullable(),
  }),
  'git.commitStats': defineRpcProcedure({
    channel: desktopGitChannels.commitStats,
    input: gitCwdHashSchema,
    output: gitCommitStatsSchema,
  }),
  'git.fetch': defineRpcProcedure({
    channel: desktopGitChannels.fetch,
    input: gitFetchInputSchema,
    output: gitOpResultSchema,
  }),
  'git.pull': defineRpcProcedure({
    channel: desktopGitChannels.pull,
    input: gitPullInputSchema,
    output: gitOpResultSchema,
  }),
  'git.push': defineRpcProcedure({
    channel: desktopGitChannels.push,
    input: gitPushInputSchema,
    output: gitOpResultSchema,
  }),
  'git.createBranch': defineRpcProcedure({
    channel: desktopGitChannels.createBranch,
    input: gitCreateBranchInputSchema,
    output: gitOpResultSchema,
  }),
  'git.checkoutBranch': defineRpcProcedure({
    channel: desktopGitChannels.checkoutBranch,
    input: gitCheckoutBranchInputSchema,
    output: gitOpResultSchema,
  }),
  'git.renameBranch': defineRpcProcedure({
    channel: desktopGitChannels.renameBranch,
    input: gitRenameBranchInputSchema,
    output: gitOpResultSchema,
  }),
  'git.deleteBranch': defineRpcProcedure({
    channel: desktopGitChannels.deleteBranch,
    input: gitDeleteBranchInputSchema,
    output: gitOpResultSchema,
  }),
  'git.deleteRemoteBranch': defineRpcProcedure({
    channel: desktopGitChannels.deleteRemoteBranch,
    input: gitDeleteRemoteBranchRequestSchema,
    output: gitOpResultSchema,
  }),
  'git.mergeBranch': defineRpcProcedure({
    channel: desktopGitChannels.mergeBranch,
    input: gitMergeRequestSchema,
    output: gitMergeResultSchema,
  }),
  'git.reset': defineRpcProcedure({
    channel: desktopGitChannels.reset,
    input: gitResetInputSchema,
    output: gitOpResultSchema,
  }),
  'git.revert': defineRpcProcedure({
    channel: desktopGitChannels.revert,
    input: gitCwdHashSchema,
    output: gitOpResultSchema,
  }),
  'git.cherryPick': defineRpcProcedure({
    channel: desktopGitChannels.cherryPick,
    input: gitCwdHashSchema,
    output: gitOpResultSchema,
  }),
  'git.commit': defineRpcProcedure({
    channel: desktopGitChannels.commit,
    input: gitCommitInputSchema,
    output: gitOpResultSchema,
  }),
  'git.amendCommit': defineRpcProcedure({
    channel: desktopGitChannels.amendCommit,
    input: gitCommitInputSchema,
    output: gitOpResultSchema,
  }),
  'git.stashList': defineRpcProcedure({
    channel: desktopGitChannels.stashList,
    input: gitCwdSchema,
    output: gitStashListResultSchema,
  }),
  'git.stashPush': defineRpcProcedure({
    channel: desktopGitChannels.stashPush,
    input: gitStashPushInputSchema,
    output: gitOpResultSchema,
  }),
  'git.stashPop': defineRpcProcedure({
    channel: desktopGitChannels.stashPop,
    input: gitStashIndexInputSchema,
    output: gitOpResultSchema,
  }),
  'git.stashApply': defineRpcProcedure({
    channel: desktopGitChannels.stashApply,
    input: gitStashIndexInputSchema,
    output: gitOpResultSchema,
  }),
  'git.stashDrop': defineRpcProcedure({
    channel: desktopGitChannels.stashDrop,
    input: gitStashIndexInputSchema,
    output: gitOpResultSchema,
  }),
  'git.continueOp': defineRpcProcedure({
    channel: desktopGitChannels.continueOp,
    input: gitCwdSchema,
    output: gitOpResultSchema,
  }),
  'git.abortOp': defineRpcProcedure({
    channel: desktopGitChannels.abortOp,
    input: gitCwdSchema,
    output: gitOpResultSchema,
  }),
} as const;

export type GitRpcContract = typeof gitRpcContract;
