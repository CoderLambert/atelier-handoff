/**
 * @file 提供并行分支编排工作台的 JSON 批量波次导入面板。
 * @implementation 支持直接粘贴 JSON 或上传 .json 文件，默认自动注入仓库防偏移开发规范并支持一键复制 AI 拆任务提示词；实时校验波次与分支名分组结构，仅以草稿状态逐个创建波次且绝不自动启动执行。
 * @updated 2026-12-25T08:38:00-08:00
 */
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  FileJson,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Textarea } from '@components/ui/textarea';
import {
  buildAiTaskSplitPrompt,
  buildBranchWaveImportTemplate,
  parseBranchNameGroup,
  parseBranchWaveImportJson,
  type ParsedImportWave,
} from '@shared/branch-orchestration';
import { useUiTranslation } from '@/i18n';

export interface BranchWaveJsonImportPanelProps {
  readonly defaultParentBranch: string;
  readonly isSubmitting: boolean;
  readonly onCancel: () => void;
  readonly onImportWaves: (
    waves: readonly ParsedImportWave[],
    onProgress?: (current: number, total: number) => void,
  ) => Promise<void>;
}

export function BranchWaveJsonImportPanel({
  defaultParentBranch,
  isSubmitting,
  onCancel,
  onImportWaves,
}: BranchWaveJsonImportPanelProps) {
  const { t } = useUiTranslation('browser');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawJson, setRawJson] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [injectStandards, setInjectStandards] = useState(true);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [templateCopied, setTemplateCopied] = useState(false);
  const [aiPromptCopied, setAiPromptCopied] = useState(false);

  const parsed = useMemo(() => {
    if (!rawJson.trim()) return null;
    return parseBranchWaveImportJson(rawJson, {
      fallbackParentBranch: defaultParentBranch,
      injectDefaultStandards: injectStandards,
    });
  }, [rawJson, defaultParentBranch, injectStandards]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFileError(null);
    if (file.size > 2 * 1024 * 1024) {
      setFileError(t('branchWaves.importJsonFileTooLarge'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawJson(content);
      setFileName(file.name);
    };
    reader.onerror = () => {
      setFileError(t('branchWaves.importJsonFileReadError'));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleFillTemplate = () => {
    setRawJson(buildBranchWaveImportTemplate(defaultParentBranch || 'main'));
    setFileName(null);
    setFileError(null);
  };

  const handleCopyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(
        buildBranchWaveImportTemplate(defaultParentBranch || 'main'),
      );
      setTemplateCopied(true);
      window.setTimeout(() => setTemplateCopied(false), 1800);
    } catch {
      handleFillTemplate();
    }
  };

  const handleCopyAiPrompt = async () => {
    try {
      await navigator.clipboard.writeText(buildAiTaskSplitPrompt(defaultParentBranch || 'main'));
      setAiPromptCopied(true);
      window.setTimeout(() => setAiPromptCopied(false), 1800);
    } catch {
      // Clipboard unavailable; ignore silently.
    }
  };

  const handleConfirmImport = async () => {
    if (!parsed || !parsed.ok || isSubmitting) return;
    setProgress({ current: 0, total: parsed.waves.length });
    try {
      await onImportWaves(parsed.waves, (current, total) => {
        setProgress({ current, total });
      });
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="space-y-3 rounded-md border border-border p-3.5 bg-muted/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{t('branchWaves.importJsonHeading')}</span>
          <Badge variant="secondary" className="whitespace-nowrap shrink-0">
            {t('branchWaves.importJsonDraftBadge')}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={handleFileChange}
          />
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {t('branchWaves.importJsonUploadFile')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={isSubmitting}
            onClick={handleFillTemplate}
          >
            <FileJson className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {t('branchWaves.importJsonFillTemplate')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => void handleCopyAiPrompt()}
          >
            <Sparkles className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {aiPromptCopied
              ? t('branchWaves.importJsonAiPromptCopied')
              : t('branchWaves.importJsonCopyAiPrompt')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={isSubmitting}
            onClick={() => void handleCopyTemplate()}
          >
            <Copy className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {templateCopied
              ? t('branchWaves.importJsonTemplateCopied')
              : t('branchWaves.importJsonCopyTemplate')}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t('branchWaves.importJsonDescription')}</p>
        <Button
          type="button"
          size="xs"
          variant={injectStandards ? 'secondary' : 'outline'}
          aria-pressed={injectStandards}
          disabled={isSubmitting}
          className="whitespace-nowrap shrink-0"
          onClick={() => setInjectStandards((prev) => !prev)}
        >
          <ShieldCheck className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
          {injectStandards
            ? t('branchWaves.importJsonStandardsOn')
            : t('branchWaves.importJsonStandardsOff')}
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        <div className="space-y-1.5">
          {fileName ? (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-mono truncate">
                {t('branchWaves.importJsonLoadedFile', { name: fileName })}
              </span>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={isSubmitting}
                onClick={() => {
                  setRawJson('');
                  setFileName(null);
                  setFileError(null);
                }}
              >
                {t('branchWaves.importJsonClear')}
              </Button>
            </div>
          ) : null}

          <Textarea
            rows={12}
            value={rawJson}
            onChange={(e) => {
              setRawJson(e.target.value);
              setFileError(null);
            }}
            placeholder={t('branchWaves.importJsonPlaceholder')}
            spellCheck={false}
            className="font-mono text-xs min-h-[240px]"
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-2 min-w-0">
          {fileError ? (
            <div
              className="rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive"
              role="alert"
            >
              {fileError}
            </div>
          ) : null}

          {parsed && !parsed.ok ? (
            <div
              className="rounded-md border border-destructive/40 bg-destructive/5 p-2.5 space-y-1 text-xs text-destructive"
              role="alert"
            >
              <div className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('branchWaves.importJsonInvalidTitle')}</span>
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {parsed.errors.map((err, idx) => (
                  <li key={`${idx}-${err}`}>{err}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {parsed && parsed.ok ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-2 text-xs">
                <div className="flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">
                    {t('branchWaves.importJsonPreviewSummary', {
                      waves: parsed.waves.length,
                      tasks: parsed.totalTasks,
                    })}
                  </span>
                </div>
                <span className="text-muted-foreground">
                  {t('branchWaves.importJsonManualStartHint')}
                </span>
              </div>

              {parsed.warnings.length > 0 ? (
                <div className="rounded-md border border-border bg-muted/40 p-2 text-xs text-muted-foreground space-y-0.5">
                  {parsed.warnings.map((warn, idx) => (
                    <div key={`${idx}-${warn}`}>{warn}</div>
                  ))}
                </div>
              ) : null}

              <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                {parsed.waves.map((wave, waveIdx) => (
                  <div
                    key={`${waveIdx}-${wave.title}`}
                    className="rounded-md border border-border bg-background p-2.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold truncate">{wave.title}</span>
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px] whitespace-nowrap"
                        >
                          {wave.parentBranch}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {wave.groups.map((groupKey) => (
                          <Badge
                            key={groupKey}
                            variant="secondary"
                            className="font-mono text-[11px] whitespace-nowrap"
                          >
                            {groupKey}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1">
                      {wave.tasks.map((task) => {
                        const groupInfo = parseBranchNameGroup(task.branchName);
                        return (
                          <div
                            key={task.branchName}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
                          >
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              {groupInfo.taskCode ? (
                                <Badge
                                  variant="outline"
                                  className="font-mono text-[10px] px-1 py-0 whitespace-nowrap"
                                >
                                  {groupInfo.taskCode}
                                </Badge>
                              ) : null}
                              <span className="text-foreground truncate">{task.title}</span>
                              <span className="font-mono text-[11px] truncate">
                                {task.branchName}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] tabular-nums shrink-0">
                              {task.exclusivePaths.length > 0
                                ? t('branchWaves.importJsonPathCount', {
                                    count: task.exclusivePaths.length,
                                  })
                                : task.executor}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : !fileError ? (
            <div className="rounded-md border border-dashed border-border bg-background/60 p-4 text-xs text-muted-foreground space-y-1.5">
              <div className="font-medium text-foreground">
                {t('branchWaves.importJsonEmptyPreviewTitle')}
              </div>
              <p>{t('branchWaves.importJsonEmptyPreviewHint')}</p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isSubmitting}
          onClick={onCancel}
        >
          {t('branchWaves.cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={isSubmitting || !parsed || !parsed.ok}
          onClick={() => void handleConfirmImport()}
        >
          {isSubmitting && progress
            ? t('branchWaves.importJsonImportingProgress', {
                current: progress.current,
                total: progress.total,
              })
            : t('branchWaves.importJsonConfirm', {
                count: parsed && parsed.ok ? parsed.waves.length : 0,
              })}
        </Button>
      </div>
    </div>
  );
}
