/**
 * @file Downloads the original publishable files of reviewed official Orca editors.
 * @implementation Uses immutable raw URLs, bounded reads and an independent SHA-256 lock per distributed file.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { createHash } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import { reviewedOrcaEditors, type OrcaEditorKind } from '#shared/plugins/orca-editors.js';
import type { GithubRead } from './github-read.js';

const releases: Record<OrcaEditorKind, Record<string, readonly [number, string]>> = {
  'sqlite-browser': {
    LICENSE: [1070, 'ff1b611f80580d49f4b97e93a97b24eb050b0671b26b8afe16341fab699112f3'],
    'THIRD_PARTY_NOTICES.txt': [
      14487,
      'e8ea18b8edacb8cbd5897d1c552c962debff07daf8a3a742303dae9022ac3465',
    ],
    'editor/assets/editor-T5XXN4BM.js': [
      33321,
      'eea91ddd0226446ad0167fd06d877964e2cdda34b1c109725336dafb8313f659',
    ],
    'editor/assets/sql-wasm.wasm': [
      685235,
      '0dfeecda2070b36da0cd4f6afa250af9453de528a983770f85b13d5d6b667572',
    ],
    'editor/assets/sqlite-worker-LFIHFUN6.js': [
      53301,
      '4ee977cf3bf69f08f51788b946d08f741cf43d55aaea93fbdf9244d2e23d7792',
    ],
    'editor/index.html': [
      12836,
      '6bc5f23f70acc17c4b685efee94a52fb2e8b49278b112922aabd196854a5988c',
    ],
    'orca-plugin.json': [1505, '8514ee01018a142919c1dac9fc53ecbbf2cb21bfa913b36dd6c40cd50870935a'],
  },
  'image-markup': {
    LICENSE: [1070, 'ff1b611f80580d49f4b97e93a97b24eb050b0671b26b8afe16341fab699112f3'],
    'editor/index.html': [
      51910,
      '18c90a22ec70d03965828af74c22833225b8c903da71fe600f9fdf7d1d663f92',
    ],
    'orca-plugin.json': [1132, 'cb8e68e410fd76872181b0a6da1da44f333b0aeec153c85106958ac0b1ed8866'],
  },
  spreadsheet: {
    LICENSE: [1070, 'ff1b611f80580d49f4b97e93a97b24eb050b0671b26b8afe16341fab699112f3'],
    'THIRD_PARTY_NOTICES.txt': [
      12640,
      '7af61c4ab10bcedba9c4060f998bf71ae1b327214d5634fab606bac8544b5f3a',
    ],
    'editor/index.html': [
      473572,
      'a0220d91327bfd235d7786fc514b76b7aa7dea5c58583e9200841e8b2ecaa6b4',
    ],
    'orca-plugin.json': [1814, 'e98fe33bbd445aa4117c9fb204fd36bd287bd902af030be032adff27f7b4a611'],
  },
};

export function assertEditorAsset(kind: OrcaEditorKind, path: string, bytes: Buffer) {
  const lock = Object.hasOwn(releases[kind], path) ? releases[kind][path] : undefined;
  if (
    !lock ||
    bytes.length !== lock[0] ||
    createHash('sha256').update(bytes).digest('hex') !== lock[1]
  )
    throw new AppError(
      'ORCA_SOURCE_CHANGED',
      'Reviewed Orca asset verification failed: ' + path,
      409,
    );
}
export async function fetchReviewedEditor(url: string, read: GithubRead, signal: AbortSignal) {
  const editor = reviewedOrcaEditors.find((item) => item.url === url);
  if (!editor) return undefined;
  const subdir = 'plugins/' + editor.kind;
  const base =
    'https://raw.githubusercontent.com/stablyai/orca-plugins/' + editor.commit + '/' + subdir + '/';
  const files = new Map(
    await Promise.all(
      Object.entries(releases[editor.kind]).map(async ([path, lock]) => {
        const bytes = await read(base + path, lock[0], signal);
        assertEditorAsset(editor.kind, path, bytes);
        return [path, bytes] as const;
      }),
    ),
  );
  return {
    url,
    files,
    commit: editor.commit,
    editor,
    warnings: [] as string[],
    source: {
      kind: 'github' as const,
      orca: true as const,
      owner: 'stablyai',
      repo: 'orca-plugins',
      subdir,
      ref: editor.commit,
      commitSha: editor.commit,
    },
  };
}
