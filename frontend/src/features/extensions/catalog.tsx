/**
 * @file 展示应用级 Skill 和项目命令、MCP 的可编辑扩展目录。
 * @implementation 按显式范围查询和修改条目，复用预览、导入和编辑弹窗。
 * @updated 2026-12-31T17:42:00+08:00
 */
import { useUiTranslation } from '@/i18n';
import { useDeferredValue, useState } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import type { Extension } from '@shared/types';
import { Import, Plus, RefreshCw, Store, Trash2 } from 'lucide-react';
import { CatalogToolbar } from '@components/catalog-toolbar';
import { Switch } from '@components/ui/switch';
import {
  ActionButton,
  ErrorMessage,
  ExtensionKindIcon,
  FeatureDialog,
  SourceLink,
} from './components';
import {
  extensionKeys,
  extensionDetail,
  kinds,
  messageOf,
  testLabels,
  useExtensionMutation,
  useScopedExtensions,
  useInvalidateExtensionPickers,
  type ExtensionKind,
  type StartInstalledSkill,
  type ExtensionScope,
} from './api';
import { ExtensionEditor } from './editor';
import { SkillMarket } from './market';
import { PublicImport } from './public-import';
import { McpImportDialog } from './mcp/import-dialog';
import { McpUsageSelect } from './mcp/usage-select';
import { mcpUsageFields, mcpUsageMode, type McpUsageMode } from './mcp/sharing';
import { McpMarket } from './mcp/market';
import { AppTooltip } from '@components/ui/tooltip';

type Modal =
  | {
      type: 'editor';
      kind: ExtensionKind;
      item?: Extension;
      importFile?: boolean;
      testOnOpen?: boolean;
    }
  | { type: 'market' }
  | { type: 'mcp-market' }
  | { type: 'public'; kind: ExtensionKind; item?: Extension }
  | { type: 'mcp-import' }
  | { type: 'delete'; item: Extension };

