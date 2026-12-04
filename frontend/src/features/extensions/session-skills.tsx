/**
 * @file 提供会话 Skill 限制和草稿选择界面。
 * @implementation 将草稿与可用技能分组，保留运行记录、失效原因和会话策略。
 * @updated 2026-11-29T00:00:00+08:00
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';
import type { SkillInheritanceItem } from '@shared/extensions/skill-inheritance';
import type { ExtensionSelection, Run } from '@shared/types';
import {
  policies,
  SkillAvailability,
  SkillAvailabilityFeedback,
  SkillPolicySelect,
  skillSources,
} from './inheritance/controls';
import { canRestrictSkill, isCurrentSkillSelection, recordedOnRun } from './inheritance/model';
import type { useSessionSkills } from './use-session-skills';
import './inheritance/inheritance.css';

type SessionSkills = ReturnType<typeof useSessionSkills>;

function SkillDescription({ description }: { description: string }) {
  const { t } = useUiTranslation('extensions');
  const id = useId();
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const element = paragraph.current;
    if (!element) return;
    const measure = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
      setOverflowing(element.scrollHeight > lineHeight * 2 + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [description]);

  return (
    <div className="session-skills-description">
      <p ref={paragraph} id={id} data-expanded={expanded}>
        {description}
      </p>
      {overflowing || expanded ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {t(expanded ? 'inheritance.showLessDescription' : 'inheritance.showFullDescription')}
        </Button>
      ) : null}
    </div>
  );
}

function SkillGroup({ title, children }: { title: string; children: ReactNode }) {
  const heading = useId();
  return (
    <section className="session-skills-group" aria-labelledby={heading}>
      <h3 id={heading}>{title}</h3>
      <ul role="list">{children}</ul>
    </section>
  );
}

function SessionSkillRow({
  item,
  selection,
  recorded,
  disabled,
  controlsDisabled,
  canChangePolicy,
  onRemove,
  onPolicyChange,
}: {
  item: SkillInheritanceItem;
  selection?: ExtensionSelection;
  recorded?: boolean;
  disabled: boolean;
  controlsDisabled: boolean;
  canChangePolicy: boolean;
  onRemove: () => void;
  onPolicyChange: (mode: SkillInheritanceItem['override']) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const names = { name: item.name, source: t(skillSources[item.source]) };
  const stale = selection && !isCurrentSkillSelection(selection, item);
  return (
    <li className="session-skills-row">
      <div className="session-skills-details">
        <SkillAvailability item={item} showName />
        <p className="session-skills-meta">
          <span>{names.source}</span>
          {item.source === 'atelier' ? (
            <span>{t('inheritance.version', { version: item.version })}</span>
          ) : null}
          {recorded ? <Badge variant="info">{t('inheritance.recordedOnRun')}</Badge> : null}
          {stale ? <Badge variant="warning">{t('inheritance.sessionStaleBadge')}</Badge> : null}
        </p>
        {item.description ? <SkillDescription description={item.description} /> : null}
        {stale ? <p className="session-skills-stale">{t('inheritance.draftStale')}</p> : null}
      </div>
      <div className="session-skills-actions">
        {selection ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={disabled}
            aria-label={t('inheritance.removeFromDraftLabel', names)}
            onClick={onRemove}
          >
            {t('inheritance.removeFromDraft')}
          </Button>
        ) : null}
        {canChangePolicy ? (
          <SkillPolicySelect
            value={item.override}
            label={t('inheritance.sessionPolicy', names)}
            disabled={controlsDisabled || !canRestrictSkill(item)}
            options={[
              { value: 'follow', label: t('inheritance.sessionFollow') },
              { value: 'off', label: t(policies.off) },
              ...(item.mode === 'auto' || item.override === 'manual'
                ? [{ value: 'manual' as const, label: t(policies.manual), disabled: !item.manual }]
                : []),
            ]}
            onChange={onPolicyChange}
          />
        ) : null}
      </div>
    </li>
  );
}

export function SessionSkillsControl({
  skills,
  activeRun,
  disabled,
  onCloseFocus,
  canChangePolicy = true,
}: {
  skills: SessionSkills;
  activeRun?: Run;
  disabled: boolean;
  onCloseFocus: () => void;
  canChangePolicy?: boolean;
}) {
  const { t } = useUiTranslation('extensions');
  const title = useRef<HTMLHeadingElement>(null);
  const { query, update } = skills;
  const controlsDisabled = disabled || update.saving || !query.isSuccess || query.isFetching;
  const draft: SkillInheritanceItem[] = [];
  const available: SkillInheritanceItem[] = [];
  const unavailable: SkillInheritanceItem[] = [];
  const selections = new Map(skills.draftSkills.map((selection) => [selection.id, selection]));
  const missingIds = new Set(skills.missing.map(({ id }) => id));
  let availableCount = 0;
  for (const item of skills.byId.values()) {
    if (item.effective !== 'off') availableCount += 1;
    if (selections.has(item.id)) draft.push(item);
    else if (item.effective !== 'off') available.push(item);
    else unavailable.push(item);
  }
  const draftCount = selections.size + missingIds.size;
  function changeDraft(action: (id: string) => void, id: string) {
    // The focused row moves between groups or disappears after a draft change.
    title.current?.focus({ preventScroll: true });
    action(id);
  }
  const row = (item: SkillInheritanceItem) => (
    <SessionSkillRow
      key={item.id}
      item={item}
      selection={selections.get(item.id)}
      recorded={recordedOnRun(item, activeRun?.extensions)}
      disabled={disabled}
      controlsDisabled={controlsDisabled}
      canChangePolicy={canChangePolicy}
      onRemove={() => changeDraft(skills.remove, item.id)}
      onPolicyChange={(mode) => update.save({ type: 'session', id: item.id, mode })}
    />
  );

  return (
    <Dialog open={skills.open} onOpenChange={skills.setOpen}>
      <DialogContent
        className="session-skills-dialog"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onCloseFocus();
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          title.current?.focus();
        }}
      >
        <DialogHeader className="session-skills-header">
          <DialogTitle ref={title} tabIndex={-1}>
            {t('inheritance.sessionTitle')}
          </DialogTitle>
          <DialogDescription>{t('inheritance.sessionDescription')}</DialogDescription>
          {query.isSuccess ? (
            <div className="session-skills-summary">
              <Badge variant="secondary">
                {t('inheritance.sessionAvailableTotal', { total: availableCount })}
              </Badge>
              <Badge variant="outline">
                {t('inheritance.sessionDraftTotal', { total: draftCount })}
              </Badge>
            </div>
          ) : null}
          {activeRun ? (
            <p className="text-xs text-muted-foreground">{t('inheritance.activeRun')}</p>
          ) : null}
        </DialogHeader>
        <div className="session-skills-scroll">
          <SkillAvailabilityFeedback
            error={query.isError}
            loading={query.isPending}
            fetching={query.isFetching}
            reload={() => void query.refetch()}
            saveError={update.error}
            saving={update.saving}
          />
          {query.isSuccess ? (
            <>
              {draftCount ? (
                <SkillGroup title={t('inheritance.sessionDraftGroup')}>
                  {draft.map(row)}
                  {[...missingIds].map((id) => (
                    <li key={id} className="session-skills-row">
                      <div className="session-skills-details">
                        <code className="session-skills-name">{id}</code>
                        <Badge variant="warning">{t('inheritance.sessionStaleBadge')}</Badge>
                        <p className="session-skills-stale">{t('inheritance.draftStale')}</p>
                      </div>
                      <div className="session-skills-actions">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={disabled}
                          aria-label={t('inheritance.removeMissing', { id })}
                          onClick={() => changeDraft(skills.remove, id)}
                        >
                          {t('inheritance.removeFromDraft')}
                        </Button>
                      </div>
                    </li>
                  ))}
                </SkillGroup>
              ) : null}
              {available.length ? (
                <SkillGroup title={t('inheritance.sessionAvailableGroup')}>
                  {available.map(row)}
                </SkillGroup>
              ) : null}
              {unavailable.length ? (
                <SkillGroup title={t('inheritance.sessionUnavailableGroup')}>
                  {unavailable.map(row)}
                </SkillGroup>
              ) : null}
              {!skills.byId.size && !draftCount ? (
                <p className="text-sm text-muted-foreground">{t('inheritance.sessionEmpty')}</p>
              ) : null}
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DraftSessionSkills({
  skills,
  disabled,
}: {
  skills: SessionSkills;
  disabled: boolean;
}) {
  const { t } = useUiTranslation('extensions');
  if (!skills.draftSkills.length) return null;
  return (
    <div className="ext-chips" aria-label={t('inheritance.draftSkills')}>
      {skills.draftSkills.map((selection) => {
        const item = skills.byId.get(selection.id);
        if (!item) return null;
        const names = { name: item.name, source: t(skillSources[item.source]) };
        const stale = !isCurrentSkillSelection(selection, item);
        return (
          <Badge key={item.id} variant={stale ? 'warning' : 'secondary'}>
            <span className="min-w-0">
              <strong>{item.name}</strong> · {names.source}
              {stale ? <small className="block">{t('inheritance.draftStale')}</small> : null}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={disabled}
              aria-label={t('inheritance.removeFromDraftLabel', names)}
              onClick={() => skills.remove(item.id)}
            >
              <X aria-hidden="true" />
            </Button>
          </Badge>
        );
      })}
    </div>
  );
}
