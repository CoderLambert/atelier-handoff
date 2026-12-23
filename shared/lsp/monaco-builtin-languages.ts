/**
 * @file 映射 monaco-editor@0.58.0 已内置打包但未列入静态 LANGUAGE_DESCRIPTORS 的 Monarch 语言（Level 2）。
 * @implementation 零外部依赖纯声明表，唤醒 Monaco 内置 80+ 语言的后缀/文件名识别，0 新增 Vite 构建 chunk。
 * @updated 2026-12-22T20:30:00-08:00
 */

export interface MonacoBuiltinLanguageEntry {
  readonly id: string;
  readonly extensions: readonly string[];
  readonly filenames?: readonly string[];
  readonly aliases?: readonly string[];
}

export const MONACO_BUILTIN_LANGUAGES: readonly MonacoBuiltinLanguageEntry[] = [
  { id: 'abap', extensions: ['.abap'] },
  { id: 'aes', extensions: ['.aes'] },
  { id: 'apex', extensions: ['.cls'] },
  { id: 'azcli', extensions: ['.azcli'] },
  { id: 'bat', extensions: ['.bat', '.cmd'], aliases: ['batch'] },
  { id: 'bicep', extensions: ['.bicep'] },
  { id: 'cameligo', extensions: ['.mligo'] },
  { id: 'clojure', extensions: ['.clj', '.cljs', '.cljc', '.edn'] },
  { id: 'coffeescript', extensions: ['.coffee'], aliases: ['coffee'] },
  { id: 'csharp', extensions: ['.cs', '.csx', '.cake'], aliases: ['cs', 'c#'] },
  { id: 'csp', extensions: ['.csp'] },
  { id: 'cypher', extensions: ['.cypher', '.cyp'] },
  { id: 'dart', extensions: ['.dart'] },
  { id: 'ecl', extensions: ['.ecl'] },
  { id: 'elixir', extensions: ['.ex', '.exs'] },
  { id: 'flow9', extensions: ['.flow'] },
  { id: 'freemarker2', extensions: ['.ftl', '.ftlh', '.ftlx'] },
  { id: 'fsharp', extensions: ['.fs', '.fsi', '.fsx', '.fsscript'], aliases: ['fs', 'f#'] },
  { id: 'graphql', extensions: ['.graphql', '.gql'] },
  { id: 'handlebars', extensions: ['.handlebars', '.hbs'] },
  { id: 'hcl', extensions: ['.tf', '.tfvars', '.hcl'], aliases: ['terraform'] },
  { id: 'julia', extensions: ['.jl'] },
  { id: 'lexon', extensions: ['.lex'] },
  { id: 'liquid', extensions: ['.liquid'] },
  { id: 'm3', extensions: ['.m3', '.i3', '.mg', '.ig'] },
  { id: 'mdx', extensions: ['.mdx'] },
  { id: 'mips', extensions: ['.s'] },
  { id: 'msdax', extensions: ['.dax', '.msdax'] },
  { id: 'objective-c', extensions: ['.m', '.mm'], aliases: ['objc'] },
  { id: 'pascal', extensions: ['.pas', '.p'] },
  { id: 'pascaligo', extensions: ['.ligo'] },
  { id: 'perl', extensions: ['.pl', '.pm'] },
  { id: 'php', extensions: ['.php', '.php4', '.php5', '.phtml', '.ctp'] },
  { id: 'pla', extensions: ['.pla'] },
  { id: 'postiats', extensions: ['.dats', '.sats', '.hats'] },
  { id: 'powerquery', extensions: ['.pq', '.pqm'] },
  { id: 'powershell', extensions: ['.ps1', '.psm1', '.psd1'], aliases: ['pwsh', 'ps1'] },
  { id: 'proto', extensions: ['.proto'], aliases: ['protobuf'] },
  { id: 'pug', extensions: ['.jade', '.pug'] },
  { id: 'qsharp', extensions: ['.qs'] },
  { id: 'r', extensions: ['.r', '.rhistory', '.rmd', '.rprofile', '.rt'] },
  { id: 'razor', extensions: ['.cshtml'] },
  { id: 'redis', extensions: ['.redis'] },
  { id: 'restructuredtext', extensions: ['.rst'], aliases: ['rst'] },
  {
    id: 'ruby',
    extensions: ['.rb', '.rbx', '.rjs', '.gemspec'],
    filenames: ['Gemfile', 'Rakefile', 'Guardfile', 'Podfile', 'Vagrantfile', 'Fastfile'],
    aliases: ['rb'],
  },
  { id: 'sb', extensions: ['.sb'] },
  { id: 'scala', extensions: ['.scala', '.sc', '.sbt'] },
  { id: 'scheme', extensions: ['.scm', '.ss', '.sch', '.rkt'] },
  { id: 'sol', extensions: ['.sol'], aliases: ['solidity'] },
  { id: 'sparql', extensions: ['.rq'] },
  { id: 'sql', extensions: ['.sql'] },
  { id: 'st', extensions: ['.st', '.iecst', '.iecplc'] },
  { id: 'swift', extensions: ['.swift'] },
  { id: 'systemverilog', extensions: ['.sv', '.svh'], aliases: ['sv'] },
  { id: 'tcl', extensions: ['.tcl'] },
  { id: 'twig', extensions: ['.twig'] },
  { id: 'typespec', extensions: ['.tsp'] },
  { id: 'vb', extensions: ['.vb'] },
  { id: 'wgsl', extensions: ['.wgsl'] },
  {
    id: 'xml',
    extensions: [
      '.xml',
      '.xsd',
      '.dtd',
      '.ascx',
      '.csproj',
      '.plist',
      '.props',
      '.targets',
      '.wxi',
      '.wxl',
      '.wxs',
      '.xaml',
      '.svg',
      '.svgz',
      '.opf',
      '.xslt',
      '.xsl',
    ],
  },
] as const;

