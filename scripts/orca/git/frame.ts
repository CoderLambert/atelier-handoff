/**
 * @file Orca Git Control frame API.
 * @implementation Routes the original panel's status, history and diff queries through project-scoped methods.
 * @updated 2027-01-01T02:34:55+08:00
 */
import { z } from 'zod';
import { installFrame } from '../frame-rpc.js';

const query = z.object({
  op: z.string(),
  repo: z.string(),
  args: z.record(z.string(), z.unknown()).default({}),
});
const blocked =
  'Atelier supports read-only status, history and diffs here. / 此面板仅支持查看状态、历史和差异。';
installFrame(({ call, signal: lifetime }) => {
  let locale = 'en';
  async function request(name: string, input: unknown, signal: AbortSignal) {
    const rpc = (method: string, params?: unknown) => call(method, params, signal);
    switch (name) {
      case 'ui.language':
        return {};
      case 'ui.changesDiffInTab': {
        const result = z
          .object({ settings: z.object({ openChangesDiffInTab: z.boolean() }) })
          .parse(await rpc('host.call', { method: 'settings.get', input: {} }));
        return { on: result.settings.openChangesDiffInTab };
      }
      case 'repo.resolve':
        return rpc(name);
      case 'repo.inside':
        return { isRepo: true, children: [] };
      case 'repo.task':
      case 'mr.branch':
      case 'ui.pending':
        return null;
      case 'git':
        break;
      default:
        throw new Error(blocked);
    }
    const { op, repo, args } = query.parse(input);
    switch (op) {
      case 'status':
        return rpc('git.status', { repo });
      case 'refs': {
        const { branch, oid } = z
          .object({ branch: z.string(), oid: z.string().nullable() })
          .parse(await rpc('git.status', { repo }));
        return {
          local: branch && oid ? [{ branch, name: branch, hash: oid, current: true }] : [],
          remote: [],
          tags: [],
        };
      }
      case 'log':
        if (args.ref || args.search) throw new Error(blocked);
        return rpc('git.log', { repo, limit: args.limit, skip: args.skip, file: args.file });
      case 'diff':
        if (args.staged || args.untracked)
          throw new Error(
            'Only tracked working-tree diffs are available / 仅支持已跟踪文件的工作区差异',
          );
        return rpc('git.diff', { repo, file: args.file });
      case 'commitShow':
      case 'commitFileDiff':
        return rpc('git.commitDiff', { repo, hash: args.hash, file: args.file });
      default:
        throw new Error(blocked);
    }
  }
  // The original panel includes write, forge and network actions. Keep its two supported views
  // and file/commit navigation; the worker independently enforces the read-only method set.
  document.addEventListener(
    'DOMContentLoaded',
    async () => {
      const style = document.createElement('style');
      style.textContent = `
    #tabs > .tab:nth-child(n+3), #toolbar > :not([data-op="refresh"]),
    #branchLine > :not(.branch-chip), #repoCaret, .branch-chip svg:last-child,
    .commit-box, .hover-actions, .section-head .actions > :not(.view-toggle),
    .history-bar > :not(:last-child), .empty-actions, .hunk-btn, .dv-open-slot,
    .commit-detail .actions-wrap, .sheet-head > :not(.sheet-title,.sheet-close,.sheet-back) {display:none!important}
    .dv-path[data-open] {pointer-events:none;text-decoration:none;cursor:default}
    #repoBtn, #branchLine .branch-chip {cursor:default}
    .atelier-read-only {color:var(--t2);font-size:12px;margin:4px 0 0;line-height:1.4}
  `;
      document.head.append(style);
      const header = document.querySelector('header');
      const notice = document.createElement('p');
      notice.className = 'atelier-read-only';
      notice.textContent = noticeText(locale);
      header?.append(notice);
      for (const id of ['repoBtn', 'branchLine']) {
        const element = document.getElementById(id);
        if (element) element.inert = true;
      }
      document.addEventListener(
        'contextmenu',
        (event) => {
          if (event.target instanceof Element && event.target.closest('.commit-row, .item')) {
            event.preventDefault();
            event.stopImmediatePropagation();
          }
        },
        { capture: true, signal: lifetime },
      );
    },
    { once: true, signal: lifetime },
  );

  function noticeText(tag: string) {
    return tag.startsWith('zh')
      ? '只读 · 点击文件查看工作区差异，或从历史中选择提交。'
      : 'Read only · Select a file for its working-tree diff or a commit in History.';
  }
  return {
    request,
    storage: {
      prefix: 'gitx.',
      initial: (tag: string) => ({
        'gitx.lang': tag.startsWith('zh') ? 'zh-CN' : tag.split('-')[0] || 'en',
      }),
    },
    environmentChanged(env) {
      locale = env.locale;
      const notice = document.querySelector('.atelier-read-only');
      if (notice) notice.textContent = noticeText(locale);
    },
  };
});
