/**
 * @file 规则表单中的本地证据与聊天复核入口。
 * @implementation 以纯文本呈现可复核的片段和适用范围，明确部分覆盖与草稿边界。
 * @updated 2026-12-31T23:38:00+08:00
 */
import type { HostUiComponents } from '../types';
import type { useRuleAdvisor } from './use-rule-advisor';

interface Props {
  advisor: ReturnType<typeof useRuleAdvisor>;
  Button: HostUiComponents['Button'];
  saving: boolean;
}

export function RuleAdvisor({ advisor, Button, saving }: Props) {
  const { advice, blocked, copy, chat, changed, confirming, checking, privacy } = advisor;
  return (
    <section className="pm-rule-advisor" aria-label={copy.heading}>
      <div className="pm-form-footer">
        <strong>{copy.heading}</strong>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={!advisor.canCheck || saving}
          onClick={advisor.check}
        >
          {checking ? copy.checking : copy.check}
        </Button>
      </div>
      <div role="status" className="pm-rule-evidence">
        {changed && <strong>{copy.changed}</strong>}
        {blocked && <strong>{blocked}</strong>}
        {advice === null && <span>{copy.unavailable}</span>}
        {!advice && !advisor.canCheck && !checking && <span>{copy.empty}</span>}
        {advice?.partial && <span>{copy.partial}</span>}
        {advice && !advice.partial && !advice.matches.length && <span>{copy.clear}</span>}
        {advice?.matches.map(({ relation, kind, source, line, excerpt, paths }, index) => (
          <div key={`${source}:${line}:${index}`} className="pm-rule-match">
            <strong>{copy[relation]}</strong> · {copy[kind]}
            <div className="pm-suggestion-detail">
              {source}
              {line > 0 && `:${line}`}
            </div>
            {paths.length > 0 && <div className="pm-suggestion-detail">{paths.join(', ')}</div>}
            <div className="pm-suggestion-text">{excerpt}</div>
          </div>
        ))}
        {confirming && !blocked && advice && <span>{copy.confirm}</span>}
        {chat && chat !== 'pending' && <span>{copy[chat]}</span>}
      </div>
      <div className="pm-rule-chat">
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={!advisor.canReview || saving}
          onClick={() => void advisor.review()}
        >
          {copy.ai}
        </Button>
        <span className="pm-suggestion-detail">{privacy || copy.hint}</span>
      </div>
    </section>
  );
}
