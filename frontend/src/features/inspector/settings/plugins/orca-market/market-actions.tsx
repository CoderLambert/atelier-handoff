/**
 * @file Orca 静态报告的转换预览与项目 MCP 导入入口。
 * @implementation Shows editor file scope and offers pinned installation, alongside local adapter and MCP import actions.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { useState } from 'react';
import { orcaEditorScopeKeys } from '@shared/plugins/orca-conversion';
import { orcaLocalSource } from '@shared/plugins/orca-catalog';
import type { OrcaReport } from '@shared/plugins/orca-market';
import { Button } from '@components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation, translateDynamic } from '@/i18n';
import type { verifiedAdapter } from './verified-adapters';

export interface MarketHandoff {
  projects: readonly { id: string; name: string }[];
  activeProjectId?: string;
  onInstall: (source: string) => void;
  onImport: (projectId: string, text: string) => void;
}
export function MarketActions({
  report,
  local,
  projects,
  activeProjectId,
  onInstall,
  onImport,
}: MarketHandoff & { report: OrcaReport; local: ReturnType<typeof verifiedAdapter> }) {
  const { t } = useUiTranslation('plugins');
  const [selection, setSelection] = useState(
    activeProjectId ?? (projects.length === 1 ? projects[0]?.id : undefined),
  );
  const conversion = report.conversion;
  if (local)
    return (
      <Button type="button" size="sm" onClick={() => onInstall(orcaLocalSource(local.directory))}>
        {t('market.localPreview')}
      </Button>
    );
  if (conversion.kind === 'editor')
    return (
      <div className="space-y-2">
        <p className="text-muted-foreground text-xs">{t(orcaEditorScopeKeys[conversion.editor])}</p>
        <Button type="button" size="sm" onClick={() => onInstall('orca:' + report.url)}>
          {t('market.preview')}
        </Button>
      </div>
    );
  if (conversion.kind === 'theme' || conversion.kind === 'panel')
    return (
      <Button type="button" size="sm" onClick={() => onInstall('orca:' + report.url)}>
        {t('market.preview')}
      </Button>
    );
  if (conversion.kind === 'unsupported') {
    const key = 'market.reason.' + conversion.reason.replaceAll('_', '.');
    const translated = translateDynamic('plugins', key);
    return (
      <p className="settings-notice text-sm">
        {translated === key ? conversion.reason : translated}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-xs">{t('market.mcpInfo')}</p>
      <div className="flex items-center gap-2">
        <Select value={selection ?? ''} onValueChange={setSelection}>
          <SelectTrigger aria-label={t('market.project')}>
            <SelectValue placeholder={t('market.project')} />
          </SelectTrigger>
          <SelectContent>
            {projects.map((project) => (
              <SelectItem key={project.id} value={project.id}>
                {project.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          disabled={!projects.some((p) => p.id === selection)}
          onClick={() => {
            if (selection) onImport(selection, conversion.text);
          }}
        >
          {t('market.import')}
        </Button>
      </div>
    </div>
  );
}
