/**
 * @file 提供代码片段正文（TextMate Body）的真实 Monaco 语法高亮编辑器与占位符快捷插入工具栏。
 * @implementation 直接复用 CodeEditorMonaco（零手写伪高亮 textarea），并实时展示字符/行数配额计数。
 * @updated 2026-12-30T17:06:00+08:00
 */
import { lazy, Suspense } from 'react';
import { MAX_SNIPPET_BODY_CHARS, MAX_SNIPPET_BODY_LINES } from '@shared/editor-extensions';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

const CodeEditorMonaco = lazy(() => import('@components/code/code-editor-monaco'));

const PLACEHOLDER_TOKENS = [
  {
    id: 'tabstop',
    labelKey: 'snippetStudio.token.tabstopLabel',
    tipKey: 'snippetStudio.token.tabstopTip',
    insert: '${1:name}',
  },
  {
    id: 'capitalize',
    labelKey: 'snippetStudio.token.capitalizeLabel',
    tipKey: 'snippetStudio.token.capitalizeTip',
    insert: '${1/(.*)/${1:/capitalize}/}',
  },
  {
    id: 'choice',
    labelKey: 'snippetStudio.token.choiceLabel',
    tipKey: 'snippetStudio.token.choiceTip',
    insert: '${1|GET,POST,PUT|}',
  },
  {
    id: 'selected',
    labelKey: 'snippetStudio.token.selectedLabel',
    tipKey: 'snippetStudio.token.selectedTip',
    insert: '$TM_SELECTED_TEXT',
  },
  {
    id: 'finalCursor',
    labelKey: 'snippetStudio.token.finalCursorLabel',
    tipKey: 'snippetStudio.token.finalCursorTip',
    insert: '$0',
  },
  {
    id: 'escapeDollar',
    labelKey: 'snippetStudio.token.escapeDollarLabel',
    tipKey: 'snippetStudio.token.escapeDollarTip',
    insert: '\\$var',
  },
] as const;

export interface SnippetBodyEditorProps {
  readonly value: string;
  readonly language: string;
  readonly snippetKey: string;
  readonly readOnly: boolean;
  readonly onChange: (nextBody: string) => void;
}

export function SnippetBodyEditor({
  value,
  language,
  snippetKey,
  readOnly,
  onChange,
}: SnippetBodyEditorProps) {
  const { t } = useUiTranslation('workbench');
  const charCount = value.length;
  const lineCount = value.length === 0 ? 0 : value.split('\n').length;
  const overChars = charCount > MAX_SNIPPET_BODY_CHARS;
  const overLines = lineCount > MAX_SNIPPET_BODY_LINES;

  const handleInsertToken = (token: string) => {
    if (readOnly) return;
    onChange(`${value}${token}`);
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-1.5">
        <span className="text-xs font-medium text-foreground">{t('snippetStudio.field.body')}</span>
        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-1">
            {PLACEHOLDER_TOKENS.map((item) => (
              <AppTooltip key={item.id} content={t(item.tipKey)}>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-6 px-2 font-mono text-xs"
                  onClick={() => handleInsertToken(item.insert)}
                >
                  {t(item.labelKey)}
                </Button>
              </AppTooltip>
            ))}
          </div>
        ) : null}
      </div>

      <div className="h-56 w-full">
        <Suspense
          fallback={
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              {t('loading')}
            </div>
          }
        >
          <CodeEditorMonaco
            value={value}
            filePath={`snippet-studio://${snippetKey}.${language || 'txt'}`}
            language={language || 'plaintext'}
            readOnly={readOnly}
            minimap={false}
            wrapLines
            height="100%"
            onChange={onChange}
          />
        </Suspense>
      </div>

      <div className="flex items-center justify-between border-t border-border bg-muted/20 px-3 py-1 text-xs tabular-nums">
        <span className={overChars ? 'font-medium text-destructive' : 'text-muted-foreground'}>
          {t('snippetStudio.body.charsCount', {
            current: charCount,
            max: MAX_SNIPPET_BODY_CHARS,
          })}
        </span>
        <span className={overLines ? 'font-medium text-destructive' : 'text-muted-foreground'}>
          {t('snippetStudio.body.linesCount', {
            current: lineCount,
            max: MAX_SNIPPET_BODY_LINES,
          })}
        </span>
      </div>
    </div>
  );
}
