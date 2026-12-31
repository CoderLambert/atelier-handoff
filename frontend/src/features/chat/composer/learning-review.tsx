/**
 * @file 复核项目学习的授权、建议和纠正操作。
 * @implementation 绑定用户看到的版本与模型路线，区分替换本项目偏好与覆盖个人默认值，禁止纠正时挤掉第三项。
 * @updated 2027-01-01T01:46:00+08:00
 */
import { useState } from 'react';
import type { LearningAction, LearningView } from '@shared/memory/learning';
import {
  personalChoiceSchema,
  personalDimension,
  type PersonalChoice,
} from '@shared/memory/personal';
import { Button } from '@components/ui/button';
import { DialogFooter } from '@components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';

export type LearningIntent =
  | { action: 'enable' | 'disable' }
  | { action: 'correct' | 'accept' | 'forget' | 'dismiss'; choice: PersonalChoice }
  | { action: 'undo'; choice: PersonalChoice; previous?: PersonalChoice };

function confirmed(
  view: LearningView,
  intent: LearningIntent,
  replacement?: PersonalChoice,
): LearningAction | undefined {
  const base = { revision: view.revision, confirmed: true } as const;
  switch (intent.action) {
    case 'enable':
      return view.route && view.model
        ? { ...base, action: 'enable', route: view.route }
        : undefined;
    case 'disable':
      return { ...base, action: 'disable' };
    case 'correct':
      return replacement
        ? { ...base, action: 'correct', choice: intent.choice, replacement }
        : undefined;
    case 'accept': {
      const candidate = view.candidates.find((item) => item.choice === intent.choice);
      if (!candidate) return undefined;
      return {
        ...base,
        action: 'accept',
        choice: intent.choice,
        ...(candidate.conflict ? { conflict: candidate.conflict } : {}),
      };
    }
    case 'undo':
      return intent.previous
        ? { ...base, action: 'correct', choice: intent.choice, replacement: intent.previous }
        : { ...base, action: 'forget', choice: intent.choice };
    default:
      return { ...base, action: intent.action, choice: intent.choice };
  }
}

export function LearningReview({
  view,
  intent,
  busy,
  cancel,
  save,
}: {
  view: LearningView;
  intent: LearningIntent;
  busy: boolean;
  cancel: () => void;
  save: (input: LearningAction) => void;
}) {
  const { t } = useUiTranslation('chat');
  const [replacement, setReplacement] = useState<PersonalChoice>();
  const label = (choice: PersonalChoice) => t(`personal.choice.${choice}`);
  const input = confirmed(view, intent, replacement);
  const conflict = input?.action === 'accept' ? input.conflict : undefined;
  const alternatives =
    intent.action === 'correct'
      ? personalChoiceSchema.options.filter(
          (choice) =>
            choice !== intent.choice &&
            !view.choices.some(
              (other) =>
                other !== intent.choice && personalDimension(other) === personalDimension(choice),
            ),
        )
      : [];
  function description() {
    if (!input) return null;
    switch (input.action) {
      case 'enable':
        return (
          <>
            <p>{t('learning.scope', { model: view.model ?? '' })}</p>
            <p>{t('learning.limit')}</p>
          </>
        );
      case 'disable':
        return <p>{t('learning.stop')}</p>;
      case 'accept': {
        const choice = label(input.choice);
        return (
          <p>
            {conflict
              ? t(view.choices.includes(conflict) ? 'learning.replace' : 'learning.override', {
                  previous: label(conflict),
                  choice,
                })
              : t('learning.use', { choice })}
          </p>
        );
      }
      case 'correct':
        return (
          <p>
            {t('learning.replace', {
              previous: label(input.choice),
              choice: label(input.replacement),
            })}
          </p>
        );
      case 'dismiss':
      case 'forget':
        return (
          <p>
            {t(input.action === 'dismiss' ? 'learning.dismissHint' : 'learning.forgetHint', {
              choice: label(input.choice),
            })}
          </p>
        );
    }
  }
  return (
    <>
      <div className="grid min-h-0 gap-3 overflow-y-auto px-1 text-sm">
        {intent.action === 'correct' && (
          <>
            <p>{t('learning.original', { choice: label(intent.choice) })}</p>
            <Select
              disabled={busy}
              value={replacement ?? ''}
              onValueChange={(value) => {
                const next = alternatives.find((choice) => choice === value);
                if (next) setReplacement(next);
              }}
            >
              <SelectTrigger aria-label={t('learning.select')}>
                <SelectValue placeholder={t('learning.select')} />
              </SelectTrigger>
              <SelectContent>
                {alternatives.map((choice) => (
                  <SelectItem key={choice} value={choice}>
                    {label(choice)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        )}
        {description()}
        {((conflict && view.choices.includes(conflict)) ||
          input?.action === 'dismiss' ||
          input?.action === 'forget' ||
          input?.action === 'correct') && (
          <p className="text-muted-foreground">{t('learning.suppress')}</p>
        )}
      </div>
      <DialogFooter className="shrink-0">
        <Button variant="outline" disabled={busy} onClick={cancel}>
          {t('review.cancel')}
        </Button>
        <Button
          disabled={busy || !input}
          onClick={() => {
            if (input) save(input);
          }}
        >
          {t(busy ? 'personal.saving' : `learning.confirm.${intent.action}`)}
        </Button>
      </DialogFooter>
    </>
  );
}
