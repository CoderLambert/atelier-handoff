/**
 * @file GenUI 表单与交互类组件实现（Button、Input、Textarea、Select、Switch、CheckboxGroup、RadioGroup）。
 * @implementation 复用 @components/ui/* 表单原语与 useBoundProp，统一接入必填字段校验与无障碍属性。
 * @updated 2026-12-26T06:23:00-08:00
 */
import { useId, useState } from 'react';
import { useBoundProp, type Components } from '@json-render/react';
import type { atelierUiCatalog } from '@shared/ui-catalog';
import { Button } from '@components/ui/button';
import { Checkbox } from '@components/ui/checkbox';
import { Input } from '@components/ui/input';
import { RadioItem } from '@components/ui/radio-group';
import {
  Select as UiSelect,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Switch } from '@components/ui/switch';
import { Textarea } from '@components/ui/textarea';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { renderChoiceCopy, renderChoiceLegend } from '../choice-helpers';
import { useRequiredFieldValidation } from './context';
import { mapButtonVariant } from './shared';

type CatalogComponents = Components<typeof atelierUiCatalog>;

export type FormRegistryComponents = Pick<
  CatalogComponents,
  'Button' | 'Input' | 'Textarea' | 'Select' | 'Switch' | 'CheckboxGroup' | 'RadioGroup'
>;

