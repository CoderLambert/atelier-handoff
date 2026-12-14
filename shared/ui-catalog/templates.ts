/**
 * @file 提供高频 Fixed Schema 预置 UI 模板及其确定性 Spec 编译器。
 * @implementation 将 option_comparison、risk_checklist、git_diff_review 三类结构化数据编译为符合 Atelier UI Catalog 的扁平 Spec，降低模型生成耗时与布局幻觉。
 * @updated 2026-12-13T23:55:00-08:00
 */
import { z } from 'zod';
import { atelierUiCatalog, type AtelierUiSpec } from './catalog.js';

export const UI_TEMPLATE_IDS = ['option_comparison', 'risk_checklist', 'git_diff_review'] as const;

export type UiTemplateId = (typeof UI_TEMPLATE_IDS)[number];

export const optionComparisonDataSchema = z.object({
  summary: z.string().trim().max(400).optional(),
  recommendedId: z.string().trim().min(1).max(80).optional(),
  options: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        title: z.string().trim().min(1).max(100),
        badge: z.string().trim().max(40).optional(),
        summary: z.string().trim().min(1).max(240),
        pros: z.array(z.string().trim().min(1).max(120)).max(5).default([]),
        cons: z.array(z.string().trim().min(1).max(120)).max(5).default([]),
        effort: z.string().trim().max(40).optional(),
        risk: z.enum(['low', 'medium', 'high']).optional(),
      }),
    )
    .min(2)
    .max(5),
  confirmLabel: z.string().trim().min(1).max(60).optional(),
  allowNote: z.boolean().optional(),
});

export const riskChecklistDataSchema = z.object({
  description: z.string().trim().max(400).optional(),
  tone: z.enum(['info', 'warning', 'danger']).optional(),
  checks: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        label: z.string().trim().min(1).max(160),
        detail: z.string().trim().max(240).optional(),
        defaultChecked: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(12),
  approveLabel: z.string().trim().min(1).max(60).optional(),
  rejectLabel: z.string().trim().min(1).max(60).optional(),
  allowComment: z.boolean().optional(),
});

export const gitDiffReviewDataSchema = z.object({
  branch: z.string().trim().max(120).optional(),
  baseBranch: z.string().trim().max(120).optional(),
  summary: z.string().trim().max(400).optional(),
  stats: z.object({
    files: z.number().int().min(0),
    additions: z.number().int().min(0),
    deletions: z.number().int().min(0),
  }),
  files: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(300),
        status: z.enum(['added', 'modified', 'deleted', 'renamed']),
        summary: z.string().trim().max(200).optional(),
        risk: z.enum(['low', 'medium', 'high']).optional(),
      }),
    )
    .min(1)
    .max(30),
  primaryFile: z.string().trim().min(1).max(300).optional(),
  suggestedTicketTitle: z.string().trim().min(1).max(160).optional(),
});

export type OptionComparisonData = z.infer<typeof optionComparisonDataSchema>;
export type RiskChecklistData = z.infer<typeof riskChecklistDataSchema>;
export type GitDiffReviewData = z.infer<typeof gitDiffReviewDataSchema>;

export interface TemplateCompileIssue {
  path: string;
  message: string;
}

export type TemplateCompileResult =
  | { ok: true; templateId: UiTemplateId; spec: AtelierUiSpec }
  | { ok: false; issues: TemplateCompileIssue[] };

function isSafeRelativeFilePath(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[a-zA-Z]:/u.test(trimmed)) {
    return false;
  }
  if (trimmed.includes('\0')) return false;
  return trimmed.split(/[\\/]+/u).every((segment) => segment !== '..');
}

function compileSpec(raw: {
  root: string;
  elements: Record<string, Record<string, unknown>>;
  state?: Record<string, unknown>;
}): AtelierUiSpec {
  const elements = Object.fromEntries(
    Object.entries(raw.elements).map(([id, element]) => [
      id,
      element.children === undefined ? { ...element, children: [] } : element,
    ]),
  );
  return atelierUiCatalog.zodSchema().parse({ ...raw, elements });
}

