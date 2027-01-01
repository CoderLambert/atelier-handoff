/**
 * @file 显示空会话的提示和可用起始操作。
 * @implementation 沿用会话类型及项目绑定条件选择现有欢迎入口。
 * @updated 2027-01-01T13:35:00+08:00
 */
import { Sparkles } from 'lucide-react';
import { useUiTranslation } from '@/i18n';

export function ConversationWelcome({
  sideChat,
  hasProject,
  onSelectPrompt,
  onBindProject,
}: {
  sideChat?: boolean;
  hasProject: boolean;
  onSelectPrompt?: (text: string) => void;
  onBindProject?: () => void;
}) {
  const { t } = useUiTranslation('chat');
  return (
    <div className="welcome">
      <div className="welcome-badge" aria-hidden="true">
        <Sparkles />
      </div>
      <h2>{t(sideChat ? 'sideChat.welcomeTitle' : 'conversation.welcomeTitle')}</h2>
      <p>{t(sideChat ? 'sideChat.welcomeHelp' : 'conversation.welcomeHelp')}</p>
      {!sideChat && onSelectPrompt ? (
        <div className="welcome-prompts" role="group" aria-label={t('conversation.quickPrompts')}>
          {(
            [
              'conversation.promptExplore',
              'conversation.promptReview',
              'conversation.promptPlan',
              'conversation.promptDebug',
            ] as const
          ).map((key) => {
            const promptText = t(key);
            return (
              <button
                key={key}
                type="button"
                className="welcome-prompt-chip"
                onClick={() => onSelectPrompt?.(promptText)}
              >
                {promptText}
              </button>
            );
          })}
        </div>
      ) : !sideChat && !hasProject && onBindProject ? (
        <div className="welcome-prompts" role="group" aria-label={t('conversation.quickPrompts')}>
          <button type="button" className="welcome-prompt-chip" onClick={onBindProject}>
            {t('conversation.bindProjectChip')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