export const formRegistryComponents: FormRegistryComponents = {
  Button: ({ props, emit }) => (
    <Button
      type="button"
      variant={mapButtonVariant(props.variant)}
      size={props.size === 'md' ? 'default' : 'sm'}
      disabled={Boolean(props.disabled)}
      onClick={() => emit('press')}
    >
      {props.label}
    </Button>
  ),

  Input: ({ props, bindings, emit }) => {
    const { t } = useUiTranslation('chat');
    const id = useId();
    const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
    const [localValue, setLocalValue] = useState(props.value ?? '');
    const value = bindings?.value ? (boundValue ?? '') : localValue;
    const showError = useRequiredFieldValidation(
      id,
      props.required,
      props.disabled,
      props.label,
      value.trim().length > 0,
    );
    return (
      <div className="genui-field">
        {props.label ? (
          <label htmlFor={id} className="genui-field-label">
            {props.label}
            {props.required ? <span className="text-destructive ml-0.5">*</span> : null}
          </label>
        ) : null}
        <Input
          id={id}
          type={props.inputType ?? 'text'}
          value={value}
          placeholder={props.placeholder}
          required={props.required}
          disabled={props.disabled}
          aria-invalid={showError || undefined}
          onChange={(event) => {
            const next = event.target.value;
            if (bindings?.value) setBoundValue(next);
            else setLocalValue(next);
            emit('change');
          }}
        />
        {showError ? (
          <span className="genui-field-error" role="alert">
            {t('genui.fieldRequired')}
          </span>
        ) : null}
        {props.helperText ? <span className="genui-field-hint">{props.helperText}</span> : null}
      </div>
    );
  },

  Textarea: ({ props, bindings, emit }) => {
    const { t } = useUiTranslation('chat');
    const id = useId();
    const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
    const [localValue, setLocalValue] = useState(props.value ?? '');
    const value = bindings?.value ? (boundValue ?? '') : localValue;
    const showError = useRequiredFieldValidation(
      id,
      props.required,
      props.disabled,
      props.label,
      value.trim().length > 0,
    );
    return (
      <div className="genui-field">
        {props.label ? (
          <label htmlFor={id} className="genui-field-label">
            {props.label}
            {props.required ? <span className="text-destructive ml-0.5">*</span> : null}
          </label>
        ) : null}
        <Textarea
          id={id}
          rows={props.rows ?? 3}
          value={value}
          placeholder={props.placeholder}
          required={props.required}
          disabled={props.disabled}
          aria-invalid={showError || undefined}
          onChange={(event) => {
            const next = event.target.value;
            if (bindings?.value) setBoundValue(next);
            else setLocalValue(next);
            emit('change');
          }}
        />
        {showError ? (
          <span className="genui-field-error" role="alert">
            {t('genui.fieldRequired')}
          </span>
        ) : null}
        {props.helperText ? <span className="genui-field-hint">{props.helperText}</span> : null}
      </div>
    );
  },

  Select: ({ props, bindings, emit }) => {
    const { t } = useUiTranslation('chat');
    const id = useId();
    const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
    const options = Array.isArray(props.options) ? props.options : [];
    const [localValue, setLocalValue] = useState(props.value ?? options[0]?.value ?? '');
    const value = bindings?.value ? (boundValue ?? '') : localValue;
    const showError = useRequiredFieldValidation(
      id,
      props.required,
      props.disabled,
      props.label,
      value.trim().length > 0,
    );
    return (
      <div className="genui-field">
        {props.label ? (
          <label htmlFor={id} className="genui-field-label">
            {props.label}
            {props.required ? <span className="text-destructive ml-0.5">*</span> : null}
          </label>
        ) : null}
        <UiSelect
          value={value || undefined}
          disabled={props.disabled}
          onValueChange={(next) => {
            if (bindings?.value) setBoundValue(next);
            else setLocalValue(next);
            emit('change');
          }}
        >
          <SelectTrigger id={id} className="w-full" aria-invalid={showError || undefined}>
            <SelectValue placeholder={props.placeholder} />
          </SelectTrigger>
          <SelectContent position="popper" sideOffset={4}>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </UiSelect>
        {showError ? (
          <span className="genui-field-error" role="alert">
            {t('genui.fieldRequired')}
          </span>
        ) : null}
        {props.helperText ? <span className="genui-field-hint">{props.helperText}</span> : null}
      </div>
    );
  },

  Switch: ({ props, bindings, emit }) => {
    const id = useId();
    const [boundChecked, setBoundChecked] = useBoundProp<boolean>(props.checked, bindings?.checked);
    const [localChecked, setLocalChecked] = useState(Boolean(props.checked));
    const checked = bindings?.checked ? Boolean(boundChecked) : localChecked;
    return (
      <div className="genui-switch-row">
        <div className="genui-switch-copy">
          <label htmlFor={id} className="genui-field-label">
            {props.label}
          </label>
          {props.description ? <span className="genui-field-hint">{props.description}</span> : null}
        </div>
        <Switch
          id={id}
          checked={checked}
          disabled={props.disabled}
          onCheckedChange={(next) => {
            if (bindings?.checked) setBoundChecked(next);
            else setLocalChecked(next);
            emit('change');
          }}
        />
      </div>
    );
  },

  CheckboxGroup: ({ props, bindings, emit }) => {
    const { t } = useUiTranslation('chat');
    const id = useId();
    const [boundValue, setBoundValue] = useBoundProp<string[]>(props.value, bindings?.value);
    const [localValue, setLocalValue] = useState<string[]>(props.value ?? []);
    const selected = bindings?.value ? (Array.isArray(boundValue) ? boundValue : []) : localValue;
    const showError = useRequiredFieldValidation(
      id,
      props.required,
      props.disabled,
      props.label,
      selected.length > 0,
    );

    const toggle = (optionValue: string) => {
      const exists = selected.includes(optionValue);
      const next = exists
        ? selected.filter((item) => item !== optionValue)
        : [...selected, optionValue];
      if (bindings?.value) setBoundValue(next);
      else setLocalValue(next);
      emit('change');
    };

    return (
      <fieldset
        className="genui-field"
        disabled={props.disabled}
        aria-invalid={showError || undefined}
      >
        {renderChoiceLegend(props.label, props.required)}
        <div className="genui-checkbox-group">
          {(Array.isArray(props.options) ? props.options : []).map((option) => {
            const checked = selected.includes(option.value);
            return (
              <label
                key={option.value}
                className={cn('genui-checkbox-item', checked && 'is-checked')}
              >
                <Checkbox
                  checked={checked}
                  disabled={props.disabled}
                  aria-label={option.label}
                  onCheckedChange={() => toggle(option.value)}
                />
                {renderChoiceCopy(option.label, option.description)}
              </label>
            );
          })}
        </div>
        {showError ? (
          <span className="genui-field-error" role="alert">
            {t('genui.fieldRequired')}
          </span>
        ) : null}
      </fieldset>
    );
  },

  RadioGroup: ({ props, bindings, emit }) => {
    const { t } = useUiTranslation('chat');
    const id = useId();
    const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
    const [localValue, setLocalValue] = useState<string>(props.value ?? '');
    const selected = bindings?.value ? (boundValue ?? '') : localValue;
    const showError = useRequiredFieldValidation(
      id,
      props.required,
      props.disabled,
      props.label,
      selected.trim().length > 0,
    );

    const selectOption = (optionValue: string) => {
      if (bindings?.value) setBoundValue(optionValue);
      else setLocalValue(optionValue);
      emit('change');
    };

    return (
      <fieldset
        className="genui-field"
        disabled={props.disabled}
        aria-invalid={showError || undefined}
      >
        {renderChoiceLegend(props.label, props.required)}
        <div
          className={cn('genui-radio-group', props.orientation === 'horizontal' && 'is-horizontal')}
          role="radiogroup"
        >
          {(Array.isArray(props.options) ? props.options : []).map((option, index, list) => {
            const checked = selected === option.value;
            return (
              <label
                key={option.value}
                className={cn('genui-checkbox-item', checked && 'is-checked')}
              >
                <RadioItem
                  value={option.value}
                  checked={checked}
                  disabled={props.disabled}
                  tabIndex={checked || (!selected && index === 0) ? 0 : -1}
                  aria-label={option.label}
                  optionValues={list.map((item) => item.value)}
                  optionIndex={index}
                  onSelectValue={selectOption}
                />
                {renderChoiceCopy(option.label, option.description)}
              </label>
            );
          })}
        </div>
        {showError ? (
          <span className="genui-field-error" role="alert">
            {t('genui.fieldRequired')}
          </span>
        ) : null}
      </fieldset>
    );
  },
};
