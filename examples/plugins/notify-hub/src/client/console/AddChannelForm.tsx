/**
 * @file examples/plugins/notify-hub/src/client/console/AddChannelForm.tsx
 * @implementation Notify Hub 新增 Webhook 渠道表单组件。
 * @updated 2026-12-26
 */

import type { ComponentType, FormEvent } from 'react';
import type { AtelierHostButtonProps, AtelierHostInputProps } from '@atelier/plugin-sdk';
import { Lock, Plus } from 'lucide-react';
import { PROVIDERS, type NotifyProviderId } from '../types';

export interface AddChannelFormProps {
  readonly HostButton: ComponentType<AtelierHostButtonProps>;
  readonly HostInput: ComponentType<AtelierHostInputProps>;
  readonly provider: NotifyProviderId;
  readonly selectedProviderMeta: (typeof PROVIDERS)[number];
  readonly label: string;
  readonly webhookUrl: string;
  readonly token: string;
  readonly busy: boolean;
  readonly setProvider: (next: NotifyProviderId) => void;
  readonly setLabel: (next: string) => void;
  readonly setWebhookUrl: (next: string) => void;
  readonly setToken: (next: string) => void;
  readonly handleAddChannel: (e: FormEvent<HTMLFormElement>) => Promise<void>;
}

export function AddChannelForm({
  HostButton,
  HostInput,
  provider,
  selectedProviderMeta,
  label,
  webhookUrl,
  token,
  busy,
  setProvider,
  setLabel,
  setWebhookUrl,
  setToken,
  handleAddChannel,
}: AddChannelFormProps) {
  return (
    <form className="nh-form" onSubmit={(e) => void handleAddChannel(e)}>
      <div className="nh-field nh-field-full">
        <span id="nh-provider-label">Provider</span>
        <div className="nh-provider-group" role="radiogroup" aria-labelledby="nh-provider-label">
          {PROVIDERS.map((p, index) => {
            const active = provider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                className={`nh-provider-pill${active ? ' is-active' : ''}`}
                onClick={() => setProvider(p.id)}
                onKeyDown={(event) => {
                  let nextIndex = -1;
                  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                    nextIndex = (index + 1) % PROVIDERS.length;
                  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                    nextIndex = (index - 1 + PROVIDERS.length) % PROVIDERS.length;
                  } else if (event.key === 'Home') {
                    nextIndex = 0;
                  } else if (event.key === 'End') {
                    nextIndex = PROVIDERS.length - 1;
                  }
                  if (nextIndex >= 0) {
                    event.preventDefault();
                    const next = PROVIDERS[nextIndex];
                    if (next) {
                      setProvider(next.id);
                      const radios = event.currentTarget
                        .closest('[role="radiogroup"]')
                        ?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
                      radios?.[nextIndex]?.focus();
                    }
                  }
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      <label className="nh-field">
        <span>Label</span>
        <HostInput
          type="text"
          className="nh-input"
          value={label}
          placeholder="#dev-alerts"
          aria-label="Channel label"
          onChange={(e) => setLabel(e.target.value.slice(0, 64))}
        />
      </label>

      <label className="nh-field nh-field-full">
        <span>Webhook URL (stored encrypted in host vault)</span>
        <HostInput
          type="password"
          className="nh-input nh-mono"
          value={webhookUrl}
          placeholder={selectedProviderMeta.placeholder}
          aria-label="Webhook URL"
          onChange={(e) => setWebhookUrl(e.target.value)}
        />
      </label>

      <label className="nh-field nh-field-full">
        <span>Signing / Bearer Token ({selectedProviderMeta.tokenHint})</span>
        <HostInput
          type="password"
          className="nh-input nh-mono"
          value={token}
          placeholder="Leave blank if not required"
          aria-label="Signing or Bearer token"
          onChange={(e) => setToken(e.target.value)}
        />
      </label>

      <div className="nh-form-footer">
        <span className="nh-vault-note">
          <Lock size={11} aria-hidden="true" />
          <span>Raw secrets never leave the worker process.</span>
        </span>
        <HostButton type="submit" variant="default" size="xs" disabled={busy}>
          <Plus size={12} aria-hidden="true" />
          <span>Add Channel</span>
        </HostButton>
      </div>
    </form>
  );
}
