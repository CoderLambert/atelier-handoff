/**
 * @file 为主对话与手动入口生成 Claude Code 原生子代理草稿，不执行或保存。
 * @implementation 复用凭据检查、原生解析器与四源冲突检查；区分可复制草稿和可人工确认的新建白名单。
 * @updated 2027-01-02T01:28:00+08:00
 */
import { stringify } from 'yaml';
import type { z } from 'zod';
import type { AgentCard, Mode } from '#shared/agents.js';
import { AppError } from '#shared/errors.js';
import { draftPreviewSchema, draftRequestSchema } from '#shared/subagents/draft.js';
import { fingerprint } from '#server/infra/attachments/path-policy.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { isReservedAgentName, parseNativeAgent } from './native.js';
import { buildCatalog } from './registry.js';
import { canonical, previewTools } from './tool-preview.js';

type Request = z.infer<typeof draftRequestSchema>;
type Context = { projectId: string; mode: Mode };
function render(draft: Request['draft']) {
  if (draft.kind === 'markdown') return draft.markdown;
  const {
    name,
    description,
    instructions,
    model,
    maxTurns,
    tools = ['Read', 'Glob', 'Grep'],
  } = draft;
  const header = stringify({ name, description, tools, model, maxTurns }, { lineWidth: 0 });
  return `---\n${header}---\n\n${instructions}\n`;
}
export function assertSafeRoleText(text: string) {
  if (redactSecrets(text, 'diagnostic') !== text || /:\/\/[^/\s@]+:[^/\s@]+@/u.test(text))
    throw new AppError('INVALID_INPUT', '请先移除草稿中的凭据。');
}

function projectDraft({ scope, file, draft }: Request, { projectId, mode }: Context) {
  const markdown = render(draft);
  if (
    Buffer.byteLength(markdown) > 65536 ||
    /[\uD800-\uDFFF]/u.test(markdown) ||
    markdown.includes('\0')
  )
    throw new AppError('INVALID_INPUT', '子代理草稿须是 64 KiB 以内的有效 UTF-8 文本。');
  assertSafeRoleText(markdown);
  let data;
  try {
    data = parseNativeAgent(markdown);
  } catch {
    throw new AppError('INVALID_INPUT', '请检查子代理 YAML 字段和格式。');
  }
  if (!data) throw new AppError('INVALID_INPUT', '子代理需要名称和描述。');
  if (isReservedAgentName(data.name))
    throw new AppError('SUBAGENT_NAME_CONFLICT', '子代理名称已保留。', 409);
  const { tools } = previewTools({
    mode,
    tools: data.tools,
    disallowedTools: data.disallowedTools,
  });
  const warnings: z.infer<typeof draftPreviewSchema>['warnings'] = [];
  if (!data.hasInstructions) warnings.push('EMPTY_INSTRUCTIONS');
  if (data.model && !['inherit', 'sonnet', 'opus', 'haiku', 'fable'].includes(data.model))
    warnings.push('MODEL_UNVERIFIED');
  if (data.hasUnmappedFields) warnings.push('UNMAPPED_FIELDS');
  if (!data.tools) warnings.push('TOOLS_INHERITED');
  if (
    data.disallowedTools?.length ||
    (data.tools && data.tools.some((name) => !tools.includes(canonical(name))))
  )
    warnings.push('TOOLS_RESTRICTED');
  if (!tools.length) warnings.push('NO_TOOLS');
  const target = `${scope === 'user' ? '~/' : ''}.claude/agents/${file}`;
  const digest = fingerprint(JSON.stringify([projectId, mode, target, markdown]));
  return draftPreviewSchema.parse({
    previewOnly: true,
    conflictsChecked: false,
    target,
    digest,
    markdown,
    name: data.name,
    tools,
    warnings,
  });
}

/** No filesystem access. Chat output is a proposal, never a write token. */
export function previewSubagentDraft(input: unknown, context: Context) {
  return projectDraft(draftRequestSchema.parse(input), context);
}

/** Copy-only for inherited tools, native execution options and unverified mappings.
 * Re-parse the exact bytes, never decide from the filtered tool preview alone. */
export function supportsProjectCreation(markdown: string) {
  const data = parseNativeAgent(markdown);
  if (
    !data ||
    data.hasUnmappedFields ||
    !data.hasInstructions ||
    data.disallowedTools ||
    !data.tools?.length ||
    data.tools.length > 64 ||
    !data.tools.every((name) => ['Read', 'Glob', 'Grep'].includes(name)) ||
    (data.maxTurns ?? 1) > 100 ||
    (data.model && !['inherit', 'sonnet', 'opus', 'haiku'].includes(data.model))
  )
    return false;
  // Avoid disagreement over frontmatter boundaries between YAML/Markdown readers.
  const text = markdown.replace(/^\uFEFF/u, '').replaceAll('\r\n', '\n');
  const delimiter = /^---[ \t]*$/mu.exec(text.slice(4));
  return !/[\r\u0085\u2028\u2029]/u.test(text) && delimiter?.[0] === '---';
}

export async function previewNewSubagent(
  input: unknown,
  context: Context & { projectRoot: string; profiles: readonly AgentCard[] },
) {
  const request = draftRequestSchema.parse(input);
  const result = projectDraft(request, context);
  const source = request.scope === 'project' ? 'project_file' : 'user_file';
  const location = source === 'project_file' ? result.target : request.file;
  await buildCatalog(context, { source, location, name: result.name });
  return { ...result, conflictsChecked: true };
}
