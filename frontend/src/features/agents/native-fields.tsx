/**
 * @file 管理新建原生角色的受控表单与源码输入。
 * @implementation 共享范围和文件名；使用结构化字段或直接传递未序列化的原文。
 * @updated 2026-12-31T22:25:00+08:00
 */
import { Field, FieldLabel, FieldDescription } from '@components/ui/field';
import { Input } from '@components/ui/input';
import { Textarea } from '@components/ui/textarea';
import { SegmentedRadioGroup } from '@components/ui/segmented-radio-group';
import { useUiTranslation } from '@/i18n';
import { fileName, type EditorState } from './native-draft-model';

export function NativeFields({
  editor,
  onChange,
}: {
  editor: EditorState;
  onChange: (next: Partial<EditorState>) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const { fields } = editor;
  function bind(key: keyof typeof fields) {
    return {
      id: `native-${key}`,
      value: fields[key],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        onChange({ fields: { ...fields, [key]: event.target.value } }),
    };
  }
  return (
    <div className="grid gap-4">
      <SegmentedRadioGroup
        ariaLabel={t('agents.nativeScope')}
        value={editor.scope}
        options={[
          { value: 'project', label: t('common.currentProject') },
          { value: 'user', label: t('agents.nativePersonal') },
        ]}
        onChange={(scope) => onChange({ scope })}
      />
      {editor.scope === 'user' ? (
        <FieldDescription>{t('agents.nativePersonalHint')}</FieldDescription>
      ) : null}
      <div className={editor.tab === 'fields' ? 'grid gap-4 sm:grid-cols-2' : ''}>
        {editor.tab === 'fields' ? (
          <Field>
            <FieldLabel htmlFor="native-name">{t('agentEditor.nameLabel')}</FieldLabel>
            <Input {...bind('name')} placeholder={t('agents.nativeExampleName')} />
          </Field>
        ) : null}
        <Field>
          <FieldLabel htmlFor="native-file">{t('agents.nativeFile')}</FieldLabel>
          <Input
            id="native-file"
            placeholder={t('agents.nativeExampleFile')}
            value={fileName(editor)}
            onChange={(e) => onChange({ file: e.target.value })}
          />
        </Field>
      </div>
      {editor.tab === 'fields' ? (
        <>
          <Field>
            <FieldLabel htmlFor="native-description">{t('agentEditor.introLabel')}</FieldLabel>
            <Input {...bind('description')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="native-instructions">
              {t('agentEditor.instructionsLabel')}
            </FieldLabel>
            <Textarea rows={5} {...bind('instructions')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="native-tools">{t('agents.nativeTools')}</FieldLabel>
            <Input {...bind('tools')} />
            <FieldDescription>{t('agents.nativeToolsHint')}</FieldDescription>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="native-model">{t('agents.nativeModel')}</FieldLabel>
              <Input placeholder={t('agents.nativeExampleModel')} {...bind('model')} />
            </Field>
            <Field>
              <FieldLabel htmlFor="native-maxTurns">{t('agents.nativeTurns')}</FieldLabel>
              <Input
                type="number"
                className="tabular-nums"
                min={1}
                max={100}
                {...bind('maxTurns')}
              />
            </Field>
          </div>
        </>
      ) : (
        <Field>
          <FieldLabel htmlFor="native-markdown">{t('agents.nativeSource')}</FieldLabel>
          <Textarea
            id="native-markdown"
            spellCheck={false}
            rows={14}
            value={editor.markdown}
            onChange={(e) => onChange({ markdown: e.target.value })}
          />
        </Field>
      )}
    </div>
  );
}
