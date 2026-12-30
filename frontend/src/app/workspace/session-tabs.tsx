/**
 * @file 渲染会话顶栏内容切换标签页（对话、追踪、产物）。
 * @implementation 提供符合 ARIA tablist 规范的键盘方向键导航、工具/产物计数角标与统一 shadcn AppTooltip 悬浮提示。
 * @updated 2026-12-29T21:32:00-08:00
 */
import { Activity, FileText, MessagesSquare } from 'lucide-react';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

const TABS = [
  { id: 'conversation', labelKey: 'tab.conversation', Icon: MessagesSquare },
  { id: 'trace', labelKey: 'tab.trace', Icon: Activity },
  { id: 'artifacts', labelKey: 'section.artifacts', Icon: FileText },
] as const;

export type WorkspaceSessionTabId = (typeof TABS)[number]['id'];

export function WorkspaceSessionTabs({
  sessionContentId,
  tab,
  toolCount,
  artifactCount,
  numberFormat,
  onSelectTab,
}: {
  sessionContentId: string;
  tab: WorkspaceSessionTabId;
  toolCount: number;
  artifactCount: number;
  numberFormat: Intl.NumberFormat;
  onSelectTab: (id: WorkspaceSessionTabId) => void;
}) {
  const { t } = useUiTranslation('workbench');
  return (
    <div
      role="tablist"
      className="session-tabs workspace-session-tabs"
      aria-label={t('session.content')}
    >
      {TABS.map(({ id, labelKey, Icon }) => {
        const label = t(labelKey);
        return (
          <AppTooltip key={id} content={label} side="bottom">
            <button
              type="button"
              role="tab"
              className="session-tab"
              id={`${sessionContentId}-${id}`}
              aria-controls={`${sessionContentId}-panel`}
              aria-selected={tab === id}
              aria-label={label}
              aria-description={
                id === 'trace'
                  ? t('tab.toolCount', { count: toolCount })
                  : id === 'artifacts'
                    ? t('tab.artifactCount', { count: artifactCount })
                    : undefined
              }
              tabIndex={tab === id ? 0 : -1}
              onClick={() => onSelectTab(id)}
              onKeyDown={(event) => {
                const index = TABS.findIndex((item) => item.id === id);
                const indexes: Record<string, number> = {
                  ArrowLeft: (index - 1 + TABS.length) % TABS.length,
                  ArrowRight: (index + 1) % TABS.length,
                  Home: 0,
                  End: TABS.length - 1,
                };
                const next = TABS[indexes[event.key] ?? -1];
                if (!next) return;
                event.preventDefault();
                document.getElementById(`${sessionContentId}-${next.id}`)?.focus();
                onSelectTab(next.id);
              }}
            >
              <Icon aria-hidden="true" />
              {id === 'trace' && toolCount ? (
                <span className="tab-count" aria-hidden="true">
                  {numberFormat.format(toolCount)}
                </span>
              ) : null}
              {id === 'artifacts' && artifactCount ? (
                <span className="tab-count" aria-hidden="true">
                  {numberFormat.format(artifactCount)}
                </span>
              ) : null}
            </button>
          </AppTooltip>
        );
      })}
    </div>
  );
}
