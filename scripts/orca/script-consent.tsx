/**
 * @file Displays script run confirmations in the trusted host surface.
 * @implementation Uses an accessible modal and host buttons, expires pending consent before RPC timeout and cancels it on unmount.
 * @updated 2027-01-01T02:34:55+08:00
 */
import { useCallback, useEffect, useId, useRef, useState, type ComponentType } from 'react';
import type { AtelierHostButtonProps, AtelierHostSDK } from '@atelier/plugin-sdk';

import { deadlineFor } from './sdk/frame-call.js';
interface Review {
  script: string;
  command: string;
}
export function useScriptConsent(sdk: AtelierHostSDK) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<((value: boolean) => void) | undefined>(undefined);
  const [review, setReview] = useState<Review | null>(null);
  const title = useId();
  const settle = useCallback((allow: boolean) => {
    pending.current?.(allow);
    pending.current = undefined;
    setReview(null);
  }, []);
  const confirm = useCallback(
    (script: string, command: string, signal?: AbortSignal) => {
      if (pending.current || signal?.aborted) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        const abort = () => settle(false);
        pending.current = (allow) => {
          signal?.removeEventListener('abort', abort);
          resolve(allow && !signal?.aborted && Date.now() < (deadlineFor(signal) ?? Infinity));
        };
        signal?.addEventListener('abort', abort, { once: true });
        setReview({ script, command });
      });
    },
    [settle],
  );
  useEffect(() => {
    if (!review) return;
    const node = dialog.current;
    node?.showModal();
    const timeout = window.setTimeout(() => settle(false), 45000);
    return () => {
      window.clearTimeout(timeout);
      node?.close();
    };
  }, [review, settle]);
  useEffect(
    () => () => {
      pending.current?.(false);
      pending.current = undefined;
    },
    [],
  );
  const zh = document.documentElement.lang.startsWith('zh');
  const Button = sdk.ui.components.Button as ComponentType<AtelierHostButtonProps>;
  const content = review ? (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      onCancel={() => settle(false)}
      style={{
        margin: 'auto',
        width: 'min(32rem, 90vw)',
        padding: '1.25rem',
        color: 'var(--ui-foreground)',
        background: 'var(--ui-popover)',
        border: '1px solid var(--ui-border)',
        borderRadius: '0.5rem',
      }}
    >
      <h2 id={title}>{zh ? '运行项目脚本？' : 'Run project script?'}</h2>
      <p>{review.script}</p>
      <pre style={{ whiteSpace: 'pre-wrap', overflow: 'auto', maxHeight: '40vh' }}>
        {review.command}
      </pre>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button variant="outline" onClick={() => settle(false)}>
          {zh ? '取消' : 'Cancel'}
        </Button>
        <Button onClick={() => settle(true)}>{zh ? '运行' : 'Run'}</Button>
      </div>
    </dialog>
  ) : null;
  return { confirm, content };
}
