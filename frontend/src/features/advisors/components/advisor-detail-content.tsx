/**
 * @file 专家顾问的领域图标映射与结构化详情内容（核心职责、硬性红线与检查清单）。
 * @implementation 供宽版选择器右侧预览栏与已挂载清单弹窗复用，统一排版与无双圆点清单渲染。
 * @updated 2026-12-11T05:17:00-08:00
 */
import {
  BarChart3,
  CheckCircle2,
  Code2,
  FlaskConical,
  Layout,
  Lightbulb,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AdvisorCatalogItem } from '@shared/advisors';
import { useUiTranslation } from '@/i18n';
import { parseAdvisorChecklistItem } from '../advisor-ui-model';

export function AdvisorDomainIcon({ domain, className }: { domain: string; className?: string }) {
  switch (domain) {
    case 'engineering':
      return <Code2 aria-hidden="true" className={className} />;
    case 'security':
      return <ShieldCheck aria-hidden="true" className={className} />;
    case 'design':
      return <Layout aria-hidden="true" className={className} />;
    case 'product':
      return <Lightbulb aria-hidden="true" className={className} />;
    case 'analytics':
      return <BarChart3 aria-hidden="true" className={className} />;
    case 'testing':
      return <FlaskConical aria-hidden="true" className={className} />;
    default:
      return <Sparkles aria-hidden="true" className={className} />;
  }
}

export function AdvisorDetailSections({
  advisor,
  showMission = true,
  compact = false,
}: {
  advisor: AdvisorCatalogItem;
  showMission?: boolean;
  compact?: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const rules = advisor.sections.criticalRules.map((rule) =>
    rule.trim().replace(/^(?:[•·\-*]\s*)+/, ''),
  );
  const checklist = advisor.sections.checklist.map(parseAdvisorChecklistItem);

  return (
    <div className={compact ? 'space-y-3.5 text-xs' : 'space-y-4 text-xs'}>
      {showMission && advisor.sections.mission ? (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold text-foreground">{t('advisors.mission')}</h4>
          <p className="leading-relaxed text-muted-foreground">{advisor.sections.mission}</p>
        </section>
      ) : null}

      {rules.length > 0 ? (
        <section className={showMission ? 'border-t border-border-subtle pt-3' : undefined}>
          <h4 className="mb-2 text-xs font-semibold text-foreground">
            {t('advisors.criticalRules')}
          </h4>
          <ul className="m-0 list-none space-y-1.5 p-0">
            {rules.map((rule) => (
              <li
                key={rule}
                className="flex items-start gap-2 leading-relaxed text-muted-foreground"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/60"
                />
                <span className="min-w-0 flex-1">{rule}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {checklist.length > 0 ? (
        <section className="border-t border-border-subtle pt-3">
          <h4 className="mb-2 text-xs font-semibold text-foreground">{t('advisors.checklist')}</h4>
          <ul className="m-0 list-none space-y-2 p-0">
            {checklist.map((entry, idx) => (
              <li
                key={`${entry.tag ?? 'item'}-${idx}`}
                className="flex items-start gap-2 leading-relaxed text-muted-foreground"
              >
                <CheckCircle2
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0 text-primary"
                />
                <div className="min-w-0 flex-1">
                  {entry.tag ? (
                    <span className="mr-1.5 inline-flex items-center rounded-md bg-selected px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                      {entry.tag}
                    </span>
                  ) : null}
                  <span>{entry.text}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