export function ExtensionCatalog({
  scope,
  projectName,
  kind,
  onStartSkill,
}: {
  scope: ExtensionScope;
  projectName?: string;
  kind: ExtensionKind;
  onStartSkill?: StartInstalledSkill;
}) {
  const { t } = useUiTranslation('extensions');
  const query = useScopedExtensions(scope);
  const invalidatePickers = useInvalidateExtensionPickers();
  const toggle = useExtensionMutation(scope);
  const pending = useIsMutating({ mutationKey: extensionKeys.mutations(scope) }) > 0;
  const [search, setSearch] = useState('');
  const searchText = useDeferredValue(search.trim().toLocaleLowerCase());
  const [filter, setFilter] = useState('all');
  const [modal, setModal] = useState<Modal>();
  const [notice, setNotice] = useState('');
  const [startingSkill, setStartingSkill] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const items = query.data ?? [];
  const visible = items.filter(
    (item) =>
      item.kind === kind &&
      (filter === 'all' || item.enabled === (filter === 'enabled')) &&
      `${item.name} ${item.description} ${item.source}`.toLocaleLowerCase().includes(searchText),
  );
  const close = () => setModal(undefined);
  async function toggleItem(item: Extension, mode?: McpUsageMode) {
    if (pending) return;
    setErrors((value) => ({ ...value, [item.id]: '' }));
    try {
      await toggle.mutateAsync({
        suffix: encodeURIComponent(item.id),
        method: 'PATCH',
        body: {
          version: item.version,
          ...(mode ? mcpUsageFields(mode) : { enabled: !item.enabled }),
        },
      });
      setNotice(
        t(
          mode === 'auto'
            ? 'extensions.autoOn'
            : mode === 'manual'
              ? 'extensionEditor.manualNotice'
              : item.enabled
                ? 'extensions.disabledNotice'
                : 'extensions.enabledNotice',
        ),
      );
    } catch (cause) {
      setErrors((value) => ({ ...value, [item.id]: messageOf(cause, scope.type) }));
    }
  }
  async function startSkill(item: Extension) {
    if (!onStartSkill || startingSkill) return;
    setStartingSkill(item.id);
    setErrors((value) => ({ ...value, [item.id]: '' }));
    try {
      await onStartSkill({ id: item.id, version: item.version }, false);
    } catch (cause) {
      setErrors((value) => ({ ...value, [item.id]: messageOf(cause, scope.type) }));
    } finally {
      setStartingSkill(undefined);
    }
  }
  return (
    <>
      <CatalogToolbar
        className="ext-toolbar"
        search={{
          label: t('extensions.searchLabel'),
          placeholder: t('extensions.searchPlaceholder'),
          value: search,
          onChange: setSearch,
        }}
        filter={{
          label: t('common.status'),
          value: filter,
          options: [
            { value: 'all', label: t('common.all') },
            { value: 'enabled', label: t('common.enabled') },
            { value: 'disabled', label: t('common.disabled') },
          ],
          onChange: setFilter,
        }}
      >
        {kind === 'skill' ? (
          <ActionButton
            variant="default"
            disabled={pending}
            onClick={() => setModal({ type: 'market' })}
          >
            <Store data-icon="inline-start" aria-hidden="true" />
            {t('extensions.market')}
          </ActionButton>
        ) : null}
        {kind === 'mcp' ? (
          <ActionButton
            variant="default"
            disabled={pending}
            onClick={() => setModal({ type: 'mcp-market' })}
          >
            <Store data-icon="inline-start" aria-hidden="true" />
            {t('extensions.mcpMarket')}
          </ActionButton>
        ) : (
          <ActionButton disabled={pending} onClick={() => setModal({ type: 'public', kind })}>
            {t('extensions.publicImport')}
          </ActionButton>
        )}
        {kind === 'mcp' && scope.type === 'project' ? (
          <ActionButton disabled={pending} onClick={() => setModal({ type: 'mcp-import' })}>
            <Import data-icon="inline-start" aria-hidden="true" />
            {t('mcpImport.openButton')}
          </ActionButton>
        ) : null}
        {kind !== 'mcp' ? (
          <ActionButton
            disabled={pending}
            onClick={() => setModal({ type: 'editor', kind, importFile: true })}
          >
            {t('extensions.importMarkdown')}
          </ActionButton>
        ) : null}
        <ActionButton
          disabled={query.isPending || pending}
          onClick={() => setModal({ type: 'editor', kind })}
        >
          <Plus data-icon="inline-start" aria-hidden="true" />
          {kind === 'skill'
            ? t('globalSkills.create')
            : kind === 'mcp'
              ? t('extensions.addMcp')
              : t('extensions.createKind', { kind: kinds[kind] })}
        </ActionButton>
      </CatalogToolbar>
      <p className="ext-scope-note">
        {kind === 'mcp'
          ? t('extensions.mcpScope')
          : kind === 'skill'
            ? t('globalSkills.manualOnly')
            : t('extensions.commandScope')}
      </p>
      <div className="ext-page-message" role="status" aria-live="polite">
        {notice}
      </div>
      {query.error ? (
        <div className="ext-error" role="alert">
          {messageOf(query.error, scope.type)}{' '}
          <ActionButton
            disabled={query.isFetching}
            onClick={() => {
              void query.refetch();
              void invalidatePickers();
            }}
          >
            <RefreshCw data-icon="inline-start" aria-hidden="true" />
            {t('common.reload')}
          </ActionButton>
        </div>
      ) : null}
      <section className="ext-results" aria-busy={query.isFetching}>
        {query.isPending ? (
          <p className="ext-loading" role="status">
            {t(scope.type === 'global' ? 'globalSkills.loading' : 'extensions.loading')}
          </p>
        ) : !visible.length ? (
          query.isError && !query.data ? null : (
            <div className="ext-empty">
              <span aria-hidden="true">
                <ExtensionKindIcon kind={kind} />
              </span>
              <h2>
                {searchText || filter !== 'all'
                  ? t('extensions.noMatches')
                  : t('extensions.noKind', { kind: kinds[kind] })}
              </h2>
              <p>
                {searchText || filter !== 'all'
                  ? t('common.trySearch')
                  : kind === 'mcp'
                    ? t('extensions.mcpEmptyHelp')
                    : t('extensions.markdownEmptyHelp')}
              </p>
            </div>
          )
        ) : (
          <div className="ext-card-grid">
            {visible.map((item) => (
              <article
                key={item.id}
                className={`ext-card ${item.enabled ? '' : 'ext-card-disabled'}`}
              >
                <div className="ext-card-top">
                  <span className="ext-kind-mark" aria-hidden="true">
                    <ExtensionKindIcon kind={item.kind} />
                  </span>
                  <span className="ext-card-kind">{kinds[item.kind]}</span>
                  {item.kind === 'mcp' ? (
                    <McpUsageSelect
                      name={item.name}
                      value={mcpUsageMode(item)}
                      shared={!!item.shareAcrossProjects}
                      disabled={pending}
                      onChange={(mode) => void toggleItem(item, mode)}
                    />
                  ) : (
                    <Switch
                      className="ext-switch"
                      checked={item.enabled}
                      aria-label={`${item.enabled ? t('extensions.disable') : t('extensions.enable')} ${item.name}`}
                      disabled={pending}
                      onCheckedChange={() => void toggleItem(item)}
                    />
                  )}
                </div>
                <button
                  type="button"
                  className="ext-card-title"
                  onClick={() => setModal({ type: 'editor', kind: item.kind, item })}
                >
                  {item.kind === 'command' ? <span className="ext-name-prefix">/</span> : null}
                  {item.name}
                </button>
                <p className="ext-card-description">
                  {item.description || t('common.noDescription')}
                </p>
                <div className="ext-card-meta">
                  <span className={`ext-state-dot ${item.enabled ? 'ext-is-enabled' : ''}`}>
                    {item.enabled ? t('common.enabled') : t('common.disabled')}
                  </span>
                  {item.kind === 'mcp' ? (
                    <span className="ext-status" data-ext-status={item.status || 'untested'}>
                      <span aria-hidden="true" />
                      {item.status ? testLabels[item.status] : t('extensions.untested')}
                    </span>
                  ) : (
                    <span>
                      {item.userInvocable === false
                        ? t('extensions.manualUnsupported')
                        : t('extensions.manualAvailable')}
                    </span>
                  )}
                  <span className="ext-version">
                    {t('extensions.versionTag', { version: item.version })}
                  </span>
                </div>
                {item.kind !== 'mcp' && (!item.supported || item.compatibility) ? (
                  <p className="ext-compatibility">
                    {extensionDetail(item.compatibility) || t('extensions.unsupported')}
                  </p>
                ) : null}
                <p className="ext-card-source">
                  {item.kind === 'mcp' ? (
                    <>
                      {item.transport.type === 'stdio'
                        ? item.transport.command
                        : item.transport.url}
                      <span>
                        {t('extensions.allowedCount', { count: item.allowedTools.length })}
                      </span>
                    </>
                  ) : (
                    item.source ||
                    t(
                      scope.type === 'global'
                        ? 'globalSkills.createdLocally'
                        : 'extensions.createdLocally',
                    )
                  )}
                </p>
                {item.origin ? (
                  <p className="ext-card-source">
                    <SourceLink url={item.origin.location}>
                      {t('extensions.publicSource')}
                    </SourceLink>
                    <AppTooltip content={item.origin.revision}>
                      <span>{item.origin.revision.slice(0, 12)}</span>
                    </AppTooltip>
                  </p>
                ) : null}
                {item.kind === 'mcp' && item.statusMessage ? (
                  <p className="ext-test-message" data-ext-status={item.status}>
                    {extensionDetail(item.statusMessage)}
                  </p>
                ) : null}
                <ErrorMessage error={errors[item.id]} />
                <footer className="ext-card-actions">
                  <ActionButton
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => setModal({ type: 'editor', kind: item.kind, item })}
                  >
                    {t('extensions.viewEdit')}
                  </ActionButton>
                  {item.kind === 'skill' &&
                  item.supported &&
                  item.userInvocable &&
                  item.enabled &&
                  onStartSkill ? (
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      disabled={pending || Boolean(startingSkill)}
                      onClick={() => void startSkill(item)}
                    >
                      {t('market.useInChat')}
                    </ActionButton>
                  ) : null}
                  {item.origin ? (
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() => setModal({ type: 'public', kind: item.kind, item })}
                    >
                      {t('extensions.checkUpdates')}
                    </ActionButton>
                  ) : null}
                  {item.kind === 'mcp' ? (
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        setModal({ type: 'editor', kind: 'mcp', item, testOnOpen: true })
                      }
                    >
                      {t('extensions.testConnection')}
                    </ActionButton>
                  ) : null}
                  <ActionButton
                    variant="destructive"
                    size="sm"
                    className="ms-auto"
                    disabled={pending}
                    onClick={() => setModal({ type: 'delete', item })}
                  >
                    <Trash2 data-icon="inline-start" aria-hidden="true" />
                    {t('extensions.delete')}
                  </ActionButton>
                </footer>
              </article>
            ))}
          </div>
        )}
      </section>
      {modal?.type === 'editor' ? (
        <ExtensionEditor
          scope={scope}
          projectName={projectName}
          initialItem={modal.item}
          kind={modal.kind}
          importFile={modal.importFile}
          testOnOpen={modal.testOnOpen}
          onClose={close}
          onSaved={setNotice}
        />
      ) : modal?.type === 'market' ? (
        <SkillMarket
          scope={scope}
          projectName={projectName}
          onClose={close}
          onSaved={setNotice}
          onStartSkill={onStartSkill}
        />
      ) : modal?.type === 'mcp-market' ? (
        <McpMarket
          scope={scope}
          projectName={projectName}
          onClose={close}
          onSaved={setNotice}
          onOpenAndTest={(imported) =>
            setModal({ type: 'editor', kind: 'mcp', item: imported, testOnOpen: true })
          }
        />
      ) : modal?.type === 'public' ? (
        <PublicImport
          scope={scope}
          projectName={projectName}
          kind={modal.kind}
          updating={modal.item}
          onStartSkill={onStartSkill}
          onClose={close}
          onSaved={setNotice}
        />
      ) : modal?.type === 'mcp-import' && scope.type === 'project' ? (
        <McpImportDialog
          projectId={scope.projectId}
          existingNames={
            new Set(items.filter((entry) => entry.kind === 'mcp').map((entry) => entry.name))
          }
          onClose={close}
          onImported={setNotice}
          onOpenAndTest={(imported) =>
            setModal({ type: 'editor', kind: 'mcp', item: imported, testOnOpen: true })
          }
        />
      ) : modal?.type === 'delete' ? (
        <DeleteExtension scope={scope} item={modal.item} onClose={close} onSaved={setNotice} />
      ) : null}
    </>
  );
}
function DeleteExtension({
  scope,
  item,
  onClose,
  onSaved,
}: {
  scope: ExtensionScope;
  item: Extension;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const mutation = useExtensionMutation(scope);
  async function remove() {
    if (mutation.isPending) return;
    try {
      await mutation.mutateAsync({
        suffix: `${encodeURIComponent(item.id)}${scope.type === 'global' ? `?version=${item.version}` : ''}`,
        method: 'DELETE',
        removeId: item.id,
      });
      onSaved(t('extensions.deleted'));
      onClose();
    } catch {
      /* The mutation error is shown in place. */
    }
  }
  return (
    <FeatureDialog title={t('extensions.deleteTitle')} busy={mutation.isPending} onClose={onClose}>
      <p>{t('extensions.deleteConfirmation', { name: item.name })}</p>
      <p className="ext-help">
        {t(scope.type === 'global' ? 'globalSkills.deleteHelp' : 'extensions.deleteHelp')}
      </p>
      <ErrorMessage error={mutation.error && messageOf(mutation.error, scope.type)} />
      <div className="ext-dialog-actions">
        <ActionButton disabled={mutation.isPending} onClick={onClose}>
          {t('common.cancel')}
        </ActionButton>
        <ActionButton
          variant="destructive"
          disabled={mutation.isPending}
          onClick={() => void remove()}
        >
          {mutation.isPending ? t('extensions.deleting') : t('extensions.confirmDelete')}
        </ActionButton>
      </div>
    </FeatureDialog>
  );
}
