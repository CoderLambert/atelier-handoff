/**
 * @file 组合项目文件与显式角色点名候选。
 * @implementation 按需读取只读目录，区分查看与可插入项，显式前缀优先角色，路径只查文件。
 * @updated 2027-01-02T02:12:00+08:00
 */
import { useMemo, useSyncExternalStore } from 'react';
import type { SubagentCatalogItem } from '@shared/subagents/schema';
import { useProjectSubagents } from '@/use-query/subagents/use-project-subagents';
import { useSearchProjectFiles } from '@/use-query/projects/use-search-project-files';
import { agentMentions } from './mentions';
import type { ExtensionPickerProps, FileCompletionRow } from './types';

function roleReason(item: SubagentCatalogItem, controlled: boolean, complete: boolean) {
  if (item.slug === 'snippet-architect') return 'picker.agentAdvisor' as const;
  if (item.source === 'builtin') return 'picker.agentBuiltin' as const;
  if (!controlled) return 'picker.agentRestricted' as const;
  if (!complete) return 'picker.agentIncomplete' as const;
  if (item.hasUnmappedFields) return 'picker.agentFields' as const;
  if (!item.tools.length || item.missingTools.length) return 'picker.agentTools' as const;
  return undefined;
}

export function useMentionOptions({
  projectId,
  sessionId,
  draft,
  editor,
  contextAllowed,
  skillScope,
  agent,
  slashOnly,
  query,
  directory,
  active,
}: Pick<
  ExtensionPickerProps,
  | 'projectId'
  | 'sessionId'
  | 'draft'
  | 'editor'
  | 'contextAllowed'
  | 'selectionMode'
  | 'skillScope'
  | 'agent'
  | 'slashOnly'
> & {
  query?: string;
  directory: boolean;
  active: boolean;
}) {
  const supported = Boolean(projectId && contextAllowed && !agent && !slashOnly);
  const controlled = supported && skillScope.mode === 'controlled';
  const explicit = query !== undefined && /^agent-[a-z0-9-]*$/.test(query);
  const showRoles = supported && (directory || query === '' || explicit);
  // 工作台只订阅草稿外壳，正文和令牌变化由编辑器直接通知。
  const snapshot = useSyncExternalStore(
    editor?.subscribe ?? (() => () => {}),
    () => {
      const value = editor?.getSnapshot();
      return value?.text.includes('@agent-') ? value : null;
    },
    () => null,
  );
  const text = editor ? (snapshot?.text ?? '') : draft.text;
  const references = editor?.getReferences() ?? draft.composerReferences;
  const { requested, picks } = useMemo(() => {
    const mentions = agentMentions(text);
    const ends = new Map(mentions.map(({ start, end }) => [start, end]));
    return {
      requested: [...new Set(mentions.map(({ slug }) => slug))],
      picks: references?.flatMap(({ binding, start, end }) =>
        binding && ends.get(start) === end ? [binding] : [],
      ),
    };
  }, [text, references]);
  const catalog = useProjectSubagents(
    projectId ?? '',
    'readonly',
    supported && ((active && showRoles) || requested.length > 0),
  );
  const fileSearch = useSearchProjectFiles(
    projectId,
    query ?? '',
    Boolean(active && query !== undefined && contextAllowed && !directory),
    sessionId,
  );
  const files = useMemo(() => {
    if (query === undefined || directory || !fileSearch.data?.items) return [];
    return fileSearch.data.items.map((file): FileCompletionRow => {
      const split = file.path.lastIndexOf('/') + 1;
      return {
        path: file.path,
        name: file.path.slice(split),
        dir: file.path.slice(0, split),
        size: file.size,
        label: file.isDirectory ? `@${file.path}/` : `@${file.path}`,
        isDirectory: file.isDirectory,
      };
    });
  }, [directory, query, fileSearch.data]);
  const data = supported && !catalog.isError ? catalog.data : undefined;
  const roles = useMemo(
    () =>
      (data?.items ?? []).map((item) => ({
        item,
        label: `@agent-${item.slug}`,
        key: `role:${item.source}:${item.id}:${item.version}`,
        reason: roleReason(
          item,
          controlled,
          Boolean(data?.complete || (data?.projectFilesComplete && item.source === 'project_file')),
        ),
      })),
    [controlled, data],
  );
  const bySlug = useMemo(() => new Map(roles.map((role) => [role.item.slug, role])), [roles]);
  const visible = showRoles
    ? roles.filter(({ label }) => directory || label.startsWith(`@${query}`))
    : [];
  const rolesFirst = directory || explicit;
  const fileOptions = files.map((file) => ({ key: `file:${file.label}`, file }));
  const roleOptions = visible
    .filter((role) => !role.reason)
    .map((role) => ({ key: role.key, role }));
  const options = rolesFirst ? [...roleOptions, ...fileOptions] : [...fileOptions, ...roleOptions];
  const diagnostic = (slug: string) => {
    if (!supported) return 'picker.agentRestricted' as const;
    if (catalog.isError) return 'picker.agentFailed' as const;
    if (!data) return 'extensions.loading' as const;
    const role = bySlug.get(slug);
    if (!role) return 'picker.agentUnavailable' as const;
    if (
      picks?.some(
        (pick) =>
          pick.slug === slug &&
          (pick.id !== role.item.id ||
            pick.source !== role.item.source ||
            pick.version !== role.item.version),
      )
    )
      return 'picker.changed' as const;
    return role.reason ?? ('picker.agentReadonly' as const);
  };
  return {
    catalog,
    fileSearch,
    files,
    visible,
    options,
    rolesFirst,
    waiting: showRoles && (rolesFirst ? catalog.isPending : fileSearch.isPending),
    showRoles,
    directory,
    requested,
    diagnostic,
    fileOffset: rolesFirst ? roleOptions.length : 0,
  };
}

export type MentionOptions = ReturnType<typeof useMentionOptions>;
