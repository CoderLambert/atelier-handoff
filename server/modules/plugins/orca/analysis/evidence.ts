/**
 * @file Normalizes Orca requirements and computes conservative coverage.
 * @implementation Keeps one source location per method and bases support on maintained runtime capabilities.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { orcaCapabilities } from '#shared/plugins/orca-catalog.js';
import type { OrcaEditorKind } from '#shared/plugins/orca-editors.js';
import type { OrcaAnalysis } from '#shared/plugins/orca-analysis.js';
type Requirement = OrcaAnalysis['requirements'][number];
const publicMethods = new Set<string>(Object.values(orcaCapabilities).flatMap((c) => [...c.host]));
const readGit = new Set(['status', 'log', 'refs', 'diff', 'commitShow', 'commitFileDiff']);
const scriptRequests = new Set<string>(orcaCapabilities.scripts.bridge);
export class Evidence {
  readonly entries = new Map<string, Requirement>();
  readonly warnings = new Set<string>();
  constructor(
    readonly id: string,
    readonly reviewedEditor?: OrcaEditorKind,
  ) {}
  add(method: string, status: Requirement['status'], file: string, line: number) {
    if (this.entries.size >= 1024 && !this.entries.has(method)) {
      this.warnings.add('scan_limit');
      return;
    }
    const old = this.entries.get(method);
    const rank = { covered: 0, conditional: 1, review: 2, missing: 3 };
    if (!old || rank[status] > rank[old.status])
      this.entries.set(method, { method, status, file, line });
  }
  uncertain(code: string, file: string, line: number, method: string) {
    this.warnings.add(code);
    this.add(method, 'review', file, line);
  }
  orca(
    api: string,
    arg: string | undefined,
    op: string | undefined,
    file: string,
    line: number,
    partialDiff: boolean,
  ) {
    if (this.reviewedEditor && api === 'files.saveAs') {
      this.add(api, 'conditional', file, line);
      return;
    }
    if (api === 'host.call' || api === 'plugin.request' || api === 'host.has') {
      if (!arg) {
        this.uncertain('dynamic_method', file, line, api + ':*');
        return;
      }
      if (api === 'host.has') {
        this.add('host.has', 'covered', file, line);
        return;
      }
      if (api === 'host.call') {
        if (this.reviewedEditor && arg === 'files.saveAs') {
          this.add(arg, 'conditional', file, line);
          return;
        }
        this.add(arg, publicMethods.has(arg) ? 'covered' : 'missing', file, line);
        return;
      }
      if (arg === 'git') {
        if (!op) {
          this.uncertain('dynamic_method', file, line, 'plugin.request:git.*');
          return;
        }
        const status = readGit.has(op)
          ? this.id === 'git-control' && !partialDiff
            ? 'covered'
            : 'review'
          : 'missing';
        this.add('plugin.request:git.' + op, status, file, line);
      } else {
        const matched =
          (this.id === 'workspace-script-runner' && scriptRequests.has(arg)) ||
          (this.id === 'git-control' && arg === 'repo.resolve');
        this.add('plugin.request:' + arg, matched ? 'covered' : 'review', file, line);
      }
      this.warnings.add('adapter_limited');
      return;
    }
    if (
      api === 'on' ||
      api === 'plugin.on' ||
      api === 'settings.onDidChange' ||
      api === 'document.onDidChange'
    ) {
      const supported =
        api === 'on'
          ? Boolean(this.reviewedEditor && arg === 'editor.flush') ||
            ['workspace.changed', 'theme', 'locale', 'settings.changed'].includes(arg ?? '')
          : api === 'plugin.on'
            ? this.id === 'workspace-script-runner' && arg === 'runner.changed'
            : true;
      this.add(
        api + (api === 'on' || api === 'plugin.on' ? ':' + (arg ?? '*') : ''),
        supported ? 'covered' : 'review',
        file,
        line,
      );
      if ((api === 'on' || api === 'plugin.on') && !arg) this.warnings.add('dynamic_method');
      return;
    }
    if (api === 'settings.get' || api === 'storage.get' || api === 'storage.set') {
      // Worker convenience functions have a different argument contract from host.call.
      // Their underlying scoped operation is available, but the worker needs adaptation.
      this.add('worker.' + api, 'review', file, line);
      this.warnings.add('adapter_limited');
      return;
    }
    if (api === 'document.session') {
      this.add(api, 'covered', file, line);
      if (!this.reviewedEditor) this.warnings.add('adapter_limited');
      return;
    }
    if (api === '*' || api.endsWith('.*')) {
      this.uncertain('dynamic_method', file, line, api);
      return;
    }
    this.add(api, 'missing', file, line);
  }
}
