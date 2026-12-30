/**
 * @file examples/plugins/project-memory/src/client/studio/MemoryCardList.tsx
 * @implementation Project Memory 记忆卡片列表与空状态组件。
 * @updated 2026-12-29T22:45:00-08:00
 */

import { BookOpen, Pencil, Pin, Plus, Trash2 } from 'lucide-react';
import { formatShortDate, type HostUiComponents, type MemoryItem } from '../types';
import { CategoryBadge } from './CategoryBadge';
import { HostTooltip } from '../host-tooltip';

export interface MemoryCardListProps {
  readonly filteredItems: readonly MemoryItem[];
  readonly totalItemsCount: number;
  readonly formOpen: boolean;
  readonly ui: Pick<HostUiComponents, 'Badge' | 'Button'>;
  readonly onOpenNewForm: () => void;
  readonly onTogglePin: (item: MemoryItem) => Promise<void>;
  readonly onEdit: (item: MemoryItem) => void;
  readonly onDelete: (item: MemoryItem) => Promise<void>;
}

export function MemoryCardList({
  filteredItems,
  totalItemsCount,
  formOpen,
  ui,
  onOpenNewForm,
  onTogglePin,
  onEdit,
  onDelete,
}: MemoryCardListProps) {
  const { Badge, Button } = ui;
  const state = { items: { length: totalItemsCount } };
  const openNewForm = onOpenNewForm;
  const handleTogglePin = onTogglePin;
  const openEditForm = onEdit;
  const handleDelete = onDelete;
  return (
    <>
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
          <article key={item.id} className="pm-card" data-pinned={item.pinned ? 'true' : 'false'}>
            <div className="pm-card-top">
              <div className="pm-card-heading">
                <CategoryBadge category={item.category} Badge={Badge} />
                <span className="pm-card-title">{item.title}</span>
                {item.pinned && (
                  <HostTooltip content="Pinned for automatic prompt injection">
                    <span className="pm-pinned-pill">
                      <Pin size={11} aria-hidden="true" />
                      <span>Pinned</span>
                    </span>
                  </HostTooltip>
                )}
              </div>

              <div className="pm-card-actions">
                <HostTooltip content={item.pinned ? 'Unpin memory' : 'Pin memory'}>
                  <button
                    type="button"
                    className="pm-icon-btn"
                    aria-label={item.pinned ? 'Unpin memory' : 'Pin memory'}
                    onClick={() => void handleTogglePin(item)}
                  >
                    <Pin
                      size={13}
                      className={item.pinned ? 'pm-icon-active' : undefined}
                      aria-hidden="true"
                    />
                  </button>
                </HostTooltip>
                <HostTooltip content="Edit memory">
                  <button
                    type="button"
                    className="pm-icon-btn"
                    aria-label="Edit memory"
                    onClick={() => openEditForm(item)}
                  >
                    <Pencil size={13} aria-hidden="true" />
                  </button>
                </HostTooltip>
                <HostTooltip content="Delete memory">
                  <button
                    type="button"
                    className="pm-icon-btn pm-icon-btn-danger"
                    aria-label="Delete memory"
                    onClick={() => void handleDelete(item)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </HostTooltip>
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
    </>
  );
}
