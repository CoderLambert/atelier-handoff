/**
 * @file 提供 Skill 和 Command Markdown 扩展的独立编辑表单。
 * @implementation 按共享扩展契约校验名称、描述、来源与正文，支持导入本地 Markdown 文件并托管 Skill 工具绑定弹窗。
 * @updated 2026-12-26T02:38:00-06:00
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { ApiError } from '@/api/client';
import {
  EXTENSION_BODY_MAX,
  EXTENSION_DESCRIPTION_MAX,
  EXTENSION_NAME_MAX,
  EXTENSION_SOURCE_MAX,
} from '@shared/extensions/extensions';
import {
  extensionDetail,
  isConflict,
  kinds,
  messageOf,
  useExtensionMutation,
  type ExtensionScope,
  type MarkdownExtension,
} from './api';
import { ActionButton, ErrorMessage, FeatureDialog, Field, MarkdownPreview } from './components';
import { parseExtensionPayload } from './validation';
import { Input } from '@components/ui/input';
import { Textarea } from '@components/ui/textarea';

export function deriveMarkdownExtensionName(filename: string): string {
  const stem = filename.replace(/\.(md|markdown)$/i, '').toLowerCase();
  const slug = stem
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+$/, '');
  return slug.slice(0, EXTENSION_NAME_MAX);
}

export function MarkdownExtensionForm({
  scope,
  projectName,
  initialItem,
  kind,
  importFile = false,
  onClose,
  onSaved,
}: {
  scope: ExtensionScope;
  projectName?: string;
  initialItem?: MarkdownExtension;
  kind: 'skill' | 'command';
  importFile?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const projectId = scope.type === 'project' ? scope.projectId : undefined;
  const save = useExtensionMutation(scope);
  const [name, setName] = useState(initialItem?.name ?? '');
  const [description, setDescription] = useState(initialItem?.description ?? '');
  const [enabled, setEnabled] = useState(initialItem?.enabled ?? true);
  const [source, setSource] = useState(initialItem?.source ?? 'manual');
  const [body, setBody] = useState(initialItem?.body ?? '');
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [working, setWorking] = useState(false);
  const [readingFile, setReadingFile] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileSequence = useRef(0);
  const mounted = useRef(true);
  const busy = working || save.isPending || readingFile;

  useEffect(() => {
    mounted.current = true;
    const seqRef = fileSequence;
    return () => {
      mounted.current = false;
      seqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (importFile) fileInput.current?.click();
  }, [importFile]);

  async function importMarkdown(file?: File) {
    if (!file) return;
    const sequence = ++fileSequence.current;
    setReadingFile(true);
    try {
      if (!/\.(md|markdown)$/i.test(file.name))
        throw new Error(t('extensionEditor.markdownRequired'));
      if (file.size > 1048576) throw new Error(t('extensionEditor.markdownTooLarge'));
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (!mounted.current || sequence !== fileSequence.current) return;
      const derived = deriveMarkdownExtensionName(file.name);
      setName((old) => (old.trim() || !derived ? old : derived));
      setSource(file.name.slice(0, EXTENSION_SOURCE_MAX));
      setBody(text);
      setError('');
    } catch (cause) {
      if (mounted.current && sequence === fileSequence.current)
        setError(
          cause instanceof TypeError
            ? t('extensionEditor.invalidUtf8')
            : messageOf(cause, scope.type),
        );
    } finally {
      if (mounted.current && sequence === fileSequence.current) setReadingFile(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || stale) return;
    let fields: ReturnType<typeof parseExtensionPayload>;
    try {
      fields = parseExtensionPayload({
        kind,
        name: name.trim(),
        description: description.trim(),
        enabled,
        source: source.trim(),
        body,
        ...(kind === 'skill' ? { autoInvoke: false } : {}),
      });
    } catch (cause) {
      setError(messageOf(cause, scope.type));
      return;
    }
    setError('');
    setWorking(true);
    try {
      await save.mutateAsync({
        suffix: initialItem ? encodeURIComponent(initialItem.id) : undefined,
        method: initialItem ? 'PATCH' : 'POST',
        body: { ...fields, ...(initialItem ? { version: initialItem.version } : {}) },
      });
      if (mounted.current) {
        onSaved(t('extensionEditor.saved'));
        onClose();
      }
    } catch (cause) {
      if (mounted.current) {
        const changed = Boolean(
          initialItem &&
          isConflict(cause) &&
          !(cause instanceof ApiError && cause.code === 'EXTENSION_NAME_TAKEN'),
        );
        setStale(changed);
        setError(
          `${messageOf(cause, scope.type)}${changed ? t('extensionEditor.conflictSuffix') : ''}`,
        );
      }
    } finally {
      if (mounted.current) setWorking(false);
    }
  }

  return (
    <FeatureDialog
      title={
        kind === 'skill' && !initialItem
          ? t('globalSkills.create')
          : `${initialItem ? t('agents.edit') : t('extensionEditor.new')} ${kinds[kind]}`
      }
      description={
        projectId
          ? t('extensionEditor.project', { name: projectName ?? projectId })
          : t('globalSkills.scope')
      }
      busy={busy}
      onClose={onClose}
    >
      <form className="ext-editor" onSubmit={(event) => void submit(event)}>
        <fieldset className="ext-editor-fields" disabled={busy}>
          <div className="ext-field-pair">
            <Field label={t('common.name')} help={t('extensionEditor.markdownNameHelp')}>
              <Input
                autoFocus
                required
                maxLength={EXTENSION_NAME_MAX}
                autoComplete="off"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <label className="ext-enable-field">
              <Switch checked={enabled} disabled={busy} onCheckedChange={setEnabled} />
              {t('extensionEditor.enable')}
            </label>
          </div>
          <Field label={t('common.description')}>
            <Textarea
              rows={2}
              maxLength={EXTENSION_DESCRIPTION_MAX}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
          <Field label={t('common.source')}>
            <Input
              maxLength={EXTENSION_SOURCE_MAX}
              value={source}
              onChange={(event) => setSource(event.target.value)}
            />
          </Field>
          <div className="ext-markdown-toolbar">
            <span>{t('extensionEditor.markdown')}</span>
            <label className="ext-file-button">
              {t('extensionEditor.importFile')}
              <input
                ref={fileInput}
                type="file"
                className="sr-only"
                accept=".md,.markdown,text/markdown,text/plain"
                aria-label={t('extensionEditor.importMarkdownLabel')}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  void importMarkdown(file);
                }}
              />
            </label>
          </div>
          <Textarea
            className="ext-code-input ext-body-input"
            rows={12}
            required
            maxLength={EXTENSION_BODY_MAX}
            spellCheck={false}
            aria-label={t('extensionEditor.bodyLabel')}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
          <MarkdownPreview body={body} />
          {kind === 'skill' && !projectId ? (
            <p className="ext-help">{t('globalSkills.manualOnly')}</p>
          ) : null}
          {initialItem?.compatibility ? (
            <p className="ext-compatibility">{extensionDetail(initialItem.compatibility)}</p>
          ) : null}
        </fieldset>
        <ErrorMessage error={error} />
        <div className="ext-dialog-actions">
          <ActionButton disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </ActionButton>
          <span className="ext-save-state" role="status">
            {busy ? (readingFile ? t('extensionEditor.readingFile') : t('common.saving')) : ''}
          </span>
          <ActionButton type="submit" value="save" variant="default" disabled={busy || stale}>
            {t('common.save')}
          </ActionButton>
        </div>
      </form>
    </FeatureDialog>
  );
}
