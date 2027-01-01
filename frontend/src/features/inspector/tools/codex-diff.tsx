/**
 * @file 按文件展示 Codex 已记录的统一差异。
 * @implementation 仅解析完整且有界的工具回执，复用共享 DiffBlock，始终保留未变换的原文。
 * @updated 2027-01-01T20:20:25+08:00
 */
import { useMemo, type ReactNode } from 'react';
import { parsePatch, formatPatch } from 'diff';
import { DiffBlock } from '@components/code/diff-block';
import { useUiTranslation } from '@/i18n';

function filesFromReceipt(text: string) {
  // Limit the entire disclosure, not just each individual DiffBlock.
  if (/\n…(?:\r?\n)?$/u.test(text) || text.length > 128000 || text.split('\n', 2401).length > 2400)
    return;
  try {
    const files = parsePatch(text);
    if (!files.length || files.length > 64 || files.some((file) => !file.hunks.length)) return;
    return files.map((file) => ({
      path: file.newFileName === '/dev/null' ? file.oldFileName : file.newFileName,
      diff: formatPatch(file),
    }));
  } catch {
    // The CLI can also report an error, a partial patch or a non-text file.
    return;
  }
}

export function CodexDiff({ text, children }: { text: string; children: ReactNode }) {
  const { t } = useUiTranslation('inspector');
  const files = useMemo(() => filesFromReceipt(text), [text]);
  if (!files) return children;
  return (
    <>
      <div className="grid min-w-0 max-h-96 gap-2 overflow-auto">
        {files.map(({ path, diff }, index) => (
          <DiffBlock key={index} filePath={path} diff={diff} />
        ))}
      </div>
      <details className="tool-detail__raw">
        <summary data-preserve-scroll>{t('tool.rawReceipt')}</summary>
        {children}
      </details>
    </>
  );
}