function compileOptionComparison(data: OptionComparisonData, title?: string): AtelierUiSpec {
  const elements: Record<string, Record<string, unknown>> = {};
  const children: string[] = [];

  const recommended = data.recommendedId
    ? data.options.find((item) => item.id === data.recommendedId)
    : undefined;
  if (recommended || data.summary) {
    elements.summaryAlert = {
      type: 'Alert',
      props: {
        tone: 'info',
        ...(recommended ? { title: `推荐方案：${recommended.title}` } : {}),
        message: data.summary ?? recommended?.summary ?? '',
      },
    };
    children.push('summaryAlert');
  }

  elements.comparisonTable = {
    type: 'Table',
    props: {
      columns: [
        { key: 'title', label: '方案' },
        { key: 'summary', label: '核心定位' },
        { key: 'pros', label: '优势' },
        { key: 'cons', label: '代价/风险' },
        { key: 'effort', label: '投入' },
      ],
      rows: data.options.map((item) => ({
        title: item.badge ? `${item.title} (${item.badge})` : item.title,
        summary: item.summary,
        pros: item.pros.join('；') || '-',
        cons: item.cons.join('；') || '-',
        effort: item.effort ?? (item.risk ? `风险:${item.risk}` : '-'),
      })),
    },
  };
  children.push('comparisonTable');

  elements.optionChoice = {
    type: 'RadioGroup',
    props: {
      label: '选择确认方案',
      required: true,
      value: { $bindState: '/selectedOption' },
      options: data.options.map((item) => ({
        value: item.id,
        label: item.badge ? `${item.title} · ${item.badge}` : item.title,
        description: item.summary,
      })),
    },
  };
  children.push('optionChoice');

  if (data.allowNote) {
    elements.noteInput = {
      type: 'Input',
      props: {
        label: '补充说明（可选）',
        placeholder: '输入约束或补充要求…',
        value: { $bindState: '/note' },
      },
    };
    children.push('noteInput');
  }

  elements.confirmBtn = {
    type: 'Button',
    props: {
      label: data.confirmLabel ?? '确认所选方案并继续',
      variant: 'primary',
    },
    on: {
      press: {
        action: 'send_reply',
        params: {
          message: '我已确认以上方案选择：',
          includeState: true,
        },
      },
    },
  };
  children.push('confirmBtn');

  elements.rootCard = {
    type: 'Card',
    props: {
      title: title ?? '多方案对比确认单',
      badge: `${data.options.length} 个方案`,
      badgeVariant: 'secondary',
      padded: true,
    },
    children,
  };

  return compileSpec({
    root: 'rootCard',
    elements,
    state: {
      selectedOption: recommended?.id ?? '',
      ...(data.allowNote ? { note: '' } : {}),
    },
  });
}

function compileRiskChecklist(data: RiskChecklistData, title?: string): AtelierUiSpec {
  const elements: Record<string, Record<string, unknown>> = {};
  const children: string[] = [];

  if (data.description) {
    elements.riskBanner = {
      type: 'Alert',
      props: {
        tone: data.tone ?? 'warning',
        message: data.description,
      },
    };
    children.push('riskBanner');
  }

  elements.checklistGroup = {
    type: 'CheckboxGroup',
    props: {
      label: '请逐项核对确认',
      required: true,
      value: { $bindState: '/checkedItems' },
      options: data.checks.map((item) => ({
        value: item.id,
        label: item.label,
        ...(item.detail ? { description: item.detail } : {}),
      })),
    },
  };
  children.push('checklistGroup');

  if (data.allowComment) {
    elements.commentField = {
      type: 'Textarea',
      props: {
        label: '审批备注（可选）',
        placeholder: '补充风险说明或回退条件…',
        rows: 2,
        value: { $bindState: '/comment' },
      },
    };
    children.push('commentField');
  }

  elements.approveBtn = {
    type: 'Button',
    props: {
      label: data.approveLabel ?? '确认无误并放行',
      variant: 'primary',
    },
    on: {
      press: {
        action: 'send_reply',
        params: {
          message: '已完成风险检查并批准继续：',
          includeState: true,
        },
      },
    },
  };

  elements.rejectBtn = {
    type: 'Button',
    props: {
      label: data.rejectLabel ?? '暂缓 / 需要调整',
      variant: 'outline',
    },
    on: {
      press: {
        action: 'send_reply',
        params: {
          message: '暂缓当前操作，请先处理风险项。',
          includeState: false,
        },
      },
    },
  };

  elements.actionRow = {
    type: 'Stack',
    props: { direction: 'horizontal', gap: 'sm', wrap: true },
    children: ['approveBtn', 'rejectBtn'],
  };
  children.push('actionRow');

  const defaultChecked = data.checks.filter((c) => c.defaultChecked).map((c) => c.id);
  elements.rootCard = {
    type: 'Card',
    props: {
      title: title ?? '风险检查与审批清单',
      badge: `${data.checks.length} 项检查`,
      badgeVariant: data.tone === 'danger' ? 'danger' : 'warning',
      padded: true,
    },
    children,
  };

  return compileSpec({
    root: 'rootCard',
    elements,
    state: {
      checkedItems: defaultChecked,
      ...(data.allowComment ? { comment: '' } : {}),
    },
  });
}

