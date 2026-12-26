/**
 * @file GenUI 卡片桥接上下文与必填字段校验注册 Hook。
 * @implementation 向受控表单组件提供链接点击回调、错误显隐开关及表单校验器注册能力。
 * @updated 2026-12-26T06:23:00-08:00
 */
import { createContext, useContext, useEffect, useRef, type MouseEvent } from 'react';

export interface UiFieldValidationEntry {
  label: string;
  valid: boolean;
}

export interface UiCardBridgeContextValue {
  onLinkClick?: (url: string, event: MouseEvent<HTMLAnchorElement>) => void;
  showValidationErrors?: boolean;
  registerFieldValidator?: (id: string, validator: () => UiFieldValidationEntry) => () => void;
}

export const UiCardBridgeContext = createContext<UiCardBridgeContextValue>({});

export function useRequiredFieldValidation(
  fieldId: string,
  required: boolean | undefined,
  disabled: boolean | undefined,
  label: string | undefined,
  isValid: boolean,
): boolean {
  const { showValidationErrors, registerFieldValidator } = useContext(UiCardBridgeContext);
  const activeRequired = Boolean(required && !disabled);
  const latestRef = useRef<UiFieldValidationEntry>({ label: label ?? '', valid: isValid });
  latestRef.current = { label: label ?? '', valid: isValid };

  useEffect(() => {
    if (!activeRequired || !registerFieldValidator) return undefined;
    return registerFieldValidator(fieldId, () => latestRef.current);
  }, [activeRequired, fieldId, registerFieldValidator]);

  return Boolean(showValidationErrors && activeRequired && !isValid);
}
