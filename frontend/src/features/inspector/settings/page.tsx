/**
 * @file 提供模型、本机引擎、语音、任务规划、布局、快捷操作、通知和诊断设置页面。
 * @implementation 组织设置分区导航、界面语言切换、构建版本信息展示、诊断包导出与配置加载壳层，并挂载各领域设置面板。
 * @updated 2027-01-01T13:39:00+08:00
 */
import { useUiTranslation, getTranslator, useUiLanguage } from '@/i18n';
import { useId, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bell,
  Cpu,
  Download,
  LayoutPanelLeft,
  ListChecks,
  Keyboard,
  LoaderCircle,
  Plug,
  Puzzle,
  Send,
  Settings2,
  Volume2,
} from 'lucide-react';
import { LocalEnginesPanel } from '@components/session-controls/local-engines';
import { Button } from '@components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { resolveDesktopFilesBridge as desktopFilesBridge } from '@/desktop-rpc/files';
import { useAppConfig } from '@/use-query/settings/use-app-config';
import { errorMessage } from '../shared';
import { WorkspaceLayoutForm, type WorkspaceLayoutFormProps } from '../workspace-layout-form';
import { WorktreeRootCard } from './worktree-root-card';
import { BuildInfoCard } from './build-info-card';
import { TaskPlanningSettings } from '../task-planning-settings';
import { NotificationSettings } from '../notification-settings';
import { ChannelSettings } from '../channel-settings';
import { GatewaySettingsForm } from './gateway-form';
import { VoiceSettingsPanel } from './voice-settings-panel';
import { PluginSettingsPanel } from './plugins/plugin-settings-panel';
import { ShortcutSettings } from '@features/shortcuts';
import type { SettingsSection } from '@/app/types';
import './page.css';

export type { SettingsSection } from '@/app/types';

export interface SettingsPageProps {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  layout: WorkspaceLayoutFormProps;
  onBack?: () => void;
}

function translatedSections() {
  const t = getTranslator('inspector');
  const shortcuts = getTranslator('shortcuts');
  const interop = getTranslator('interop');
  const plugins = getTranslator('plugins');
  return [
    {
      id: 'models',
      label: t('settings.models'),
      description: t('settings.modelsNavDescription'),
      icon: Plug,
    },
    {
      id: 'engines',
      label: interop('localTitle'),
      description: interop('localNav'),
      icon: Cpu,
    },
    {
      id: 'voice',
      label: t('settings.voice'),
      description: t('settings.voiceNavDescription'),
      icon: Volume2,
    },
    {
      id: 'task-planning',
      label: t('settings.taskPlanning'),
      description: t('settings.taskPlanningNavDescription'),
      icon: ListChecks,
    },
    {
      id: 'layout',
      label: t('settings.layout'),
      description: t('settings.layoutNavDescription'),
      icon: LayoutPanelLeft,
    },
    {
      id: 'shortcuts',
      label: shortcuts('settingsTitle'),
      description: shortcuts('settingsNavDescription'),
      icon: Keyboard,
    },
    {
      id: 'plugins',
      label: plugins('settingsTitle'),
      description: plugins('settingsNavDescription'),
      icon: Puzzle,
    },
    {
      id: 'notifications',
      label: t('settings.notifications'),
      description: t('settings.notificationsNavDescription'),
      icon: Bell,
    },
    {
      id: 'channels',
      label: t('settings.channels'),
      description: t('settings.channelsNavDescription'),
      icon: Send,
    },
    {
      id: 'diagnostics',
      label: t('settings.diagnostics'),
      description: t('settings.diagnosticsNavDescription'),
      icon: Activity,
    },
  ] as const;
}

