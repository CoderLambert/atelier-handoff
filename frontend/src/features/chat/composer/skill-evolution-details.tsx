/**
 * @file 对照技能提炼草案、来源任务和可恢复的上版正文。
 * @implementation 用宿主 DiffBlock 展示本机计算的编辑差异和反向撤销差异，受保护目标只允许复制建议。
 * @updated 2027-01-01T02:06:00+08:00
 */
import { useState } from 'react';
import { createTwoFilesPatch } from 'diff';
import type { SkillEvolutionView, SkillProposal } from '@shared/memory/skill-evolution';
import { DiffBlock } from '@components/code/diff-block';
import { Button } from '@components/ui/button';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';

type History = SkillEvolutionView['history'][number];
export function canPublish(proposal: SkillProposal) {
  return proposal.source === 'generated' && proposal.kind !== 'protected';
}

function TextDiff({ before, after }: { before: string; after: string }) {
  const diff = createTwoFilesPatch('SKILL.md', 'SKILL.md', before, after);
  return <DiffBlock diff={diff} filePath="SKILL.md" />;
}

function CopySuggestion({ text }: { text: string }) {
  const { t } = useUiTranslation('chat');
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await writeClipboardText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }
  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" onClick={() => void copy()}>
        {t('evolution.copy')}
      </Button>
      {state === 'copied' && <span role="status">{t('evolution.copied')}</span>}
      {state === 'failed' && <span role="alert">{t('evolution.copyFailed')}</span>}
    </div>
  );
}

export function ProposalDetails({
  proposal,
  body,
  edit,
  disabled,
}: {
  proposal: SkillProposal;
  body: string;
  edit: (text: string) => void;
  disabled: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const editable = canPublish(proposal);
  return (
    <>
      <h3 className="font-medium">
        {proposal.name} · {t(`evolution.source.${proposal.source}`)}
        {proposal.version > 0 && <> · {t('evolution.version', { version: proposal.version })}</>}
      </h3>
      <p>{proposal.description}</p>
      <p className="text-xs text-muted-foreground">
        {t('evolution.runs', { runs: proposal.runs.join(' · ') })}
      </p>
      {editable ? (
        <label className="grid gap-1">
          {t('evolution.body')}
          <Textarea
            maxLength={2000}
            value={body}
            disabled={disabled}
            onChange={(event) => edit(event.target.value)}
          />
          <span className="text-xs text-muted-foreground">{t('evolution.limit')}</span>
        </label>
      ) : (
        <>
          <p>{t('evolution.noWrite')}</p>
          {!proposal.before && <p>{t('evolution.append')}</p>}
          <CopySuggestion text={proposal.draft} />
        </>
      )}
      <TextDiff before={proposal.before} after={body.trim()} />
      {editable && <p>{t('evolution.disclosure')}</p>}
    </>
  );
}

export function VersionDetails({ item }: { item: History }) {
  const { t } = useUiTranslation('chat');
  return (
    <>
      <h3 className="font-medium">
        {item.name} · {t('evolution.version', { version: item.version })}
      </h3>
      <p>{t('evolution.record', { versions: item.versions.join(' · ') })}</p>
      {!item.editable || item.archived ? (
        <p>{t('evolution.locked')}</p>
      ) : item.before ? (
        <>
          <p>{t('evolution.restore')}</p>
          <TextDiff before={item.after} after={item.before} />
        </>
      ) : (
        <>
          <p>{t('evolution.archive')}</p>
          <p className="whitespace-pre-wrap">{item.after}</p>
        </>
      )}
    </>
  );
}
