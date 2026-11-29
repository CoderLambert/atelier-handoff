/**
 * @file 提供指定范围的 SkillHub 市场弹窗。
 * @implementation 根据应用级或项目范围显示安装目标和修改状态，并将范围传给市场内容组件。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { useUiTranslation } from '@/i18n';
import { useIsMutating } from '@tanstack/react-query';
import { extensionKeys, type ExtensionScope, type StartInstalledSkill } from './api';
import { FeatureDialog } from './components';
import { SkillHubMarket } from './skillhub-market';

export function SkillMarket({
  scope,
  projectName,
  onClose,
  onSaved,
  onStartSkill,
}: {
  scope: ExtensionScope;
  projectName?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  onStartSkill?: StartInstalledSkill;
}) {
  const { t } = useUiTranslation('extensions');
  const busy = useIsMutating({ mutationKey: extensionKeys.mutations(scope) }) > 0;
  return (
    <FeatureDialog
      title={t('market.title')}
      className="market-catalog-dialog"
      description={
        scope.type === 'global'
          ? t('globalSkills.scope')
          : t('market.installTo', { name: projectName ?? scope.projectId })
      }
      busy={busy}
      onClose={onClose}
    >
      <div className="market-catalog-content">
        <SkillHubMarket scope={scope} onSaved={onSaved} onStartSkill={onStartSkill} />
      </div>
    </FeatureDialog>
  );
}