export default function SettingsPage({
  section,
  onSectionChange,
  layout,
  onBack,
}: SettingsPageProps) {
  const { t } = useUiTranslation('inspector');
  const [pendingSection, setPendingSection] = useState<{
    from: SettingsSection;
    next: SettingsSection;
  } | null>(null);
  const currentSection = pendingSection?.from === section ? pendingSection.next : section;

  // Keep visited forms mounted so changing categories preserves an unsaved draft.
  const [visited, setVisited] = useState<SettingsSection[]>([currentSection]);
  if (!visited.includes(currentSection)) setVisited([...visited, currentSection]);

  function handleSectionChange(next: SettingsSection) {
    setPendingSection({ from: section, next });
    onSectionChange(next);
  }

  return (
    <div className="settings-page">
      <header className="settings-page-header">
        <div className="settings-page-heading">
          <span className="settings-page-mark" aria-hidden="true">
            <Settings2 />
          </span>
          <div>
            <h1>{t('settings.title')}</h1>
            <p>{t('settings.description')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-start justify-end gap-4">
          <LanguageSettings />
          {onBack ? (
            <Button variant="ghost" onClick={onBack}>
              <ArrowLeft data-icon="inline-start" aria-hidden="true" />
              {t('settings.back')}
            </Button>
          ) : null}
        </div>
      </header>
      <div className="settings-page-body">
        <nav className="settings-page-nav" aria-label={t('settings.categories')}>
          {translatedSections().map(({ id, label, description, icon: SectionIcon }) => (
            <Button
              key={id}
              variant="ghost"
              className="settings-page-nav-item"
              aria-label={label}
              aria-current={currentSection === id ? 'page' : undefined}
              onClick={() => handleSectionChange(id)}
            >
              <SectionIcon data-icon="inline-start" aria-hidden="true" />
              <span className="settings-page-nav-copy">
                <span>{label}</span>
                <span className="settings-page-nav-description">{description}</span>
              </span>
              {currentSection === id ? (
                <ArrowRight data-icon="inline-end" aria-hidden="true" />
              ) : null}
            </Button>
          ))}
          <p className="settings-page-nav-note">{t('settings.localSettings')}</p>
          <BuildInfoCard />
        </nav>
        <div className="settings-page-content">
          {visited.includes('models') ? (
            <section hidden={currentSection !== 'models'} aria-labelledby="settings-models-heading">
              <div className="settings-section-intro">
                <h2 id="settings-models-heading">{t('settings.models')}</h2>
                <p>{t('settings.modelsDescription')}</p>
              </div>
              <GatewaySettings active={currentSection === 'models'} />
            </section>
          ) : null}
          {currentSection === 'engines' && <LocalEnginesPanel />}
          {visited.includes('voice') ? (
            <section hidden={currentSection !== 'voice'} aria-labelledby="settings-voice-heading">
              <div className="settings-section-intro">
                <h2 id="settings-voice-heading">{t('settings.voice')}</h2>
                <p>{t('settings.voiceDescription')}</p>
              </div>
              <VoiceSettingsPanel />
            </section>
          ) : null}
          {visited.includes('task-planning') ? (
            <section
              hidden={currentSection !== 'task-planning'}
              aria-labelledby="settings-task-planning-heading"
            >
              <div className="settings-section-intro">
                <h2 id="settings-task-planning-heading">{t('settings.taskPlanning')}</h2>
                <p>{t('settings.taskPlanningDescription')}</p>
              </div>
              <TaskPlanningSettings active={currentSection === 'task-planning'} />
            </section>
          ) : null}
          {visited.includes('layout') ? (
            <section hidden={currentSection !== 'layout'} aria-labelledby="settings-layout-heading">
              <div className="settings-section-intro">
                <h2 id="settings-layout-heading">{t('settings.layout')}</h2>
                <p>{t('settings.layoutDescription')}</p>
              </div>
              <WorkspaceLayoutForm {...layout} />
              <WorktreeRootCard />
            </section>
          ) : null}
          {visited.includes('shortcuts') ? (
            <section hidden={currentSection !== 'shortcuts'}>
              <ShortcutSettings />
            </section>
          ) : null}
          {visited.includes('plugins') ? (
            <section
              hidden={currentSection !== 'plugins'}
              aria-labelledby="settings-plugins-heading"
            >
              <PluginSettingsPanel />
            </section>
          ) : null}
          {visited.includes('notifications') ? (
            <section
              hidden={currentSection !== 'notifications'}
              aria-labelledby="settings-notifications-heading"
            >
              <div className="settings-section-intro">
                <h2 id="settings-notifications-heading">{t('settings.notifications')}</h2>
                <p>{t('settings.notificationsDescription')}</p>
              </div>
              <NotificationSettings />
            </section>
          ) : null}
          {visited.includes('channels') ? (
            <section
              hidden={currentSection !== 'channels'}
              aria-labelledby="settings-channels-heading"
            >
              <div className="settings-section-intro">
                <h2 id="settings-channels-heading">{t('settings.channels')}</h2>
                <p>{t('settings.channelsDescription')}</p>
              </div>
              <ChannelSettings />
            </section>
          ) : null}
          {visited.includes('diagnostics') ? (
            <section
              hidden={currentSection !== 'diagnostics'}
              aria-labelledby="settings-diagnostics-heading"
            >
              <div className="settings-section-intro">
                <h2 id="settings-diagnostics-heading">{t('settings.diagnostics')}</h2>
                <p>{t('settings.diagnosticsDescription')}</p>
              </div>
              <DiagnosticExport />
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function LanguageSettings() {
  const { t } = useUiTranslation('inspector');
  const { locale, saveLocale, pending, error } = useUiLanguage();
  const id = useId();
  return (
    <div className="flex min-w-48 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {t('settings.language')}
      </label>
      <Select
        value={locale}
        disabled={pending}
        onValueChange={(value) => {
          if (value === 'zh-CN' || value === 'en') void saveLocale(value);
        }}
      >
        <SelectTrigger
          id={id}
          className="w-full"
          aria-describedby={`${id}-status`}
          aria-invalid={Boolean(error)}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="end">
          <SelectGroup>
            <SelectItem value="zh-CN">{t('settings.chinese')}</SelectItem>
            <SelectItem value="en">{t('settings.english')}</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      <p
        id={`${id}-status`}
        role={error ? 'alert' : 'status'}
        className={error ? 'settings-error' : 'settings-help'}
      >
        {error ?? t(pending ? 'settings.languageSaving' : 'settings.languageHint')}
      </p>
    </div>
  );
}

function GatewaySettings({ active }: { active: boolean }) {
  const { t } = useUiTranslation('inspector');
  const settings = useAppConfig();
  return (
    <>
      {settings.isPending ? (
        <p className="settings-notice" role="status">
          <LoaderCircle className="settings-loading-icon" aria-hidden="true" />
          {t('settings.loading')}
        </p>
      ) : null}
      {settings.error ? (
        <div className="settings-notice settings-notice-error" role="alert">
          <span>{errorMessage(settings.error)}</span>
          <Button variant="outline" size="sm" onClick={() => void settings.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {settings.data ? <GatewaySettingsForm initial={settings.data} active={active} /> : null}
    </>
  );
}

function DiagnosticExport() {
  const { t } = useUiTranslation('inspector');
  const native = desktopFilesBridge();
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<'saved' | 'canceled'>();
  const [error, setError] = useState<unknown>();
  const lock = useRef(false);
  async function save() {
    if (!native || lock.current) return;
    lock.current = true;
    setPending(true);
    setStatus(undefined);
    setError(undefined);
    try {
      setStatus((await native.exportDiagnostics()) ? 'saved' : 'canceled');
    } catch (cause) {
      setError(cause);
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return (
    <div className="settings-diagnostics">
      <div className="settings-diagnostics-icon" aria-hidden="true">
        <Activity />
      </div>
      <h3>{t('settings.exportTitle')}</h3>
      <p>{t('settings.exportDescription')}</p>
      <Button disabled={!native || pending} onClick={() => void save()}>
        {pending ? (
          <LoaderCircle
            className="settings-loading-icon"
            data-icon="inline-start"
            aria-hidden="true"
          />
        ) : (
          <Download data-icon="inline-start" aria-hidden="true" />
        )}
        {pending ? t('settings.exporting') : t('settings.export')}
      </Button>
      {!native ? <p className="settings-help">{t('settings.desktopExportHint')}</p> : null}
      {status ? (
        <p role="status">
          {t(status === 'saved' ? 'settings.diagnosticsSaved' : 'settings.exportCanceled')}
        </p>
      ) : null}
      {error !== undefined ? (
        <p className="settings-error" role="alert">
          {errorMessage(error)}
        </p>
      ) : null}
    </div>
  );
}
