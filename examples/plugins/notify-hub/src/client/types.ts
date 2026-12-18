export type NotifyProviderId = 'slack' | 'discord' | 'feishu' | 'dingtalk' | 'custom';

export interface NotifyProviderMeta {
  readonly id: NotifyProviderId;
  readonly label: string;
  readonly placeholder: string;
  readonly tokenHint: string;
}

export interface NotifyChannel {
  readonly id: string;
  readonly provider: NotifyProviderId | string;
  readonly label: string;
  readonly enabled: boolean;
  readonly maskedUrl: string;
  readonly hasToken: boolean;
  readonly configured?: boolean;
}

export interface NotifyConfig {
  readonly enabled: boolean;
  readonly onlyOnError: boolean;
  readonly channels: NotifyChannel[];
}

export interface DeliveryRecord {
  readonly id: string;
  readonly timestamp: string;
  readonly channelId: string;
  readonly channelLabel: string;
  readonly provider: string;
  readonly trigger: string;
  readonly ok: boolean;
  readonly statusCode: number | null;
  readonly latencyMs: number;
  readonly summary: string;
  readonly error: string | null;
}

export interface SetChannelResult {
  readonly channel?: NotifyChannel;
  readonly config?: NotifyConfig;
}

export interface RemoveChannelResult {
  readonly removed: boolean;
  readonly id: string;
  readonly config?: NotifyConfig;
}

export interface SendTestResult {
  readonly delivered: number;
  readonly failed: number;
  readonly results: DeliveryRecord[];
}

export interface HistoryListResult {
  readonly items: DeliveryRecord[];
  readonly total: number;
}

export const PROVIDERS: readonly NotifyProviderMeta[] = [
  {
    id: 'slack',
    label: 'Slack',
    placeholder: 'https://hooks.slack.com/services/T000/B000/XXX',
    tokenHint: 'Optional Bearer token',
  },
  {
    id: 'discord',
    label: 'Discord',
    placeholder: 'https://discord.com/api/webhooks/123456/token',
    tokenHint: 'Optional Bearer token',
  },
  {
    id: 'feishu',
    label: 'Feishu (Lark)',
    placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/xxx',
    tokenHint: 'Optional signing secret',
  },
  {
    id: 'dingtalk',
    label: 'DingTalk',
    placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=xxx',
    tokenHint: 'Optional SEC... signing secret',
  },
  {
    id: 'custom',
    label: 'Custom JSON',
    placeholder: 'https://example.com/webhooks/atelier',
    tokenHint: 'Optional Bearer token',
  },
];

export const PROVIDER_LABELS: Record<string, string> = Object.fromEntries(
  PROVIDERS.map((p) => [p.id, p.label]),
);