export const MONACO_BUILTIN_LANGUAGE_IDS: readonly string[] = MONACO_BUILTIN_LANGUAGES.map(
  (entry) => entry.id,
);

const BUILTIN_EXT_TO_ID = new Map<string, string>();
const BUILTIN_FILENAME_TO_ID = new Map<string, string>();
const BUILTIN_ALIAS_TO_ID = new Map<string, string>();

for (const entry of MONACO_BUILTIN_LANGUAGES) {
  BUILTIN_ALIAS_TO_ID.set(entry.id.toLowerCase(), entry.id);
  for (const alias of entry.aliases ?? []) {
    const key = alias.toLowerCase();
    if (!BUILTIN_ALIAS_TO_ID.has(key)) BUILTIN_ALIAS_TO_ID.set(key, entry.id);
  }
  for (const ext of entry.extensions) {
    const key = ext.toLowerCase();
    if (!BUILTIN_EXT_TO_ID.has(key)) BUILTIN_EXT_TO_ID.set(key, entry.id);
  }
  for (const fn of entry.filenames ?? []) {
    const key = fn.toLowerCase();
    if (!BUILTIN_FILENAME_TO_ID.has(key)) BUILTIN_FILENAME_TO_ID.set(key, entry.id);
  }
}

export function resolveMonacoBuiltinAlias(language: string): string | null {
  return BUILTIN_ALIAS_TO_ID.get(language.trim().toLowerCase()) ?? null;
}

export function resolveMonacoBuiltinLanguageId(basename: string): string | null {
  const lower = basename.trim().toLowerCase();
  if (!lower) return null;
  const byFilename = BUILTIN_FILENAME_TO_ID.get(lower);
  if (byFilename) return byFilename;
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx > 0) {
    return BUILTIN_EXT_TO_ID.get(lower.slice(dotIdx)) ?? null;
  }
  return null;
}
