/**
 * @file 提供应用级 Skill 与项目扩展管理页面。
 * @implementation 分开管理应用库、本机继承与项目扩展，导出聊天点名解析和 MCP 导入入口。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { useCallback, useState } from 'react';
import { Copy, FolderPlus, Monitor, Puzzle } from 'lucide-react';
import type { Project } from '@shared/types';
import { CatalogProjectSelect } from '@components/catalog-toolbar';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { EmptyState } from '@components/ui/empty-state';
import { PageHeader } from '@components/ui/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@components/ui/tabs';
import { useUiTranslation } from '@/i18n';
import { globalSkillScope, kinds, type StartInstalledSkill, type StartSkill } from './api';
import { ExtensionCatalog } from './catalog';
import { ExtensionKindIcon } from './components';
import { GlobalSkillInheritance } from './inheritance/settings';
import { LegacySkillCopy } from './legacy-skill-copy';
import './extensions.css';

const tabs = ['skill', 'command', 'mcp'] as const;
type SkillView = 'library' | 'host' | 'copy';

export interface ExtensionsPageProps {
  projects: Project[];
  projectId?: string;
  onStartSkill?: StartSkill;
}

export default function ExtensionsPage({ projects, projectId, onStartSkill }: ExtensionsPageProps) {
  const { t } = useUiTranslation('extensions');
  const [pinnedId, setPinnedId] = useState<string>();
  const [copyProjectId, setCopyProjectId] = useState<string>();
  const [kind, setKind] = useState('skill');
  const [skillView, setSkillView] = useState<SkillView>('library');
  const activeProject = projects.find((value) => value.id === projectId) ?? projects[0];
  const selectingCopySource = kind === 'skill' && skillView === 'copy';
  const selectedId = selectingCopySource ? copyProjectId : pinnedId;
  const project = projects.find((value) => value.id === selectedId) ?? activeProject;
  const inProject = kind !== 'skill' || selectingCopySource;
  const chatProjectId = activeProject?.id;
  const startInChat = useCallback<StartInstalledSkill>(
    async (selection, editable) => {
      if (chatProjectId && onStartSkill) await onStartSkill(chatProjectId, selection, editable);
    },
    [chatProjectId, onStartSkill],
  );
  const emptyProject = (
    <EmptyState
      icon={<FolderPlus />}
      title={t('common.bindProject')}
      description={t('extensions.bindHelp')}
    />
  );

  return (
    <section className="ext-page" aria-label={t('globalSkills.title')}>
      <PageHeader
        className="mb-6"
        icon={<Puzzle />}
        title={t('globalSkills.title')}
        description={t('globalSkills.subtitle')}
        actions={
          inProject ? (
            <CatalogProjectSelect
              className="ext-project-label"
              label={t(selectingCopySource ? 'globalSkills.copyProject' : 'common.currentProject')}
              selectLabel={t(
                selectingCopySource ? 'globalSkills.copyProject' : 'extensions.projectSelector',
              )}
              value={project?.id ?? ''}
              options={projects.map((value) => ({
                value: value.id,
                label: value.name || value.path || value.id,
              }))}
              emptyLabel={t('common.noProjects')}
              onValueChange={selectingCopySource ? setCopyProjectId : setPinnedId}
            />
          ) : undefined
        }
      />
      <Tabs value={kind} onValueChange={setKind}>
        <TabsList
          className="max-sm:justify-between max-sm:gap-2"
          aria-label={t('extensions.tabsLabel')}
        >
          {tabs.map((value) => (
            <TabsTrigger key={value} value={value}>
              <span className="ext-tab-mark" aria-hidden="true">
                <ExtensionKindIcon kind={value} />
              </span>
              {kinds[value]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="skill" className="pt-4">
          <div
            className="mb-4 flex flex-wrap gap-2"
            role="group"
            aria-label={t('inheritance.scopeLabel')}
          >
            <Button
              type="button"
              size="sm"
              variant={skillView === 'library' ? 'secondary' : 'ghost'}
              aria-pressed={skillView === 'library'}
              onClick={() => setSkillView('library')}
            >
              <FolderPlus data-icon="inline-start" aria-hidden="true" />
              {t('globalSkills.library')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={skillView === 'host' ? 'secondary' : 'ghost'}
              aria-pressed={skillView === 'host'}
              onClick={() => setSkillView('host')}
            >
              <Monitor data-icon="inline-start" aria-hidden="true" />
              {t('inheritance.local')}
              <Badge variant="outline" aria-hidden="true">
                {t('inheritance.global')}
              </Badge>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={skillView === 'copy' ? 'secondary' : 'ghost'}
              aria-pressed={skillView === 'copy'}
              onClick={() => setSkillView('copy')}
            >
              <Copy data-icon="inline-start" aria-hidden="true" />
              {t('globalSkills.copyView')}
            </Button>
          </div>
          {skillView === 'library' ? (
            <ExtensionCatalog
              scope={globalSkillScope}
              kind="skill"
              onStartSkill={chatProjectId && onStartSkill ? startInChat : undefined}
            />
          ) : skillView === 'host' ? (
            <GlobalSkillInheritance />
          ) : project ? (
            <LegacySkillCopy key={project.id} projectId={project.id} />
          ) : (
            emptyProject
          )}
        </TabsContent>
        {(['command', 'mcp'] as const).map((value) => (
          <TabsContent key={value} value={value} className="pt-4">
            {project ? (
              <ExtensionCatalog
                key={project.id}
                scope={{ type: 'project', projectId: project.id }}
                projectName={project.name || project.path || project.id}
                kind={value}
              />
            ) : (
              emptyProject
            )}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}

export {
  allowsAuto,
  autoEnabled,
  endpoint,
  extensionDetail,
  extensionKeys,
  extensionMutationOptions,
  extensionPickerKeys,
  extensionsQuery,
  globalSkillScope,
  invalidateExtensionPickers,
  isConflict,
  kinds,
  messageOf,
  pickerCatalogItems,
  returnedItem,
  testLabels,
  useDiscoverExternalMcps,
  useExtensionCache,
  useExtensionMutation,
  useExtensionPickerCatalog,
  useExtensions,
  useInvalidateExtensionPickers,
  useParseExternalMcp,
  useSaveSkillToolBindings,
  useScopedExtensions,
  useSkillHubSearch,
  useSkillToolBindings,
  useTestMcpExtension,
  type ExtensionKind,
  type ExtensionScope,
  type ItemResponse,
  type MarkdownExtension,
  type McpAdapterCandidate,
  type McpAdapterSource,
  type McpDiscoverSourceResult,
  type McpExtension,
  type PublicEntry,
  type SkillHubItem,
  type StartInstalledSkill,
  type StartSkill,
  type TestResult,
} from './api';
export { ExtensionPicker, type ExtensionPickerHandle } from './picker/picker';
export { DraftSessionSkills, SessionSkillsControl } from './session-skills';
export { useSessionSkills } from './use-session-skills';
export {
  addDraftSkill,
  canRestrictSkill,
  canSelectSkill,
  draftSelectionLimit,
  isCurrentSkillSelection,
  recordedOnRun,
  removeDraftSkill,
} from './inheritance/model';
export type { PickerShortcutItem } from './picker/types';

export { McpImportDialog } from './mcp/import-dialog';
export { agentMentions, isAgentsCommand, messageQuoteLines } from './picker/mentions';