function compileGitDiffReview(data: GitDiffReviewData, title?: string): AtelierUiSpec {
  const elements: Record<string, Record<string, unknown>> = {};
  const children: string[] = [];

  if (data.summary) {
    elements.diffSummary = {
      type: 'Alert',
      props: {
        tone: 'info',
        ...(data.branch
          ? { title: `${data.branch}${data.baseBranch ? ` → ${data.baseBranch}` : ''}` }
          : {}),
        message: data.summary,
      },
    };
    children.push('diffSummary');
  }

  elements.metricFiles = {
    type: 'Metric',
    props: { label: '变更文件', value: data.stats.files },
  };
  elements.metricAdd = {
    type: 'Metric',
    props: { label: '新增行数', value: `+${data.stats.additions}`, tone: 'success' },
  };
  elements.metricDel = {
    type: 'Metric',
    props: { label: '删除行数', value: `-${data.stats.deletions}`, tone: 'danger' },
  };
  elements.statsGrid = {
    type: 'Grid',
    props: { columns: 3, gap: 'sm' },
    children: ['metricFiles', 'metricAdd', 'metricDel'],
  };
  children.push('statsGrid');

  elements.filesTable = {
    type: 'Table',
    props: {
      columns: [
        { key: 'path', label: '文件' },
        { key: 'status', label: '状态' },
        { key: 'risk', label: '风险' },
        { key: 'summary', label: '变更摘要' },
      ],
      rows: data.files.map((file) => ({
        path: file.path,
        status: file.status,
        risk: file.risk ?? '-',
        summary: file.summary ?? '-',
      })),
    },
  };
  children.push('filesTable');

  const actionChildren: string[] = [];
  elements.openGitBtn = {
    type: 'Button',
    props: { label: '打开 Git 面板', variant: 'primary' },
    on: {
      press: {
        action: 'open_panel',
        params: { target: 'atelier.git' },
      },
    },
  };
  actionChildren.push('openGitBtn');

  if (data.primaryFile && isSafeRelativeFilePath(data.primaryFile)) {
    elements.openFileBtn = {
      type: 'Button',
      props: { label: '查看主变更文件', variant: 'outline' },
      on: {
        press: {
          action: 'open_file',
          params: { path: data.primaryFile },
        },
      },
    };
    actionChildren.push('openFileBtn');
  }

  if (data.suggestedTicketTitle) {
    elements.ticketDraftBtn = {
      type: 'Button',
      props: { label: '创建跟进 Ticket 草案', variant: 'secondary' },
      on: {
        press: {
          action: 'create_ticket_draft',
          params: {
            title: data.suggestedTicketTitle,
            description: data.summary ?? `Review follow-up for ${data.branch ?? 'current changes'}`,
            priority: 'medium',
          },
        },
      },
    };
    actionChildren.push('ticketDraftBtn');
  }

  elements.actionsRow = {
    type: 'Stack',
    props: { direction: 'horizontal', gap: 'sm', wrap: true },
    children: actionChildren,
  };
  children.push('actionsRow');

  elements.rootCard = {
    type: 'Card',
    props: {
      title: title ?? 'Git 变更审核摘要',
      badge: data.branch ?? `${data.stats.files} files`,
      badgeVariant: 'outline',
      padded: true,
    },
    children,
  };

  return compileSpec({ root: 'rootCard', elements });
}

export function compileUiTemplate(
  templateId: string,
  rawData: unknown,
  title?: string,
): TemplateCompileResult {
  if (templateId === 'option_comparison') {
    const parsed = optionComparisonDataSchema.safeParse(rawData);
    if (!parsed.success) {
      return {
        ok: false,
        issues: parsed.error.issues.map((issue) => ({
          path: `data.${issue.path.join('.')}`,
          message: issue.message,
        })),
      };
    }
    return {
      ok: true,
      templateId,
      spec: compileOptionComparison(parsed.data, title),
    };
  }

  if (templateId === 'risk_checklist') {
    const parsed = riskChecklistDataSchema.safeParse(rawData);
    if (!parsed.success) {
      return {
        ok: false,
        issues: parsed.error.issues.map((issue) => ({
          path: `data.${issue.path.join('.')}`,
          message: issue.message,
        })),
      };
    }
    return {
      ok: true,
      templateId,
      spec: compileRiskChecklist(parsed.data, title),
    };
  }

  if (templateId === 'git_diff_review') {
    const parsed = gitDiffReviewDataSchema.safeParse(rawData);
    if (!parsed.success) {
      return {
        ok: false,
        issues: parsed.error.issues.map((issue) => ({
          path: `data.${issue.path.join('.')}`,
          message: issue.message,
        })),
      };
    }
    return {
      ok: true,
      templateId,
      spec: compileGitDiffReview(parsed.data, title),
    };
  }

  return {
    ok: false,
    issues: [{ path: 'template', message: `未知预置模板 "${templateId}"` }],
  };
}
