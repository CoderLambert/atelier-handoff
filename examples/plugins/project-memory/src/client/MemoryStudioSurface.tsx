import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { AtelierHostSDK, PluginSurfaceRenderProps } from '@atelier/plugin-sdk';
import {
  AlertCircle,
  BookOpen,
  Brain,
  Download,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  FORM_CATEGORIES,
  formatShortDate,
  type HostUiComponents,
  type MemoryCategory,
  type MemoryExportResponse,
  type MemoryFilterCategory,
  type MemoryItem,
  type MemoryState,
  type MemoryUpsertPayload,
} from './types';

export interface MemoryStudioSurfaceProps extends PluginSurfaceRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly ui: HostUiComponents;
  readonly state: MemoryState;
  readonly onRefresh: (projectId: string | null) => Promise<void>;
  readonly onToggleAutoInject: (projectId: string | null, nextValue: boolean) => Promise<void>;
  readonly onSaveMemory: (projectId: string | null, payload: MemoryUpsertPayload) => Promise<unknown>;
  readonly onDeleteMemory: (projectId: string | null, id: string) => Promise<unknown>;
}

export function CategoryBadge({
  category,
  Badge,
}: {
  readonly category: MemoryCategory;
  readonly Badge: HostUiComponents['Badge'];
}) {
  const safeCategory: MemoryCategory = category in CATEGORY_LABELS ? category : 'note';
  return (
    <Badge variant="outline" className={`pm-cat-badge pm-cat-${safeCategory}`}>
      {CATEGORY_LABELS[safeCategory]}
    </Badge>
  );
}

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
}: MemoryStudioSurfaceProps) {
  const { Button, Badge, Input, Switch } = ui;

  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<MemoryFilterCategory>('all');
  const [exporting, setExporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Inline Add / Edit form state
  const [formOpen, setFormOpen] = useState(() => Boolean(params?.compose));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('rule');
  const [pinned, setPinned] = useState(true);
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  const resetForm = useCallback(() => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setCategory('rule');
    setPinned(true);
    setTagsInput('');
  }, []);

  const openNewForm = useCallback(() => {
    resetForm();
    setFormOpen(true);
  }, [resetForm]);

  const openEditForm = useCallback((item: MemoryItem) => {
    setEditingId(item.id);
    setTitle(item.title || '');
    setContent(item.content || '');
    setCategory(item.category || 'note');
    setPinned(Boolean(item.pinned));
    setTagsInput(Array.isArray(item.tags) ? item.tags.join(', ') : '');
    setFormOpen(true);
  }, []);

  useEffect(() => {
    if (params?.compose) {
      openNewForm();
    } else if (typeof params?.editId === 'string' && state.items.length > 0) {
      const target = state.items.find((item) => item.id === params.editId);
      if (target) openEditForm(target);
    }
  }, [params?.compose, params?.editId, state.items, openNewForm, openEditForm]);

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

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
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
        ...(editingId ? { id: editingId } : {}),
        title: title.trim(),
        content: content.trim(),
        category,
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
          <label
            className="pm-switch-label"
            title="Automatically inject pinned and relevant memories into prompts"
          >
            <Switch
              checked={state.autoInject}
              aria-label="Auto-Inject project memories"
              onCheckedChange={(checked) => void onToggleAutoInject(projectId, checked)}
            />
            <span>Auto-Inject</span>
          </label>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={refreshing}
            title="Refresh memories"
            aria-label="Refresh memories"
            onClick={() => void handleManualRefresh()}
          >
            <RefreshCw size={13} className={refreshing ? 'pm-spin' : undefined} aria-hidden="true" />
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
            <button
              type="button"
              className="pm-icon-btn pm-search-clear"
              onClick={() => setSearch('')}
              title="Clear search"
              aria-label="Clear search"
            >
              <X size={11} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Main Area */}
      <div className="pm-studio-main">
        {state.error && (
          <div className="pm-error-banner" role="alert">
            <AlertCircle size={14} aria-hidden="true" />
            <span>{state.error}</span>
          </div>
        )}

        {/* Inline Add / Edit Form */}
        {formOpen && (
          <form className="pm-card pm-form-card" onSubmit={(e) => void handleSubmit(e)}>
            <div className="pm-form-header">
              <span className="pm-form-heading">
                {editingId ? 'Edit Memory' : 'New Project Memory'}
              </span>
              <button
                type="button"
                className="pm-icon-btn"
                onClick={() => {
                  setFormOpen(false);
                  resetForm();
                }}
                title="Close form"
                aria-label="Close form"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>

            <div className="pm-form-row">
              <Input
                type="text"
                className="pm-form-title-input"
                value={title}
                aria-label="Memory title"
                onChange={(e) => setTitle(e.target.value)}
                placeholder='Title (e.g. "ESM Relative Imports" or "ADR-04: Auth Tokens")'
              />
              <div className="pm-tabs" role="radiogroup" aria-label="Memory category">
                {FORM_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="radio"
                    aria-checked={category === cat.id}
                    className="pm-tab-btn"
                    data-active={category === cat.id ? 'true' : 'false'}
                    onClick={() => setCategory(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              className="pm-textarea"
              value={content}
              aria-label="Memory content"
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                category === 'command'
                  ? 'Enter shell command and brief explanation...'
                  : 'Write the durable rule, decision, pitfall, or note...'
              }
            />

            <div className="pm-form-footer">
              <div className="pm-form-meta-inputs">
                <Input
                  type="text"
                  className="pm-tags-input"
                  value={tagsInput}
                  aria-label="Memory tags"
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="Tags (comma-separated)"
                />
                <label className="pm-checkbox-label">
                  <input
                    type="checkbox"
                    checked={pinned}
                    onChange={(e) => setPinned(e.target.checked)}
                  />
                  <span>Pin for auto-inject</span>
                </label>
              </div>

              <div className="pm-form-actions">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="pm-btn-sm"
                  onClick={() => {
                    setFormOpen(false);
                    resetForm();
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="default"
                  size="sm"
                  className="pm-btn-sm"
                  disabled={saving}
                >
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Memory'}
                </Button>
              </div>
            </div>
          </form>
        )}

        {/* Memory Cards */}
        {filteredItems.length === 0 ? (
          <div className="pm-empty-state">
            <BookOpen size={22} aria-hidden="true" />
            <div>
              {state.items.length === 0
                ? 'No project memories yet. Add rules, ADRs, pitfalls, or commands—or use /remember in chat.'
                : 'No memories match the current filter.'}
            </div>
            {state.items.length === 0 && !formOpen && (
              <Button
                type="button"
                variant="default"
                size="sm"
                className="pm-btn-sm"
                onClick={openNewForm}
              >
                <Plus size={12} aria-hidden="true" />
                <span>Create First Memory</span>
              </Button>
            )}
          </div>
        ) : (
          filteredItems.map((item) => (
            <article
              key={item.id}
              className="pm-card"
              data-pinned={item.pinned ? 'true' : 'false'}
            >
              <div className="pm-card-top">
                <div className="pm-card-heading">
                  <CategoryBadge category={item.category} Badge={Badge} />
                  <span className="pm-card-title">{item.title}</span>
                  {item.pinned && (
                    <span
                      className="pm-pinned-pill"
                      title="Pinned for automatic prompt injection"
                    >
                      <Pin size={11} aria-hidden="true" />
                      <span>Pinned</span>
                    </span>
                  )}
                </div>

                <div className="pm-card-actions">
                  <button
                    type="button"
                    className="pm-icon-btn"
                    title={item.pinned ? 'Unpin memory' : 'Pin memory'}
                    aria-label={item.pinned ? 'Unpin memory' : 'Pin memory'}
                    onClick={() => void handleTogglePin(item)}
                  >
                    <Pin
                      size={13}
                      className={item.pinned ? 'pm-icon-active' : undefined}
                      aria-hidden="true"
                    />
                  </button>
                  <button
                    type="button"
                    className="pm-icon-btn"
                    title="Edit memory"
                    aria-label="Edit memory"
                    onClick={() => openEditForm(item)}
                  >
                    <Pencil size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="pm-icon-btn pm-icon-btn-danger"
                    title="Delete memory"
                    aria-label="Delete memory"
                    onClick={() => void handleDelete(item)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {item.category === 'command' ? (
                <pre className="pm-code-block">{item.content}</pre>
              ) : (
                <div className="pm-card-content">{item.content}</div>
              )}

              <div className="pm-card-footer">
                <div className="pm-tags-row">
                  {item.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="pm-tag">
                      #{tag}
                    </Badge>
                  ))}
                </div>
                <span className="pm-updated-at">{formatShortDate(item.updatedAt)}</span>
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
