/**
 * @file 内置 React / TypeScript 高频代码片段扩展（builtin.react-snippets）。
 * @implementation 按需注册 VS Code 风格 React/TS 代码片段 CompletionItemProvider（支持 InsertAsSnippet 占位跳转），停用时完整 dispose。
 * @updated 2026-12-21T03:40:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { MonacoClientExtension } from './types';

interface SnippetDefinition {
  readonly prefix: string;
  readonly detail: string;
  readonly body: string;
}

const REACT_TS_SNIPPETS: readonly SnippetDefinition[] = [
  {
    prefix: 'rafce',
    detail: 'React Arrow Function Component Export',
    body: [
      'export function ${1:ComponentName}() {',
      '  return (',
      '    <div>',
      '      $0',
      '    </div>',
      '  );',
      '}',
    ].join('\n'),
  },
  {
    prefix: 'rfc',
    detail: 'React Function Component with Props',
    body: [
      'interface ${1:ComponentName}Props {',
      '  $2',
      '}',
      '',
      'export function ${1:ComponentName}({ $3 }: ${1:ComponentName}Props) {',
      '  return <div>$0</div>;',
      '}',
    ].join('\n'),
  },
  {
    prefix: 'usestate',
    detail: 'React useState Hook',
    body: 'const [${1:state}, set${1/(.*)/${1:/capitalize}/}] = useState(${2:initialValue});',
  },
  {
    prefix: 'useeffect',
    detail: 'React useEffect Hook',
    body: ['useEffect(() => {', '  $1', '  return () => {', '    $2', '  };', '}, [$3]);'].join(
      '\n',
    ),
  },
  {
    prefix: 'usememo',
    detail: 'React useMemo Hook',
    body: 'const ${1:memoized} = useMemo(() => {\n  return $2;\n}, [$3]);',
  },
  {
    prefix: 'usecallback',
    detail: 'React useCallback Hook',
    body: 'const ${1:callback} = useCallback(($2) => {\n  $3\n}, [$4]);',
  },
  {
    prefix: 'useref',
    detail: 'React useRef Hook',
    body: 'const ${1:ref} = useRef<${2:HTMLDivElement} | null>(null);',
  },
  {
    prefix: 'tsint',
    detail: 'TypeScript Readonly Interface',
    body: ['export interface ${1:Name} {', '  readonly ${2:id}: ${3:string};', '  $0', '}'].join(
      '\n',
    ),
  },
  {
    prefix: 'tryc',
    detail: 'Try / Catch Block',
    body: ['try {', '  $1', '} catch (error) {', '  $0', '}'].join('\n'),
  },
  {
    prefix: 'clg',
    detail: 'console.log(...)',
    body: 'console.log($1);',
  },
];

const LANGUAGES = ['typescript', 'javascript'] as const;

export const reactSnippetsExtension: MonacoClientExtension = {
  id: 'builtin.react-snippets',
  activate({ monaco }) {
    const disposables: Monaco.IDisposable[] = LANGUAGES.map((lang) =>
      monaco.languages.registerCompletionItemProvider(lang, {
        provideCompletionItems(model, position) {
          const word = model.getWordUntilPosition(position);
          const range: Monaco.IRange = {
            startLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endLineNumber: position.lineNumber,
            endColumn: word.endColumn,
          };
          const prefixLower = word.word.toLowerCase();
          const matched = prefixLower
            ? REACT_TS_SNIPPETS.filter((s) => s.prefix.startsWith(prefixLower))
            : REACT_TS_SNIPPETS;
          if (matched.length === 0) return null;
          return {
            suggestions: matched.map((snippet) => ({
              label: snippet.prefix,
              kind: monaco.languages.CompletionItemKind.Snippet,
              detail: snippet.detail,
              documentation: { value: `\`\`\`tsx\n${snippet.body}\n\`\`\`` },
              insertText: snippet.body,
              insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              range,
            })),
          };
        },
      }),
    );

    return {
      dispose() {
        for (const d of disposables) d.dispose();
      },
    };
  },
};
