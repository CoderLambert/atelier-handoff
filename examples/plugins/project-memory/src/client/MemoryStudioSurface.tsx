/**
 * @file 项目记忆工作台。
 * @implementation 按项目消费打开请求，保留当前草稿，编辑时冻结版本与初始召回方式。
 * @updated 2027-01-01T01:11:00+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PreferenceSuggestion } from './studio/PreferenceSuggestion';
import type { AtelierHostSDK, PluginSurfaceRenderProps } from '@atelier/plugin-sdk';
import { AlertCircle, Brain, Download, Plus, RefreshCw, Search, X } from 'lucide-react';
import { MemoryCardList } from './studio/MemoryCardList';
import { MemoryForm } from './studio/MemoryForm';
import { useRecallCopy } from './recall-copy';
import {
  effectiveRecall,
  type Recall,
  CATEGORIES,
  type HostUiComponents,
  type MemoryCategory,
  type MemoryExportResponse,
  type MemoryFilterCategory,
  type MemoryItem,
  type MemoryState,
  type MemoryUpsertPayload,
  type SuggestionAction,
} from './types';
import { HostTooltip } from './host-tooltip';

export interface MemoryStudioSurfaceProps extends PluginSurfaceRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly ui: HostUiComponents;
  readonly state: MemoryState;
  readonly onResolveSuggestion: (
    projectId: string,
    action: SuggestionAction,
    id: string,
  ) => Promise<void>;
  readonly onRefresh: (projectId: string | null) => Promise<void>;
  readonly onToggleAutoInject: (projectId: string | null, nextValue: boolean) => Promise<void>;
  readonly onSaveMemory: (
    projectId: string | null,
    payload: MemoryUpsertPayload,
  ) => Promise<unknown>;
  readonly onDeleteMemory: (projectId: string | null, id: string) => Promise<unknown>;
}

export { CategoryBadge } from './studio/CategoryBadge';

export function MemoryStudioSurface({
  projectId,
  params,
  refreshSeq,
  sdk,
  ui,
  state,
  onRefresh,
  onToggleAutoInject,
  onSaveMemory,
  onDeleteMemory,
  onResolveSuggestion,
}: MemoryStudioSurfaceProps) {
  const { Button, Input, Switch } = ui;
  const main = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (params?.review) main.current?.scrollTo({ top: 0 });
  }, [params, refreshSeq]);

  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<MemoryFilterCategory>('all');
  const [exporting, setExporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Inline Add / Edit form state
  const [formOpen, setFormOpen] = useState(() => Boolean(params?.compose));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVersion, setEditingVersion] = useState<string>();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('rule');
  const [pinned, setPinned] = useState(false);
  const [initialRecall, setInitialRecall] = useState<Recall>({ mode: 'relevant' });
  const recallCopy = useRecallCopy();
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  const resetForm = useCallback(() => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setCategory('rule');
    setPinned(false);
    setInitialRecall({ mode: 'relevant' });
    setTagsInput('');
  }, []);

  const openNewForm = useCallback(() => {
    resetForm();
    setFormOpen(true);
  }, [resetForm]);

  const openEditForm = useCallback((item: MemoryItem) => {
    setEditingId(item.id);
    setEditingVersion(item.updatedAt);
    setTitle(item.title || '');
    setContent(item.content || '');
    setCategory(item.category || 'note');
    setPinned(Boolean(item.pinned));
    setInitialRecall(effectiveRecall(item));
    setTagsInput(Array.isArray(item.tags) ? item.tags.join(', ') : '');
    setFormOpen(true);
  }, []);

  // A list refresh is not a request to reopen or replace a draft.
  const opened = useRef<PluginSurfaceRenderProps['params']>(undefined);
  useEffect(() => {
    if (!params || params === opened.current) return;
    if (params.projectId && params.projectId !== projectId) return;
    if (formOpen) {
      opened.current = params;
      return;
    }
    if (params.compose) {
      openNewForm();
    } else if (typeof params.editId === 'string') {
      const target = state.items.find((item) => item.id === params.editId);
      if (!target) return;
      openEditForm(target);
    }
    opened.current = params;
  }, [params, projectId, formOpen, state.items, openNewForm, openEditForm]);

  useEffect(() => {
    if (refreshSeq > 0) {
      void onRefresh(projectId);
    }
  }, [refreshSeq, projectId, onRefresh]);

  const categoryCounts = useMemo(() => {
    const counts: Record<MemoryFilterCategory, number> = {
      all: state.items.length,
      rule: 0,
      adr: 0,
      pitfall: 0,
      command: 0,
      note: 0,
    };
    for (const item of state.items) {
      if (item.category in counts) {
        counts[item.category] += 1;
      }
    }
    return counts;
  }, [state.items]);

  const filteredItems = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return state.items.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) return false;
      if (!needle) return true;
      return (
        item.title.toLowerCase().includes(needle) ||
        item.content.toLowerCase().includes(needle) ||
        item.tags.some((t) => t.toLowerCase().includes(needle))
      );
    });
  }, [state.items, activeCategory, search]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh(projectId);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSubmit = async (recall: Recall) => {
    if (!title.trim() || !content.trim()) {
      sdk.ui.toast({
        message: 'Title and content are required',
        tone: 'warning',
        durationMs: 2000,
      });
      return;
    }
    setSaving(true);
    try {
      await onSaveMemory(projectId, {
        ...(editingId ? { id: editingId, expectedUpdatedAt: editingVersion } : {}),
        title: title.trim(),
        content: content.trim(),
        category,
        recall,
        pinned,
        tags: tagsInput,
      });
      sdk.ui.toast({
        message: editingId ? 'Memory updated' : 'Memory saved',
        tone: 'success',
        durationMs: 1800,
      });
      setFormOpen(false);
      resetForm();
    } catch (err) {
      sdk.ui.toast({
        message: 'Failed to save memory',
        detail: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (item: MemoryItem) => {
    try {
      await onSaveMemory(projectId, {
        id: item.id,
        expectedUpdatedAt: item.updatedAt,
        title: item.title,
        content: item.content,
        category: item.category,
        pinned: !item.pinned,
        tags: item.tags,
      });
    } catch (err) {
      sdk.ui.toast({
        message: 'Failed to update pin state',
        detail: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    }
  };

  const handleDelete = async (item: MemoryItem) => {
    try {
      await onDeleteMemory(projectId, item.id);
      if (editingId === item.id) {
        setFormOpen(false);
        resetForm();
      }
      sdk.ui.toast({
        message: `Deleted "${item.title}"`,
        tone: 'info',
        durationMs: 1800,
      });
    } catch (err) {
      sdk.ui.toast({
        message: 'Failed to delete memory',
        detail: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    }
  };

  const handleExportMarkdown = async () => {
    setExporting(true);
    try {
      const res = await sdk.worker.call<MemoryExportResponse>(
        'memory.exportMarkdown',
        {},
        projectId ? { projectId } : undefined,
      );
      if (res?.written) {
        const count = res.count ?? 0;
        sdk.ui.toast({
          message: `Exported ${count} memor${count === 1 ? 'y' : 'ies'} to ${res.path ?? 'docs/PROJECT_MEMORY.md'}`,
          tone: 'success',
          durationMs: 2600,
        });
      } else {
        sdk.ui.toast({
          message: 'Could not write docs/PROJECT_MEMORY.md',
          detail: res?.error || 'Workspace filesystem is read-only or unavailable.',
          tone: 'warning',
          durationMs: 3200,
        });
      }
    } catch (err) {
      sdk.ui.toast({
        message: 'Export failed',
        detail: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="pm-studio">
      {/* Top Header Bar */}
      <header className="pm-studio-header">
        <div className="pm-studio-brand">
          <Brain size={17} className="pm-icon-active" aria-hidden="true" />
          <div className="pm-studio-title-wrap">
            <div className="pm-studio-title">Project Memory Studio</div>
            <div className="pm-studio-subtitle">
              {state.items.length} entries · {state.pinnedCount} pinned
              {state.storageMode === 'memory'
                ? ' · in-memory fallback'
                : ' · .atelier/project-memory.json'}
            </div>
          </div>
        </div>

        <div className="pm-studio-actions">
          <HostTooltip content={recallCopy.automatic}>
            <label className="pm-switch-label">
              <Switch
                checked={state.autoInject}
                aria-label="Auto-Inject project memories"
                onCheckedChange={(checked) => void onToggleAutoInject(projectId, checked)}
              />
              <span>Auto-Inject</span>
            </label>
          </HostTooltip>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={refreshing}
            title="Refresh memories"
            aria-label="Refresh memories"
            onClick={() => void handleManualRefresh()}
          >
            <RefreshCw
              size={13}
              className={refreshing ? 'pm-spin' : undefined}
              aria-hidden="true"
            />
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="pm-btn-sm"
            disabled={exporting}
            title="Write docs/PROJECT_MEMORY.md"
            onClick={() => void handleExportMarkdown()}
          >
            <Download size={12} aria-hidden="true" />
            <span>{exporting ? 'Exporting...' : 'Export Markdown'}</span>
          </Button>

          <Button
            type="button"
            variant="default"
            size="sm"
            className="pm-btn-sm"
            onClick={() => (formOpen && !editingId ? setFormOpen(false) : openNewForm())}
          >
            <Plus size={12} aria-hidden="true" />
            <span>Add Memory</span>
          </Button>
        </div>
      </header>

      {/* Filter & Search Bar */}
      <div className="pm-toolbar">
        <div className="pm-tabs" role="tablist" aria-label="Filter by category">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={activeCategory === cat.id}
              className="pm-tab-btn"
              data-active={activeCategory === cat.id ? 'true' : 'false'}
              onClick={() => setActiveCategory(cat.id)}
            >
              <span>{cat.label}</span>
              {categoryCounts[cat.id] > 0 && (
                <span className="pm-tab-count">{categoryCounts[cat.id]}</span>
              )}
            </button>
          ))}
        </div>

        <div className="pm-search-wrap">
          <span className="pm-search-icon" aria-hidden="true">
            <Search size={12} />
          </span>
          <Input
            type="text"
            className="pm-search-input"
            value={search}
            aria-label="Search memories"
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, content, or #tag..."
          />
          {search && (
            <HostTooltip content="Clear search">
              <button
                type="button"
                className="pm-icon-btn pm-search-clear"
                onClick={() => setSearch('')}
                aria-label="Clear search"
              >
                <X size={11} aria-hidden="true" />
              </button>
            </HostTooltip>
          )}
        </div>
      </div>

      {/* Scrollable Main Area */}
      <div className="pm-studio-main" ref={main}>
        {projectId && state.suggestion && (
          <PreferenceSuggestion
            key={state.suggestion.id}
            projectId={projectId}
            suggestion={state.suggestion}
            ui={ui}
            onResolve={onResolveSuggestion}
          />
        )}
        {state.error && (
          <div className="pm-error-banner" role="alert">
            <AlertCircle size={14} aria-hidden="true" />
            <span>{state.error}</span>
          </div>
        )}

        {/* Inline Add / Edit Form */}
        {formOpen && projectId && (
          <MemoryForm
            key={editingId ?? 'new'}
            initialRecall={initialRecall}
            sdk={sdk}
            projectId={projectId}
            state={state}
            editingId={editingId}
            title={title}
            category={category}
            content={content}
            tagsInput={tagsInput}
            pinned={pinned}
            saving={saving}
            ui={ui}
            setTitle={setTitle}
            setCategory={setCategory}
            setContent={setContent}
            setTagsInput={setTagsInput}
            setPinned={setPinned}
            onClose={() => {
              setFormOpen(false);
              resetForm();
            }}
            onSubmit={(policy) => void handleSubmit(policy)}
          />
        )}

        <MemoryCardList
          filteredItems={filteredItems}
          totalItemsCount={state.items.length}
          formOpen={formOpen}
          ui={ui}
          onOpenNewForm={openNewForm}
          onTogglePin={handleTogglePin}
          onEdit={openEditForm}
          onDelete={handleDelete}
        />
      </div>
    </div>
  );
}
