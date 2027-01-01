/**
 * @file 验证 Gemini 任务工作台的首发、后台跟踪、原会话追问与旧批量入口。
 * @implementation 隔离 Chromium 使用 HTTP 和桌面布局替身，核对项目作用域、控制权、原生槽位遮挡与人工验证提示。
 * @updated 2027-01-02T00:10:35+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import type { CloudTurn } from '@shared/desktop/cloud-sessions';

const projectA = '660e8400-e29b-41d4-a716-446655440001';
const projectB = '660e8400-e29b-41d4-a716-446655440002';
const sessionUrl = 'https://gemini.google.com/u/2/app/project-turn';
const paths = {
  status: '/api/cloud-sessions/turns/status',
  start: '/api/cloud-sessions/turns/start',
  recheck: '/api/cloud-sessions/turns/recheck',
  stop: '/api/cloud-sessions/turns/stop',
  followUp: '/api/cloud-sessions/turns/follow-up',
  launch: '/api/cloud-sessions/launch',
};

const entryCode = `
  import React, {useRef, useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
  import {uiI18n} from '@/i18n';
  import {CloudSessionLauncherDialog} from '@/app/browser/cloud-session-launcher-dialog';
  import {CloudTurnNotices} from '@/app/browser/cloud-turns/notices';
  import {useNativeBrowserSlot} from '@/app/browser/use-native-browser-slot';
  import {hostToastStore} from '@components/ui/toast-store';
  import {TooltipProvider} from '@components/ui/tooltip';

  const client = new QueryClient();
  const bridge = {
    async command(...args) {
      document.getElementById('last-command').textContent = JSON.stringify(args);
    },
    layout(projectId, bounds) {
      document.getElementById('last-layout').textContent = bounds ? 'visible' : 'hidden';
    },
  };

  function Browser({projectId, controlled}) {
    const slot = useRef(null);
    useNativeBrowserSlot(slot, projectId, bridge);
    const state = {projectId, control: controlled, tabs: []};
    return <>
      <CloudSessionLauncherDialog projectId={projectId} bridge={bridge} state={state} />
      <div ref={slot} style={{width:300,height:100}} />
    </>;
  }

  function App() {
    const [projectId, setProject] = useState('${projectA}');
    const [panel, setPanel] = useState(true);
    const [controlled, setControlled] = useState(false);
    const [toast, setToast] = useState('');
    React.useEffect(() => hostToastStore.subscribe(() =>
      setToast(hostToastStore.getSnapshot().at(-1)?.message ?? '')
    ), []);
    return <>
      <button onClick={() => setPanel(value => !value)}>Toggle browser</button>
      <button onClick={() => setControlled(value => !value)}>Toggle manual control</button>
      <button onClick={() => setProject('${projectB}')}>Project B</button>
      <CloudTurnNotices key={projectId} projectId={projectId} />
      {panel ? <Browser key={projectId} projectId={projectId} controlled={controlled} /> : null}
      <output id="toast">{toast}</output>
      <output id="last-command" />
      <output id="last-layout" />
    </>;
  }

  void uiI18n.changeLanguage('en').then(() => {
    createRoot(document.getElementById('app')).render(
      <QueryClientProvider client={client}><TooltipProvider><App /></TooltipProvider></QueryClientProvider>,
    );
  });
`;

const bodyHtml = `
  <style>
    .react-dialog-overlay{position:fixed;inset:0}
    .react-dialog{position:fixed;left:25%;top:10px;background:white;max-height:90vh;overflow:auto}
  </style>
  <div id="app"></div>
`;

test('tracks the project turn with the browser hidden and reopens the original conversation', async ({
  page,
  mountBundle,
  apiRouter,
}) => {
  let turn: CloudTurn | undefined;
  apiRouter
    .get('/api/bootstrap', { csrfToken: 'fixture' })
    .post(paths.status, ({ body }) => ({
      turns: turn && body.projectId === projectA ? [turn] : [],
    }))
    .post(paths.start, ({ body }) => {
      turn = {
        turnId: 'initial',
        requestId: String(body.requestId),
        branchName: String(body.branchName),
        status: 'waiting',
        turnCount: 1,
        sessionUrl,
      };
      return { turn };
    })
    .post(paths.stop, () => {
      if (turn) turn.status = 'stopped';
      return { turn };
    })
    .post(paths.recheck, () => {
      if (turn) turn.status = 'waiting';
      return { turn };
    })
    .post(paths.followUp, ({ body }) => {
      if (turn) {
        turn = {
          ...turn,
          turnId: 'follow-up',
          requestId: String(body.requestId),
          status: 'waiting',
          turnCount: 2,
          replyText: undefined,
        };
      }
      return { turn };
    });

  await mountBundle({ entryCode, bodyHtml, serveHttp: true, onRequest: apiRouter.handler });
  const trigger = page.getByRole('button', {
    name: /Cloud session launcher|Tasks in progress|Tracked sessions/,
  });
  const dialog = page.getByRole('dialog');
  await expect(page.locator('#last-layout')).toHaveText('visible');
  await page.getByRole('button', { name: 'Toggle manual control' }).click();
  await trigger.click();
  await expect(page.locator('#last-layout')).toHaveText('hidden');
  await dialog.getByRole('radio', { name: 'Send automatically' }).click();
  await expect(dialog.getByRole('button', { name: 'Send tasks' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  expect(apiRouter.requests({ path: paths.start })).toHaveLength(0);
  await page.getByRole('button', { name: 'Toggle manual control' }).click();
  await trigger.click();
  const entry = dialog.getByRole('textbox', { name: 'Gemini home page URL' });
  await entry.fill('https://gemini.google.com/gem/unsupported');
  await dialog.getByRole('button', { name: 'Send tasks' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Use the Gemini home page');
  expect(apiRouter.requests({ path: paths.start })).toHaveLength(0);
  await entry.fill('https://gemini.google.com/u/2/app');

  await dialog.getByRole('button', { name: 'Send tasks' }).evaluate((button) => {
    if (button instanceof HTMLButtonElement) {
      button.click();
      button.click();
    }
  });
  await expect(dialog.getByText('Waiting for Gemini')).toBeVisible();
  expect(apiRouter.requests({ path: paths.start })).toHaveLength(1);
  expect(apiRouter.requests({ path: paths.start })[0]?.body).toMatchObject({
    projectId: projectA,
    requestId: expect.any(String),
    branchName: 'feat/cloud-session-smoke',
    entryUrl: 'https://gemini.google.com/u/2/app',
  });
  await dialog.getByRole('button', { name: 'Stop local tracking' }).click();
  await expect(dialog.getByText('Local tracking stopped')).toBeVisible();
  await dialog.getByRole('button', { name: 'Recheck' }).click();
  await expect(dialog.getByText('Waiting for Gemini')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Toggle browser' }).click();
  if (turn) {
    turn.status = 'completed';
    turn.replyText = 'Stored the calibration code.';
  }
  await expect(page.locator('#toast')).toContainText('Gemini replied');
  await page.getByRole('button', { name: 'Toggle browser' }).click();
  await trigger.click();
  await expect(dialog.getByText('Stored the calibration code.')).toBeVisible();
  await dialog.getByRole('button', { name: 'View original conversation' }).click();
  await expect(page.locator('#last-command')).toHaveText(
    JSON.stringify([projectA, 'open-tab', sessionUrl]),
  );

  await trigger.click();
  await dialog.getByRole('button', { name: 'Follow up', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Follow-up message' }).fill('What was the code?');
  await dialog.getByRole('button', { name: 'Send follow-up' }).click();
  await expect(dialog.getByText('Turn 2')).toBeVisible();
  expect(apiRouter.requests({ path: paths.followUp })[0]?.body).toEqual({
    projectId: projectA,
    turnId: 'initial',
    requestId: expect.any(String),
    promptText: 'What was the code?',
  });

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Project B' }).click();
  await trigger.click();
  await dialog.getByRole('radio', { name: 'Tracked sessions' }).click();
  await expect(dialog.getByText('This project has no tracked sessions yet.')).toBeVisible();
});

test('preserves the legacy batch prefill and ordinary chat launcher', async ({
  page,
  mountBundle,
  apiRouter,
}) => {
  apiRouter
    .get('/api/bootstrap', { csrfToken: 'fixture' })
    .post(paths.status, { turns: [] })
    .post(paths.launch, { results: [] });
  await mountBundle({ entryCode, bodyHtml, serveHttp: true, onRequest: apiRouter.handler });
  await page.getByRole('button', { name: 'Cloud session launcher (Gemini Web)' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await dialog.getByRole('button', { name: 'Launch Gemini Web' }).click();
  await expect.poll(() => apiRouter.requests({ path: paths.launch }).length).toBe(1);
  await dialog.getByRole('radio', { name: 'Standard chat' }).click();
  await dialog.getByRole('radio', { name: 'Send automatically' }).click();
  await dialog.getByRole('button', { name: 'Launch Gemini Web' }).click();
  await expect.poll(() => apiRouter.requests({ path: paths.launch }).length).toBe(2);
  const [prefill, chat] = apiRouter.requests({ path: paths.launch });
  expect(prefill?.body).toMatchObject({
    projectId: projectA,
    mode: 'prefill',
    sessionKind: 'task',
  });
  expect(prefill?.body.tasks).toHaveLength(2);
  expect(chat?.body).toMatchObject({ projectId: projectA, mode: 'auto-send', sessionKind: 'chat' });
  expect(chat?.body.tasks).toHaveLength(2);
  expect(apiRouter.requests({ path: paths.start })).toHaveLength(0);
});

const verificationLabels = {
  en: {
    trigger: 'Tracked sessions (1)',
    paused: 'Paused',
    recheck: 'Recheck',
    followUp: 'Follow up',
    manual: 'Complete it manually in the browser or recheck later.',
    avoidResend: 'Do not resend while the send status is unknown.',
  },
  zh: {
    trigger: '任务记录（1）',
    paused: '已暂停',
    recheck: '重新核对',
    followUp: '继续追问',
    manual: '请在浏览器中手动完成验证，或稍后重新核对。',
    avoidResend: '发送结果未确认前，请勿重发。',
  },
};

for (const [locale, labels] of Object.entries(verificationLabels)) {
  test(`explains manual Google verification without resending (${locale})`, async ({
    page,
    mountBundle,
    apiRouter,
  }) => {
    const turn: CloudTurn = {
      turnId: 'verification',
      requestId: 'verification-request',
      branchName: 'verification check',
      status: 'paused',
      message: 'verification_required',
      turnCount: 1,
      sessionUrl,
    };
    apiRouter
      .get('/api/bootstrap', { csrfToken: 'fixture' })
      .post(paths.status, { turns: [turn] })
      .post(paths.recheck, { turn });
    await mountBundle({
      entryCode: entryCode.replace("changeLanguage('en')", `changeLanguage('${locale}')`),
      bodyHtml,
      serveHttp: true,
      onRequest: apiRouter.handler,
    });
    await page.getByRole('button', { name: labels.trigger }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(labels.paused, { exact: true })).toBeVisible();
    await expect(dialog.getByText(labels.manual)).toBeVisible();
    await expect(dialog.getByText(labels.avoidResend)).toBeVisible();
    await expect(dialog.getByRole('button', { name: labels.followUp, exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: labels.recheck, exact: true }).click();
    await expect.poll(() => apiRouter.requests({ path: paths.recheck }).length).toBe(1);
    expect(apiRouter.requests({ path: paths.start })).toHaveLength(0);
    expect(apiRouter.requests({ path: paths.followUp })).toHaveLength(0);
  });
}

for (const [locale, labels] of Object.entries(verificationLabels)) {
  test(`distinguishes Gemini startup failures without dispatching (${locale})`, async ({
    page,
    mountBundle,
    apiRouter,
  }) => {
    const reasons = [
      'mode_unknown',
      'task_control_unavailable',
      'input_unavailable',
      'input_control_unavailable',
      'page_busy',
    ];
    const turns: CloudTurn[] = reasons.map((message) => ({
      message,
      turnId: message,
      requestId: message,
      branchName: 'Check',
      status: 'failed',
      turnCount: 1,
    }));
    apiRouter.get('/api/bootstrap', { csrfToken: 'fixture' }).post(paths.status, { turns });
    await mountBundle({
      entryCode: entryCode.replace("changeLanguage('en')", `changeLanguage('${locale}')`),
      bodyHtml,
      serveHttp: true,
      onRequest: apiRouter.handler,
    });
    await page.getByRole('button', { name: labels.trigger.replace('1', '5') }).click();
    const messages =
      locale === 'zh'
        ? [
            '无法确认网页当前的对话模式。',
            '无法切换到任务模式。',
            '网页输入区尚未就绪。',
            '输入区已出现，但暂时无法输入。',
            '网页仍在生成回复。',
          ]
        : [
            'Could not identify the current conversation mode.',
            'Could not switch to task mode.',
            'The composer is not ready.',
            'The composer is visible but not ready for input.',
            'The page is still generating a response.',
          ];
    for (const line of messages)
      await expect(page.getByRole('dialog').getByText(line, { exact: true })).toBeVisible();
    expect(apiRouter.requests({ path: paths.start })).toHaveLength(0);
  });
}
