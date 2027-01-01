/**
 * @file 提供智能体列表与编辑器复用的基础 UI 子组件。
 * @implementation 封装字段标签、卡片分组与状态展示元素，供 agents 视图复用。
 * @updated 2027-01-02T01:20:33+08:00
 */
import { useUiTranslation } from '@/i18n';
import type { ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';

export function AgentDialog({
  title,
  description,
  busy = false,
  wide = false,
  onClose,
  onCloseAutoFocus,
  children,
}: {
  title: string;
  description: string;
  busy?: boolean;
  wide?: boolean;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className={`agent-dialog${wide ? ' agent-dialog-wide' : ''}`}
        showCloseButton={!busy}
        aria-busy={busy}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function AgentProblems({ issues, label }: { issues: string[]; label?: string }) {
  const { t } = useUiTranslation('extensions');
  return issues.length ? (
    <div className="agent-problems" role="alert">
      <strong>{label ?? t('agentEditor.problems')}</strong>
      <ul>
        {[...new Set(issues)].map((issue) => (
          <li key={issue}>{issue}</li>
        ))}
      </ul>
    </div>
  ) : null;
}
