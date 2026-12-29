/**
 * @file 提供 React KeyScope 组件与 useKeyScope hook，桥接声明式作用域到纯注册表。
 * @implementation 使用 ref 保存最新回调以避免重复注册扰动 LIFO 顺序，卸载时自动注销，支持嵌套 KeyContext。
 * @updated 2026-12-29T07:50:00-08:00
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import {
  registerKeyScopeWithHandle,
  updateKeyScope,
  type KeyScopeDefinition,
  type KeyScopeEventLike,
  type KeyScopeHandler,
} from './key-scope';

export interface KeyScopeContextValue {
  readonly scopeId: string | null;
  readonly priority: number;
}

export const KeyContext = createContext<KeyScopeContextValue>({
  scopeId: null,
  priority: 0,
});

export function useKeyContext(): KeyScopeContextValue {
  return useContext(KeyContext);
}

export function useKeyScope(definition: KeyScopeDefinition, enabled = true): void {
  const latestRef = useRef(definition);
  useLayoutEffect(() => {
    latestRef.current = definition;
  });

  const tokenRef = useRef<number | null>(null);
  const bindingKeysSignature = Object.keys(definition.bindings).join('\0');

  const buildWrappedDefinition = (): KeyScopeDefinition => {
    const current = latestRef.current;
    const wrappedBindings: Record<string, KeyScopeHandler> = {};
    for (const key of Object.keys(current.bindings)) {
      wrappedBindings[key] = (event: KeyScopeEventLike) => {
        const handler = latestRef.current.bindings[key];
        return handler ? handler(event) : false;
      };
    }
    return {
      id: current.id,
      priority: current.priority,
      when: (event) => (latestRef.current.when ? latestRef.current.when(event) : true),
      bindings: wrappedBindings,
    };
  };

  useEffect(() => {
    if (!enabled) {
      tokenRef.current = null;
      return;
    }
    const handle = registerKeyScopeWithHandle(buildWrappedDefinition());
    tokenRef.current = handle.token;
    return () => {
      handle.unregister();
      tokenRef.current = null;
    };
    // Mount/unmount only on enabled toggle so updates never perturb LIFO order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    if (!enabled || tokenRef.current === null) return;
    updateKeyScope(tokenRef.current, buildWrappedDefinition());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bindingKeysSignature, definition.id, definition.priority, enabled]);
}

export interface KeyScopeProps extends KeyScopeDefinition {
  readonly enabled?: boolean;
  readonly children?: ReactNode;
}

export function KeyScope({
  id,
  priority,
  when,
  bindings,
  enabled = true,
  children,
}: KeyScopeProps) {
  useKeyScope({ id, priority, when, bindings }, enabled);
  return (
    <KeyContext.Provider value={{ scopeId: enabled ? id : null, priority }}>
      {children ?? null}
    </KeyContext.Provider>
  );
}
