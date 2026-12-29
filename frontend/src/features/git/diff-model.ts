/**
 * @file 准备用于显示的 Git 补丁、行号和分栏数据。
 * @implementation 复用 jsdiff 解析分块并计算行号，配对前后变更行，为超大/合并原始补丁保留文件路径与删除标记。
 * @updated 2026-12-28T16:46:00-08:00
 */
import { parsePatch, type StructuredPatch, type StructuredPatchHunk } from 'diff';

export type GitDiffLine = {
  kind: 'added' | 'removed' | 'context';
  oldLine: number | null;
  newLine: number | null;
  text: string;
  noFinalNewline?: boolean;
};

export type GitDiffHunk = { header: string; lines: GitDiffLine[] };

export type PatchFile = { deleted?: boolean } & (
  | {
      kind: 'text';
      path: string | undefined;
      hunks: GitDiffHunk[];
      metadata: string[];
      added: number;
      removed: number;
    }
  | {
      kind: 'raw';
      path: string | undefined;
      text: string;
      binary: boolean;
    }
);

/** 单个文件最多渲染行数（超出降为 raw）。已按文件折叠，大文件不再影响后续文件高亮。 */
const maxLinesPerFile = 8000;
/** 单次 patch 渲染行数总上限，防止超大提交（如数十个大文件）一次性塞入 DOM。 */
const maxTotalLines = 80_000;
/** 原始补丁回退时仅解析头部元数据，避免大文件正文触发重型解析。 */
const maxHeaderBytes = 8192;

function filename(patch: StructuredPatch) {
  const name = patch.newFileName === '/dev/null' ? patch.oldFileName : patch.newFileName;
  return patch.isGit ? name?.replace(/^[ab]\//, '') : name;
}

function decodePatchPathToken(token: string): string | undefined {
  try {
    const [parsed] = parsePatch(`--- ${token}\n+++ ${token}\n`);
    return parsed?.newFileName || undefined;
  } catch {
    return token.trim() || undefined;
  }
}

function extractSectionHeaderMeta(text: string): { path?: string; deleted?: boolean } {
  const hunkIndex = text.search(/^@@/mu);
  const header = (hunkIndex === -1 ? text : text.slice(0, hunkIndex)).slice(0, maxHeaderBytes);
  const deleted = /^deleted file mode /mu.test(header) || /^\+\+\+ \/dev\/null$/mu.test(header);
  const combinedMatch = /^diff --(?:cc|combined) (.+)$/mu.exec(header);
  if (combinedMatch?.[1]) {
    const path = decodePatchPathToken(combinedMatch[1].trim());
    if (path) {
      return { path, ...(deleted ? { deleted: true } : {}) };
    }
  }
  try {
    const files = parsePatch(header);
    if (files.length === 1 && files[0]) {
      const path = filename(files[0]);
      if (path) {
        return {
          path,
          ...(deleted || files[0].newFileName === '/dev/null' ? { deleted: true } : {}),
        };
      }
    }
  } catch {
    // 头部解析失败时仅保留已识别的删除标记。
  }
  return deleted ? { deleted: true } : {};
}

function numberLines(hunk: StructuredPatchHunk) {
  const lines: GitDiffLine[] = [];
  let oldLine = hunk.oldStart;
  let newLine = hunk.newStart;
  for (const raw of hunk.lines) {
    if (raw.startsWith('\\')) {
      const previous = lines.at(-1);
      if (previous) previous.noFinalNewline = true;
      continue;
    }
    const kind = raw[0] === '+' ? 'added' : raw[0] === '-' ? 'removed' : 'context';
    lines.push({
      kind,
      oldLine: kind === 'added' ? null : oldLine++,
      newLine: kind === 'removed' ? null : newLine++,
      text: raw.slice(1),
    });
  }
  return lines;
}

export function splitDiffRows(lines: GitDiffLine[]) {
  const rows: { before?: GitDiffLine; after?: GitDiffLine }[] = [];
  let before: GitDiffLine[] = [];
  let after: GitDiffLine[] = [];
  const flush = () => {
    for (let index = 0; index < Math.max(before.length, after.length); index++)
      rows.push({ before: before[index], after: after[index] });
    before = [];
    after = [];
  };
  for (const line of lines) {
    if (line.kind === 'removed') before.push(line);
    else if (line.kind === 'added') after.push(line);
    else {
      flush();
      rows.push({ before: line, after: line });
    }
  }
  flush();
  return rows;
}

export function describeGitPatch(patch: string, selectedPath: string | undefined): PatchFile[] {
  const sections = patch.split(/(?<=\n)(?=diff --(?:git|cc|combined) )/u);
  if (sections.length > 120)
    return [{ kind: 'raw', path: selectedPath, text: patch, binary: false }];
  let remainingTotalLines = maxTotalLines;
  return sections.map((text) => {
    const binary = /^(?:Binary files |GIT binary patch)/mu.test(text);
    const makeFallback = (): PatchFile => {
      const headerMeta = extractSectionHeaderMeta(text);
      return {
        kind: 'raw',
        path: (sections.length === 1 ? selectedPath : undefined) ?? headerMeta.path,
        text,
        binary,
        ...(headerMeta.deleted ? { deleted: true } : {}),
      };
    };
    if (remainingTotalLines <= 0 || text.length > 512_000 || /^diff --(?:cc|combined) /u.test(text))
      return makeFallback();
    let parsed: StructuredPatch | undefined;
    try {
      const files = parsePatch(text);
      if (files.length !== 1) return makeFallback();
      [parsed] = files;
    } catch {
      return makeFallback();
    }
    if (!parsed) return makeFallback();
    const path = (sections.length === 1 ? selectedPath : undefined) ?? filename(parsed);
    const version =
      parsed.newFileName === '/dev/null' || /^deleted file mode /mu.test(text)
        ? { deleted: true }
        : {};
    const lines = parsed.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
    // 单文件超过 maxLinesPerFile 或累计超 maxTotalLines 才降级 raw；
    // 不让大文件吃掉后续文件的渲染配额。
    if (binary || !lines || lines > maxLinesPerFile || lines > remainingTotalLines)
      return { kind: 'raw', path, text, binary, ...version };
    const headers = [...text.matchAll(/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@.*$/gmu)];
    if (headers.length !== parsed.hunks.length)
      return { kind: 'raw', path, text, binary, ...version };
    const metadata = text
      .slice(0, headers[0]?.index)
      .split('\n')
      .filter((line) =>
        /^(?:(?:old|new) mode |(?:rename|copy) (?:from|to) |(?:dis)?similarity index )/u.test(line),
      );
    remainingTotalLines -= lines;
    let added = 0;
    let removed = 0;
    const hunks = parsed.hunks.map((hunk, index) => {
      const rows = numberLines(hunk);
      for (const row of rows) {
        if (row.kind === 'added') added++;
        if (row.kind === 'removed') removed++;
      }
      return { header: headers[index]?.[0] ?? '', lines: rows };
    });
    return { kind: 'text', path, metadata, hunks, added, removed, ...version };
  });
}
