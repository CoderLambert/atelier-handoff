/**
 * @file 项目级执行专家的首次信任确认弹窗。
 * @implementation 展示仓库相对路径、内容哈希与硬性红线，确认后按哈希记录信任，避免未受信任仓库执行专家静默挂载。
 * @updated 2026-12-11T04:44:00-08:00
 */
import { ShieldAlert } from 'lucide-react';
import type { AdvisorCatalogItem } from '@shared/advisors';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';

export function AdvisorTrustDialog({
  advisor,
  onCancel,
  onConfirm,
}: {
  advisor: AdvisorCatalogItem | null;
  onCancel: () => void;
  onConfirm: (advisor: AdvisorCatalogItem) => void;
}) {
  const { t } = useUiTranslation('chat');

  return (
    <Dialog open={Boolean(advisor)} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert aria-hidden="true" className="size-4 text-warning-foreground" />
            <span>{t('advisors.trustTitle')}</span>
          </DialogTitle>
          <DialogDescription>{t('advisors.trustDescription')}</DialogDescription>
        </DialogHeader>

        {advisor ? (
          <div className="max-h-72 space-y-3 overflow-y-auto text-xs">
            <div className="space-y-1 rounded-lg border border-border-subtle bg-sidebar p-3 font-mono">
              <div>
                <span className="font-sans text-muted-foreground">{t('advisors.trustPath')}</span>
                <span>{advisor.sourcePath ?? advisor.id}</span>
              </div>
              <div>
                <span className="font-sans text-muted-foreground">{t('advisors.trustHash')}</span>
                <span>#{advisor.hash}</span>
              </div>
            </div>
            <div>
              <div className="mb-1 font-medium text-foreground">{t('advisors.criticalRules')}</div>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                {advisor.sections.criticalRules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t('advisors.trustCancel')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (advisor) onConfirm(advisor);
            }}
          >
            {t('advisors.trustConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
