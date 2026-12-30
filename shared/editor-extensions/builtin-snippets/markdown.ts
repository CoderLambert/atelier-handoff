/**
 * @file 内置 Markdown 只读基线片段包（表格、代码块、Frontmatter、Callout、Mermaid 与任务列表）。
 * @implementation 提供高频文档结构模板，支持 Tabstop 与枚举占位符，直接融入宿主 Snippet Studio 与代码工作台补全。
 * @updated 2026-12-30T08:15:00-08:00
 */
import type { SnippetPackFile } from '../snippet-schema.js';

export const BUILTIN_MARKDOWN_SNIPPET_PACK: SnippetPackFile = {
  schemaVersion: 2,
  id: 'markdown-snippets',
  name: 'Markdown Authoring Snippets',
  description:
    'Tables, fenced code blocks, YAML frontmatter, callouts, Mermaid diagrams, and task lists.',
  previewLanguage: 'markdown',
  languages: ['markdown', 'mdx'],
  tags: ['markdown', 'docs', 'writing'],
  enabled: true,
  snippets: [
    {
      id: 'markdown.table',
      prefix: ['mdtable', 'table'],
      detail: 'Markdown 3-Column Table',
      category: 'Structure',
      whenToUse: 'Insert a clean 3-column Markdown comparison or reference table.',
      tags: ['markdown', 'table'],
      description: '插入标准三列表格骨架，支持 Tab 依次填写表头与单元格。',
      body: [
        '| ${1:Column 1} | ${2:Column 2} | ${3:Column 3} |',
        '| --- | --- | --- |',
        '| ${4:Value 1} | ${5:Value 2} | ${6:Value 3} |$0',
      ],
      source: { origin: 'builtin' },
    },
    {
      id: 'markdown.code-fence',
      prefix: ['mdcode', 'fence'],
      detail: 'Markdown Fenced Code Block',
      category: 'Code',
      whenToUse: 'Insert a syntax-highlighted fenced code block with language selector.',
      tags: ['markdown', 'code'],
      description: '插入带语言标识选择器的围栏代码块。',
      body: ['```${1|ts,tsx,bash,json,python,sql,yaml,diff|}', '${2:// code}$0', '```'],
      source: { origin: 'builtin' },
    },
    {
      id: 'markdown.frontmatter',
      prefix: ['mdfm', 'frontmatter'],
      detail: 'YAML Frontmatter Block',
      category: 'Metadata',
      whenToUse: 'Add structured YAML frontmatter metadata at the top of a Markdown file.',
      tags: ['markdown', 'frontmatter', 'yaml'],
      description: '在文档顶部插入标准 YAML Frontmatter 元信息块。',
      body: [
        '---',
        'title: ${1:Document Title}',
        'description: ${2:Brief summary}',
        'tags: [${3:docs}]',
        '---',
        '',
        '$0',
      ],
      source: { origin: 'builtin' },
    },
    {
      id: 'markdown.callout',
      prefix: ['mdcallout', 'callout'],
      detail: 'GitHub / GFM Callout Block',
      category: 'Callout',
      whenToUse: 'Highlight an important note, tip, warning, or caution in documentation.',
      tags: ['markdown', 'callout', 'gfm'],
      description: '插入 GitHub 风格语义提示块（NOTE / TIP / IMPORTANT / WARNING / CAUTION）。',
      body: ['> [!${1|NOTE,TIP,IMPORTANT,WARNING,CAUTION|}]', '> ${2:Key callout message.}$0'],
      source: { origin: 'builtin' },
    },
    {
      id: 'markdown.mermaid',
      prefix: ['mdmermaid', 'mermaid'],
      detail: 'Mermaid Diagram Block',
      category: 'Diagram',
      whenToUse: 'Insert a Mermaid flowchart or sequence diagram block rendered live in preview.',
      tags: ['markdown', 'mermaid', 'diagram'],
      description: '插入可实时预览的 Mermaid 流程图代码块。',
      body: [
        '```mermaid',
        '${1|flowchart LR,flowchart TD,sequenceDiagram|}',
        '  ${2:A[Start] --> B[Done]}$0',
        '```',
      ],
      source: { origin: 'builtin' },
    },
    {
      id: 'markdown.checklist',
      prefix: ['mdtasks', 'checklist'],
      detail: 'Markdown Task Checklist',
      category: 'Lists',
      whenToUse: 'Insert a 3-item GFM task checklist.',
      tags: ['markdown', 'tasks', 'checklist'],
      description: '插入三项任务清单模板。',
      body: ['- [ ] ${1:First task}', '- [ ] ${2:Second task}', '- [ ] ${3:Third task}$0'],
      source: { origin: 'builtin' },
    },
  ],
};
