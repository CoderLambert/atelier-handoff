/**
 * @file 验证多提交的分析、对话审查和手动编辑交互。
 * @implementation 通过 Playwright component project 与本机 HTTP 替身验证双语、模型选择、分析进度与续跑，以及对话修改、撤销、详细编辑和批量分配。
 * @updated 2026-12-30T23:59:00+08:00
 */
import type { ServerResponse } from 'node:http';
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';

const group = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Generated plan',
  body: '',
  unitIds: ['u1'],
};

const snapshot = {
  version: 'v1',
  branch: 'main',
  units: [
    {
      id: 'u1',
      path: 'sample.ts',
      layer: 'unstaged',
      kind: 'hunk',
      description: 'sample change',
      reason: null,
      dependsOn: [],
    },
  ],
  groups: [],
  modelCandidateIds: ['u1'],
  unassignedUnitIds: ['u1'],
  suggestionStatus: 'manual',
  suggestionReason: 'manual',
  coverage: { analyzed: 0, metadataOnly: 0, excluded: 0 },
};

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { GitMultiCommitDialog } from '@features/git/multi-commit/dialog';
  import { useGitMultiCommitReview } from '@features/git/hooks/use-git-multi-commit-review';
  import { uiI18n } from '@/i18n';
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  function App() {
    const review = useGitMultiCommitReview('fixture-project', 'fixture-tree', () => {});
    window.fixture = { review, language: (value) => uiI18n.changeLanguage(value) };
    return (
      <>
        <button onClick={review.start}>Open fixture</button>
        <button onClick={review.startManual}>Open manual fixture</button>
        <GitMultiCommitDialog review={review} restoreFocus={() => {}} />
        <output id="groups">{JSON.stringify(review.groups)}</output>
      </>
    );
  }
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('multi-commit models require explicit analysis, keep edits, and isolate canceled responses', async ({
  page,
}) => {
  const requests: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  let analysisCount = 0;
  let savedPreferences: { model: string | null; effort: string | null } = {
    model: null,
    effort: null,
  };
  let failPreferenceSave = false;
  let holdPreferenceSave = false;
  let heldPreference:
    | { response: ServerResponse; value: { model: string | null; effort: string | null } }
    | undefined;
  let partialMode = false;
  let issueMode = false;
  let failureReason: string | undefined;
  let failFinal = false;
  let expireNext = false;
  let failRequests = 0;
  let held: ServerResponse | undefined;
  let hold = false;
  let progressReads = 0;
  let revealProgress = false;

  await page.setViewportSize({ width: 1440, height: 900 });

  const mounted = await mountComponentBundle(page, {
    entryCode: ENTRY_CODE,
    onRequest: async (req, res, url) => {
      const reqPath = `${url.pathname}${url.search}`;
      if (!url.pathname.startsWith('/api/')) {
        sendJsonResponse(res, 404, {});
        return;
      }
      const body = await readJsonBody(req);
      requests.push({ path: reqPath, method: req.method ?? 'GET', body });

      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, { csrfToken: 'fixture' });
        return;
      }
      if (url.pathname === '/api/settings/git-multi-commit-preferences') {
        if (req.method === 'PATCH' && failPreferenceSave) {
          sendJsonResponse(res, 503, { error: { code: 'UNAVAILABLE' } });
          return;
        }
        if (req.method === 'PATCH') {
          const value = {
            model: typeof body.model === 'string' ? body.model : null,
            effort: typeof body.effort === 'string' ? body.effort : null,
          };
          if (holdPreferenceSave) {
            holdPreferenceSave = false;
            heldPreference = { response: res, value };
            return;
          }
          savedPreferences = value;
        }
        sendJsonResponse(res, 200, savedPreferences);
        return;
      }
      if (url.pathname === '/api/config') {
        sendJsonResponse(res, 200, {
          config: {
            gateway: 'http://127.0.0.1:1',
            model: 'workspace-default',
            magpieEnabled: false,
            maxTurns: 1,
            timeoutMs: 1000,
          },
          capabilities: { commands: true },
          connection: { available: true, message: 'fixture' },
        });
        return;
      }
      if (url.pathname.startsWith('/api/models')) {
        sendJsonResponse(res, 200, {
          defaultModel: 'workspace-default',
          routesAvailable: true,
          models: [
            { id: 'other-model', displayName: 'Other model' },
            {
              id: 'fixed-model',
              displayName: 'Fixed model',
              effort: 'high',
              supportedEfforts: ['high'],
            },
            { id: 'magpie:disabled', source: 'magpie' },
          ],
          discovery: {
            routes: { status: 'ready', modelCount: 1 },
            codex: { status: 'ready', modelCount: 0 },
          },
        });
        return;
      }
      if (reqPath.includes('/commit-analysis-progress?')) {
        progressReads++;
        sendJsonResponse(res, 200, {
          progress: revealProgress
            ? {
                stage: 'batch',
                batchCount: 1,
                completedBatchCount: 0,
                analyzed: 0,
                suggestedGroups: 0,
              }
            : null,
        });
        return;
      }
      if (url.pathname.endsWith('/commit-plan-revise')) {
        sendJsonResponse(res, 200, {
          groups: [{ ...group, title: '对话修改后的标题' }],
          excludedUnitIds: [],
          note: '',
        });
        return;
      }
      if (url.pathname.endsWith('/commit-plan')) {
        if (failureReason && body.generate) {
          sendJsonResponse(res, 200, {
            ...snapshot,
            suggestionStatus: 'partial',
            suggestionReason: failureReason,
            analysisModel: body.model ?? 'workspace-default',
            analysis: {
              id: body.analysisId,
              state: 'partial',
              reason: failureReason,
              batchCount: 7,
              completedBatchCount: 0,
              completedUnitIds: [],
              globalPass: 'pending',
              canResume: true,
              groupLimitReached: false,
              expiresAt: '2099-01-01T00:00:00.000Z',
            },
          });
          return;
        }
        if (issueMode) {
          const regular = Array.from({ length: 240 }, (_, index) => ({
            ...snapshot.units[0],
            id: `regular-${String(index)}`,
            path: `src/file-${String(index)}.ts`,
          }));
          const issues = [
            {
              ...snapshot.units[0],
              id: 'secret-1',
              path: 'tests/secret-one.ts',
              credential: { rule: 'literal', location: { kind: 'addition', line: 12 } },
            },
            {
              ...snapshot.units[0],
              id: 'secret-2',
              path: 'tests/secret-two.ts',
              credential: { rule: 'format', location: { kind: 'addition', line: 3 } },
            },
            {
              ...snapshot.units[0],
              id: 'conflict-1',
              path: 'conflict.ts',
              kind: 'unsupported',
              layer: 'conflict',
              reason: 'conflict',
            },
            { ...snapshot.units[0], id: 'pending-1', path: 'pending.ts' },
            {
              ...snapshot.units[0],
              id: 'pending-3',
              path: 'pending.ts',
              description: '@@ -21,3 +21,3 @@',
            },
            {
              ...snapshot.units[0],
              id: 'pending-2',
              path: 'atomic.ts',
              kind: 'atomic',
              reason: 'diffLimit',
            },
          ];
          const generated = body.generate === true;
          sendJsonResponse(res, 200, {
            ...snapshot,
            units: [...regular, ...issues],
            groups: generated ? [{ ...group, unitIds: regular.map((unit) => unit.id) }] : [],
            modelCandidateIds: [
              ...regular.map((unit) => unit.id),
              'pending-1',
              'pending-2',
              'pending-3',
            ],
            unassignedUnitIds: generated
              ? issues.map((unit) => unit.id)
              : [...regular, ...issues].map((unit) => unit.id),
            suggestionStatus: generated ? 'ready' : 'manual',
            suggestionReason: generated ? null : 'manual',
          });
          return;
        }
        if (partialMode) {
          if (expireNext && body.resume) {
            expireNext = false;
            sendJsonResponse(res, 410, { error: { code: 'GIT_PLAN_ANALYSIS_EXPIRED' } });
            return;
          }
          if (failRequests && (body.generate || body.resume)) {
            failRequests--;
            sendJsonResponse(res, 503, {
              error: { code: 'UNAVAILABLE', message: 'fixture unavailable' },
            });
            return;
          }
          const units = [
            ...snapshot.units,
            { ...snapshot.units[0], id: 'u2', path: 'second.ts' },
            {
              ...snapshot.units[0],
              id: 'u3',
              path: 'blocked.ts',
              credential: { rule: 'format', location: { kind: 'addition', line: 1 } },
            },
          ];
          const nextGroup = {
            ...group,
            id: '22222222-2222-4222-8222-222222222222',
            title: 'Second',
            unitIds: ['u2'],
          };
          const resumed = body.resume === true && body.generate === true;
          const hasAnalysis = Boolean(body.generate || body.resume);
          const complete = resumed && !failFinal;
          const reason = complete ? null : resumed ? 'http' : 'timeout';
          const analysis = hasAnalysis
            ? {
                id: body.analysisId,
                state: complete ? 'complete' : 'partial',
                reason,
                batchCount: 2,
                completedBatchCount: resumed ? 2 : 1,
                completedUnitIds: resumed ? ['u1', 'u2'] : ['u1'],
                globalPass: complete ? 'completed' : 'pending',
                canResume: !complete,
                groupLimitReached: false,
                expiresAt: '2099-01-01T00:00:00.000Z',
              }
            : undefined;
          sendJsonResponse(res, 200, {
            ...snapshot,
            units,
            modelCandidateIds: ['u1', 'u2'],
            ...(analysis ? { analysis } : {}),
            groups: hasAnalysis ? (resumed ? [group, nextGroup] : [group]) : [],
            unassignedUnitIds: hasAnalysis ? (resumed ? ['u3'] : ['u2', 'u3']) : ['u1', 'u2', 'u3'],
            suggestionStatus: hasAnalysis ? (complete ? 'ready' : 'partial') : 'manual',
            suggestionReason: hasAnalysis ? reason : 'manual',
            coverage: {
              analyzed: hasAnalysis ? (resumed ? 2 : 1) : 0,
              metadataOnly: 0,
              excluded: 0,
            },
          });
          return;
        }
        if (!body.generate) {
          sendJsonResponse(res, 200, snapshot);
          return;
        }
        analysisCount++;
        if (hold) {
          held = res;
          return;
        }
        sendJsonResponse(
          res,
          200,
          analysisCount === 1
            ? {
                ...snapshot,
                suggestionReason: 'timeout',
                analysisModel: body.model ?? 'workspace-default',
              }
            : {
                ...snapshot,
                analysisModel: body.model ?? 'workspace-default',
                groups: [group],
                unassignedUnitIds: [],
                suggestionStatus: 'ready',
                suggestionReason: null,
                coverage: { analyzed: 1, metadataOnly: 0, excluded: 0 },
              },
        );
        return;
      }
      sendJsonResponse(res, 404, {});
    },
    onBeforeClose: () => {
      heldPreference?.response.end();
      held?.end();
    },
  });

  try {
    await page.getByRole('button', { name: 'Open fixture' }).click();
    const analyze = page.getByRole('button', { name: '让 AI 规划分组', exact: true });
    await analyze.waitFor();
    await page.getByText('尚未开始 AI 规划', { exact: true }).waitFor();
    await page
      .getByRole('textbox', { name: '补充提交要求（可选）', exact: true })
      .fill('代码和文档分开');
    expect(await page.locator('.git-multi-commit-unit').count()).toBe(0);
    expect(await page.getByRole('button', { name: '核对提交预览' }).count()).toBe(0);
    expect(analysisCount).toBe(0);
    expect(progressReads).toBe(0);
    expect(
      requests
        .filter((request) => request.path.endsWith('/commit-plan'))
        .map((request) => request.body),
    ).toEqual([{ locale: 'zh-CN', generate: false }]);

    const picker = page.getByRole('button', { name: '模型与推理深度', exact: true });
    expect((await picker.textContent()) ?? '').toMatch(/workspace-default/);
    await picker.click();
    expect(await page.getByRole('option', { name: /Magpie\/disabled/ }).isDisabled()).toBe(true);

    holdPreferenceSave = true;
    const firstPreferenceRequest = page.waitForRequest(
      (request) =>
        request.url().endsWith('/api/settings/git-multi-commit-preferences') &&
        request.method() === 'PATCH',
    );
    await page.getByRole('option', { name: /Other model/ }).click();
    await firstPreferenceRequest;
    await page.getByRole('combobox', { name: '选择推理深度' }).click();
    await page.getByRole('option', { name: /^高/ }).click();
    await page.waitForFunction("window.fixture.review.effort === 'high'");
    expect(await analyze.isDisabled()).toBe(true);
    expect(heldPreference).toBeDefined();
    if (heldPreference) {
      savedPreferences = heldPreference.value;
      sendJsonResponse(heldPreference.response, 200, savedPreferences);
      heldPreference = undefined;
    }
    await page.waitForFunction('window.fixture.review.preferencesSaving === false');
    expect(savedPreferences).toEqual({ model: 'other-model', effort: 'high' });
    expect(analysisCount).toBe(0);

    await analyze.click();
    await page
      .getByText('AI 分析超时，未生成完整计划；可重试或手动分组。', { exact: true })
      .waitFor();
    expect(requests.find((request) => request.body.generate === true)?.body.model).toBe(
      'other-model',
    );
    expect(requests.find((request) => request.body.generate === true)?.body.version).toBe('v1');
    expect(requests.find((request) => request.body.generate === true)?.body.effort).toBe('high');
    expect(requests.find((request) => request.body.generate === true)?.body.instruction).toBe(
      '代码和文档分开',
    );
    expect(savedPreferences).toEqual({ model: 'other-model', effort: 'high' });

    hold = true;
    await page.getByRole('button', { name: '重新开始 AI 规划', exact: true }).click();
    await page.getByText('正在分析工作区改动…', { exact: true }).first().waitFor();
    revealProgress = true;
    await page.getByText('正在分析第 1 / 1 批', { exact: true }).waitFor();
    expect(
      await page.getByRole('progressbar', { name: '已完成的分析批次' }).getAttribute('value'),
    ).toBe('0');
    expect(progressReads).toBeGreaterThan(0);
    expect(analysisCount).toBe(2);

    const lastAnalysis = requests.filter(({ body }) => body.generate === true).at(-1);
    const lookupProgress = requests
      .filter(({ path: reqPath }) => reqPath.includes('/commit-analysis-progress?'))
      .at(-1);
    expect(lookupProgress).toBeDefined();
    if (lookupProgress) {
      const progressParams = new URL(lookupProgress.path, 'http://127.0.0.1').searchParams;
      expect(lookupProgress.method).toBe('GET');
      expect(progressParams.get('analysisId')).toBe(lastAnalysis?.body.analysisId);
      expect(progressParams.get('version')).toBe('v1');
    }
    expect(
      await page
        .getByText('AI 分析超时，未生成完整计划；可重试或手动分组。', { exact: true })
        .count(),
    ).toBe(0);
    expect(await picker.isDisabled()).toBe(true);

    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open fixture' }).click();
    await analyze.waitFor();
    expect((await picker.textContent()) ?? '').toMatch(/other-model|Other model/);
    expect(
      (await page.getByRole('combobox', { name: '选择推理深度' }).textContent()) ?? '',
    ).toMatch(/高/);

    const progressAtClose = progressReads;
    if (held) {
      sendJsonResponse(held, 200, {
        ...snapshot,
        groups: [group],
        unassignedUnitIds: [],
        suggestionStatus: 'ready',
      });
      held = undefined;
    }
    hold = false;
    await page.waitForFunction('window.fixture.review.preparing === false');
    expect(await page.locator('#groups').textContent()).toBe('[]');
    await page.waitForTimeout(1100);
    expect(progressReads).toBe(progressAtClose);

    await picker.click();
    await page.getByRole('button', { name: '手动输入模型 ID', exact: true }).click();
    const manual = page.getByRole('textbox', { name: '模型 ID', exact: true });
    await manual.fill('magpie:disabled');
    expect(await page.getByRole('button', { name: '使用此模型', exact: true }).isDisabled()).toBe(
      true,
    );
    expect(savedPreferences).toEqual({ model: 'other-model', effort: 'high' });

    await manual.fill('custom-model');
    await page.getByRole('button', { name: '使用此模型', exact: true }).click();
    await analyze.click();
    await page.getByRole('textbox', { name: '告诉 AI 怎么改', exact: true }).fill('改写第一条标题');
    await page.getByRole('button', { name: '发送修改要求', exact: true }).click();
    await page.getByRole('button', { name: '撤销上次 AI 修改', exact: true }).waitFor();
    expect(await page.locator('#groups').innerText()).toMatch(/对话修改后的标题/);
    expect(
      requests.find((request) => request.path.endsWith('/commit-plan-revise'))?.body.version,
    ).toBe('v1');

    await page.getByRole('button', { name: '撤销上次 AI 修改', exact: true }).click();
    expect(await page.locator('#groups').innerText()).toMatch(/Generated plan/);
    await page.getByRole('button', { name: '展开详细编辑与差异', exact: true }).click();
    const subject = page.getByRole('textbox', { name: '提交标题', exact: true });
    await subject.waitFor();
    await subject.fill('Keep my edited plan');
    expect(await subject.inputValue()).toBe('Keep my edited plan');
    expect(await analyze.count()).toBe(0);
    expect(await picker.count()).toBe(0);
    await page.getByText('上次 AI 分析模型：custom-model。', { exact: false }).waitFor();

    await page.evaluate("window.fixture.language('en')");
    await page.getByText('AI groups are ready for review', { exact: true }).waitFor();
    expect(
      requests.filter((request) => request.path === '/api/config' && request.method !== 'GET')
        .length,
    ).toBe(0);
    expect(requests.filter((request) => request.body.generate === true).at(-1)?.body.model).toBe(
      'custom-model',
    );
    expect(
      requests.filter((request) => request.body.generate === true).at(-1)?.body.effort,
    ).toBeUndefined();

    await page.keyboard.press('Escape');
    partialMode = true;
    await page.getByRole('button', { name: 'Open fixture' }).click();
    await page.getByRole('button', { name: 'Plan groups with AI', exact: true }).click();
    const continueButton = page.getByRole('button', {
      name: 'Continue analyzing remaining changes',
      exact: true,
    });
    await continueButton.waitFor();
    expect(
      await page
        .getByText('Analyzed 1 of 2 eligible changes. Metadata only: 0.', { exact: true })
        .isVisible(),
    ).toBe(true);

    await page.getByRole('button', { name: 'Open detailed review', exact: true }).click();
    await page.getByRole('radio', { name: 'Needs a decision', exact: true }).check();
    const blockedRow = page.locator('.git-multi-commit-unit').filter({ hasText: 'blocked.ts' });
    expect(await blockedRow.innerText()).toMatch(/Added line 1.*known credential format/);
    await blockedRow.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Keep uncommitted', exact: true }).click();

    const editableTitle = page.getByRole('textbox', { name: 'Commit subject', exact: true });
    await editableTitle.fill('Keep edited title');
    const footerReasons = page.locator('.git-multi-commit-blocking');
    expect((await footerReasons.textContent()) ?? '').toMatch(/1 change has not been analyzed/);
    expect(await page.getByRole('button', { name: 'Review commit previews' }).isDisabled()).toBe(
      true,
    );

    await footerReasons.getByRole('button', { name: 'Not analyzed', exact: true }).click();
    expect(await page.locator('.git-multi-commit-unit code').allTextContents()).toEqual([
      'second.ts',
    ]);
    expect(await page.getByRole('radio', { name: 'Not analyzed', exact: true }).isChecked()).toBe(
      true,
    );

    const previousAnalysis = requests.filter((request) => request.body.generate === true).at(-1)
      ?.body.analysisId;
    failFinal = true;
    await continueButton.click();
    await page.waitForFunction(
      () => JSON.parse(document.querySelector('#groups')?.textContent ?? '[]').length === 2,
    );
    const groups = JSON.parse((await page.locator('#groups').textContent()) ?? '[]') as Array<{
      title: string;
      unitIds: string[];
    }>;
    expect(groups[0]?.title).toBe('Keep edited title');
    expect(groups[1]?.unitIds).toEqual(['u2']);

    const retryFinal = page.getByRole('button', { name: 'Retry final grouping', exact: true });
    await retryFinal.waitFor();
    expect(await page.getByText(/All batches were analyzed/).isVisible()).toBe(true);
    expect(await page.getByRole('radio', { name: 'Not analyzed', exact: true }).count()).toBe(0);
    expect(await page.getByRole('button', { name: 'Review commit previews' }).isEnabled()).toBe(
      true,
    );
    expect(await page.getByRole('button', { name: 'Create commits' }).isDisabled()).toBe(true);

    let resumedRequest = requests.filter((request) => request.body.generate === true).at(-1)?.body;
    expect(resumedRequest?.analysisId).toBe(previousAnalysis);
    expect(resumedRequest?.resume).toBe(true);
    expect(resumedRequest?.model).toBe('custom-model');

    await page.evaluate("window.fixture.language('zh-CN')");
    failFinal = false;
    await page.getByRole('button', { name: '重试最终分组整理', exact: true }).click();
    await page.getByText('AI 分组已就绪', { exact: true }).waitFor();
    resumedRequest = requests.filter((request) => request.body.generate === true).at(-1)?.body;
    expect(resumedRequest?.locale).toBe('en');
    expect(resumedRequest?.analysisId).toBe(previousAnalysis);
    expect(JSON.parse((await page.locator('#groups').textContent()) ?? '[]')).toEqual(groups);
    expect(await page.evaluate('window.fixture.review.excludedUnitIds')).toEqual(['u3']);

    await page.evaluate("window.fixture.language('en')");
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open fixture' }).click();
    failRequests = 2;
    await page.getByRole('button', { name: 'Plan groups with AI', exact: true }).click();
    const checkButton = page.getByRole('button', { name: 'Check analysis status', exact: true });
    await checkButton.waitFor();
    const failedId = requests.filter((request) => request.body.generate === true).at(-1)
      ?.body.analysisId;
    const generationCount = requests.filter((request) => request.body.generate === true).length;
    await checkButton.click();
    await page
      .getByRole('button', { name: 'Continue analyzing remaining changes', exact: true })
      .waitFor();
    const lookup = requests.filter((request) => request.body.resume === true).at(-1)?.body;
    expect(lookup?.analysisId).toBe(failedId);
    expect(lookup?.generate).toBe(false);
    expect(requests.filter((request) => request.body.generate === true).length).toBe(
      generationCount,
    );

    await page.getByRole('button', { name: 'Open detailed review', exact: true }).click();
    const preserved = page.getByRole('textbox', { name: 'Commit subject', exact: true });
    await preserved.fill('Edited before expiry');
    expireNext = true;
    await continueButton.click();
    await page.getByText(/This analysis expired/).waitFor();
    expect(await preserved.inputValue()).toBe('Edited before expiry');
    await page.getByRole('button', { name: 'Start AI planning again', exact: true }).click();
    await continueButton.waitFor();
    expect(
      requests.filter((request) => request.body.generate === true).at(-1)?.body.analysisId,
    ).not.toBe(failedId);
    expect(await preserved.inputValue()).toBe('Edited before expiry');

    await page.keyboard.press('Escape');
    partialMode = false;
    issueMode = true;
    await page.getByRole('button', { name: 'Open fixture' }).click();
    await page.getByText('AI planning has not started', { exact: true }).waitFor();
    expect(await page.getByRole('dialog').innerText()).toMatch(/Changes in this worktree: 246/);
    expect(await page.locator('.git-multi-commit-unit').count()).toBe(0);
    await page.getByRole('button', { name: 'Plan groups with AI', exact: true }).click();
    await page.waitForFunction(
      () =>
        JSON.parse(document.querySelector('#groups')?.textContent ?? '[]')[0]?.unitIds.length ===
        240,
    );
    await page.getByRole('button', { name: 'Open detailed review', exact: true }).click();
    expect(await page.getByRole('radio', { name: 'Group changes' }).isChecked()).toBe(true);
    await page.getByRole('radio', { name: 'Needs a decision' }).check();
    await page
      .getByRole('button', { name: 'Retain pending items in Possible credentials (2)' })
      .waitFor();
    expect(
      await page.getByRole('radio', { name: 'Needs a decision', exact: true }).isChecked(),
    ).toBe(true);
    const visibleIssues = await page
      .locator('.git-multi-commit-unit:visible code')
      .allTextContents();
    expect(await page.getByRole('button', { name: /Read \/ size \/ budget/ }).count()).toBe(0);
    expect(await page.getByRole('button', { name: /^Ungrouped by the model/ }).innerText()).toMatch(
      /3 changes/,
    );
    expect(visibleIssues.sort()).toEqual([
      'atomic.ts',
      'conflict.ts',
      'pending.ts',
      'pending.ts',
      'tests/secret-one.ts',
      'tests/secret-two.ts',
    ]);

    const fileSelection = page.getByRole('checkbox', {
      name: 'Select changes in pending.ts',
      exact: true,
    });
    await fileSelection.waitFor();
    await page
      .getByRole('button', { name: 'Retain pending items in Possible credentials (2)' })
      .click();
    const retained = (await page.evaluate('window.fixture.review.excludedUnitIds')) as string[];
    expect(retained.sort()).toEqual(['secret-1', 'secret-2']);
    expect(
      (await page.locator('.git-multi-commit-unit:visible code').allTextContents()).sort(),
    ).toEqual(['atomic.ts', 'conflict.ts', 'pending.ts', 'pending.ts']);
    const remainingGroups = JSON.parse(
      (await page.locator('#groups').textContent()) ?? '[]',
    ) as Array<{ unitIds: string[] }>;
    expect(remainingGroups[0]?.unitIds.length).toBe(240);

    await page.getByRole('radio', { name: 'Retained', exact: true }).check();
    expect(
      (await page.locator('.git-multi-commit-unit:visible code').allTextContents()).sort(),
    ).toEqual(['tests/secret-one.ts', 'tests/secret-two.ts']);
    const retainedRow = page
      .locator('.git-multi-commit-unit')
      .filter({ hasText: 'tests/secret-one.ts' });
    await retainedRow.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Unassigned', exact: true }).click();
    expect(await page.evaluate('window.fixture.review.excludedUnitIds')).toEqual(['secret-2']);

    await page.getByRole('radio', { name: 'Needs a decision', exact: true }).check();
    expect(
      await page
        .locator('.git-multi-commit-unit:visible code')
        .filter({ hasText: 'tests/secret-one.ts' })
        .count(),
    ).toBe(1);

    const modelSelection = page.getByRole('checkbox', {
      name: 'Select Ungrouped by the model',
      exact: true,
    });
    const credentialSelection = page.getByRole('checkbox', {
      name: 'Select Possible credentials',
      exact: true,
    });
    const destination = page.getByRole('combobox', { name: 'Batch destination', exact: true });
    const applyBatch = page.getByRole('button', { name: 'Apply to selection', exact: true });
    await fileSelection.check();
    expect(await modelSelection.getAttribute('aria-checked')).toBe('mixed');
    await credentialSelection.check();
    await destination.click();
    expect(
      await page
        .getByRole('option', { name: 'Commit 1: Generated plan', exact: true })
        .isDisabled(),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await credentialSelection.uncheck();
    await destination.click();
    await page.getByRole('option', { name: 'Commit 1: Generated plan', exact: true }).click();
    expect(await page.locator('#groups').textContent()).toBe(JSON.stringify(remainingGroups));
    await applyBatch.click();
    const assigned = JSON.parse((await page.locator('#groups').textContent()) ?? '[]') as Array<{
      unitIds: string[];
    }>;
    expect(assigned[0]?.unitIds.slice(-2)).toEqual(['pending-1', 'pending-3']);

    await modelSelection.check();
    await credentialSelection.check();
    await page.getByRole('checkbox', { name: 'Select Conflicts', exact: true }).check();
    await destination.click();
    await page.getByRole('option', { name: 'Keep uncommitted', exact: true }).click();
    await applyBatch.click();
    const newlyRetained = (await page.evaluate(
      'window.fixture.review.excludedUnitIds',
    )) as string[];
    expect(newlyRetained.sort()).toEqual(['conflict-1', 'pending-2', 'secret-1', 'secret-2']);
    expect(await page.getByRole('button', { name: 'Review commit previews' }).isDisabled()).toBe(
      true,
    );
    expect((await page.locator('.git-multi-commit-blocking').textContent()) ?? '').toMatch(
      /Resolve the conflict/,
    );

    await page.keyboard.press('Escape');
    issueMode = false;
    const inferenceBeforeManual = requests.filter(({ body }) => body.generate === true).length;
    await page.getByRole('button', { name: 'Open manual fixture' }).click();
    const manualPlan = page.getByRole('dialog', { name: 'Manual commit', exact: true });
    await manualPlan
      .getByRole('textbox', { name: 'Commit subject', exact: true })
      .fill('Manual title');
    await manualPlan.getByRole('radio', { name: 'Needs a decision' }).check();
    await manualPlan
      .locator('.git-multi-commit-unit')
      .filter({ hasText: 'sample.ts' })
      .getByRole('checkbox')
      .check();
    await manualPlan.getByRole('combobox', { name: 'Batch destination', exact: true }).click();
    await page.getByRole('option', { name: 'Commit 1: Manual title', exact: true }).click();
    await manualPlan.getByRole('button', { name: 'Apply to selection' }).click();
    expect(
      await manualPlan.getByRole('button', { name: 'Review commit previews' }).isEnabled(),
    ).toBe(true);
    expect(await manualPlan.getByRole('button', { name: 'Plan groups with AI' }).count()).toBe(0);
    expect(requests.filter(({ body }) => body.generate === true).length).toBe(
      inferenceBeforeManual,
    );
    await page.keyboard.press('Escape');

    for (const [reason, text] of [
      ['invalid-response', 'The model returned commit groups with invalid fields.'],
      [
        'invalid-envelope',
        'The gateway returned an unrecognized message format or completion status.',
      ],
      ['invalid-json', 'The model did not return a complete JSON plan.'],
      ['truncated', 'The model output was cut off at its length limit.'],
      ['response-too-large', 'The model response exceeded the processing limit.'],
      ['unknown-id', 'The model returned a change identifier outside this batch.'],
      ['duplicate-id', 'The model assigned a change more than once.'],
      ['missing-id', 'The model omitted some changes from this batch.'],
    ] as const) {
      failureReason = reason;
      await page.getByRole('button', { name: 'Open fixture' }).click();
      await page.getByRole('button', { name: 'Plan groups with AI', exact: true }).click();
      await page.getByText(text, { exact: false }).waitFor();
      if (reason === 'missing-id') {
        const first = requests.filter((request) => request.body.generate === true).at(-1)
          ?.body.analysisId;
        const retryPicker = page.getByRole('button', {
          name: 'Model and reasoning effort',
          exact: true,
        });
        await retryPicker.click();
        await page.getByRole('option', { name: /Other model/ }).click();
        await page.getByRole('button', { name: 'Start AI planning again', exact: true }).click();
        await page.getByText(text, { exact: false }).waitFor();
        const retry = requests.filter((request) => request.body.generate === true).at(-1)?.body;
        expect(retry?.model).toBe('other-model');
        expect(retry?.analysisId).not.toBe(first);
      }
      await page.keyboard.press('Escape');
    }

    await page.getByRole('button', { name: 'Open fixture' }).click();
    await page.getByRole('combobox', { name: 'Choose reasoning effort' }).click();
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/settings/git-multi-commit-preferences') &&
          response.request().method() === 'PATCH',
      ),
      page.getByRole('option', { name: /^Medium/ }).click(),
    ]);
    expect(savedPreferences).toEqual({ model: 'other-model', effort: 'medium' });

    await page.reload();
    await page.getByRole('button', { name: 'Open fixture' }).click();
    await page.getByRole('button', { name: '让 AI 规划分组', exact: true }).waitFor();
    expect(
      (await page.getByRole('button', { name: '模型与推理深度', exact: true }).textContent()) ?? '',
    ).toMatch(/other-model|Other model/);
    expect(
      (await page.getByRole('combobox', { name: '选择推理深度' }).textContent()) ?? '',
    ).toMatch(/中/);

    await page.getByRole('button', { name: '模型与推理深度', exact: true }).click();
    await page.getByRole('option', { name: /Fixed model/ }).click();
    const fixed = page.getByRole('combobox', { name: '选择推理深度' });
    await page.waitForFunction(() =>
      document.querySelector('[aria-label="选择推理深度"]')?.hasAttribute('disabled'),
    );
    expect(await fixed.isDisabled()).toBe(true);
    expect((await fixed.textContent()) ?? '').toMatch(/高/);

    await page.getByRole('button', { name: '让 AI 规划分组', exact: true }).click();
    await page.getByText('模型遗漏了本批次的一些变更，请重试。', { exact: true }).waitFor();
    const fixedRequest = requests.filter((request) => request.body.generate === true).at(-1)?.body;
    expect(fixedRequest?.model).toBe('fixed-model');
    expect(fixedRequest?.effort).toBeUndefined();

    failPreferenceSave = true;
    await page.getByRole('button', { name: '模型与推理深度', exact: true }).click();
    await page.getByRole('option', { name: /Other model/ }).click();
    const saveError = page.getByRole('alert').filter({ hasText: '当前选择尚未保存' });
    await saveError.waitFor();
    expect(
      (await page.getByRole('button', { name: '模型与推理深度', exact: true }).textContent()) ?? '',
    ).toMatch(/other-model|Other model/);

    failPreferenceSave = false;
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/settings/git-multi-commit-preferences') &&
          response.request().method() === 'PATCH' &&
          response.ok(),
      ),
      saveError.getByRole('button', { name: '重试' }).click(),
    ]);
    expect(savedPreferences).toEqual({ model: 'other-model', effort: null });
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
