/**
 * @file 从 Gemini 顶层文档提取会话观测值和可操作控件。
 * @implementation 读取 Quill 纯文本、模式与模型，识别首页提及菜单遮挡。聚焦已核对的提及草稿。
 * @updated 2027-01-02T14:27:08+08:00
 */
import type { GeminiObservation } from '#shared/desktop/gemini-observation.js';

// CDP serializes this function into an isolated world. It must be self-contained.
export function observeGeminiPage(
  origin: string,
  interaction?: {
    readonly point?: { readonly x: number; readonly y: number };
    readonly focused?: boolean;
    readonly selectDraft?: string;
    readonly focusMentionDraft?: string;
  },
) {
  if (window !== window.top || window.origin !== origin || location.origin !== origin) return null;

  const url = location.href;
  const home = /^\/(?:u\/\d+\/)?app\/?$/.test(location.pathname);
  const thread = /^\/(?:u\/\d+\/)?app\/[a-z0-9_-]{4,}\/?$/i.test(location.pathname);
  const sidebar = 'bard-sidenav, nav, aside, [role="navigation"], [role="complementary"]';
  const messages = 'user-query, model-response';
  const excludedControls = `${sidebar}, ${messages}, uploader-file-preview-container`;
  const main = document.querySelector('main, [role="main"]') ?? document;

  const dom = {
    visible(element: Element): boolean {
      if (!element.isConnected || element.closest('[hidden], [inert], [aria-hidden="true"]'))
        return false;
      const box = element.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return false;
      const style = getComputedStyle(element);
      return style.display !== 'none' && style.visibility === 'visible' && style.opacity !== '0';
    },

    visibleMessage(element: Element): boolean {
      return (
        dom.visible(element) &&
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      );
    },

    visibleQueryPart(element: Element, row: Element | undefined): boolean {
      if (element.closest('[hidden], [inert], h5, .cdk-visually-hidden')) return false;
      // A confirmed message can hide its visible echo from AT or render it without its own box.
      for (
        let current: Element | null = element;
        current && current !== row;
        current = current.parentElement
      ) {
        const { display, visibility, opacity } = getComputedStyle(current);
        if (
          display === 'none' ||
          visibility === 'hidden' ||
          visibility === 'collapse' ||
          opacity === '0'
        )
          return false;
      }
      return true;
    },

    find(scope: ParentNode, selector: string, excluded = excludedControls): Element[] {
      return Array.from(scope.querySelectorAll(selector)).filter(
        (element) => !element.closest(excluded) && dom.visible(element),
      );
    },

    text(element: Element | undefined, limit: number): string {
      if (!element) return '';
      return (
        element instanceof HTMLElement ? element.innerText : (element.textContent ?? '')
      ).slice(0, limit);
    },

    usable(element: Element): boolean {
      return !element.closest(
        ':disabled, [disabled], [aria-disabled="true"], [aria-readonly="true"]',
      );
    },

    hit(element: Element): boolean {
      if (!interaction?.point) return true;
      const { x, y } = interaction.point;
      return element.contains(document.elementFromPoint(x, y));
    },

    label(element: Element): string {
      return (element.getAttribute('aria-label') || dom.text(element, 128))
        .trim()
        .normalize('NFKC');
    },

    modeLabel(value: string): 'chat' | 'task' | undefined {
      const label = value.trim().normalize('NFKC');
      if (/^(?:任务(?:模式)?|Tasks?(?: mode)?|Gemini Agent)$/i.test(label)) return 'task';
      if (/^(?:对话(?:模式)?|Chat(?: mode)?)$/i.test(label)) return 'chat';
      if (
        /^(?:任务(?:模式)?[ /（(]+Tasks?(?: mode)?[）)]?|Tasks?(?: mode)?[ /（(]+任务(?:模式)?[）)]?)$/i.test(
          label,
        )
      )
        return 'task';
      if (
        /^(?:对话(?:模式)?[ /（(]+Chat(?: mode)?[）)]?|Chat(?: mode)?[ /（(]+对话(?:模式)?[）)]?)$/i.test(
          label,
        )
      )
        return 'chat';
      return undefined;
    },

    modeLabels(value: string) {
      const direct = dom.modeLabel(value);
      if (direct) return [direct];
      const parts = value
        .normalize('NFKC')
        .split(/[\/()|]/)
        .filter((part) => part.trim());
      const labels = parts.map(dom.modeLabel);
      return labels.every((label) => label !== undefined) ? labels : [];
    },

    modeVisibleText(control: Element): string {
      const walker = document.createTreeWalker(control, window.NodeFilter.SHOW_TEXT);
      const parts: string[] = [];
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        const parent = text.parentElement;
        if (
          !parent ||
          parent.closest(
            'svg, mat-icon, gem-icon, [role="img"], [aria-hidden="true"], .material-icons, .google-symbols',
          )
        )
          continue;
        if (dom.visibleQueryPart(parent, undefined)) parts.push(text.textContent ?? '');
      }
      return parts.join('').replace(/\s+/g, ' ').trim();
    },

    modeControlSignals(control: Element, controls: Element[]) {
      const nodes = [control];
      for (
        let outer = control.parentElement;
        outer && outer.localName !== 'chat-spark-toggle';
        outer = outer.parentElement
      ) {
        if (controls.some((peer) => peer !== control && outer.contains(peer))) break;
        nodes.push(outer);
      }
      const labels = new Set(
        [
          dom.modeVisibleText(control),
          ...nodes.map((node) => node.getAttribute('aria-label') ?? ''),
        ].flatMap(dom.modeLabels),
      );
      const stateNodes = [
        ...nodes,
        ...Array.from(control.querySelectorAll('[aria-pressed]')).filter(dom.visible),
      ];
      const pressed = stateNodes
        .map((node) => node.getAttribute('aria-pressed'))
        .filter((value) => value !== null);
      const other = nodes
        .flatMap((node) => [node.getAttribute('aria-checked'), node.getAttribute('aria-selected')])
        .filter((value) => value !== null);
      const states = pressed.length ? pressed : other;
      const selected = states.length
        ? states.every((value) => value === 'true')
          ? true
          : states.every((value) => value === 'false')
            ? false
            : null
        : nodes.some((node) =>
              node.matches(
                '.mat-button-toggle-checked, .mdc-tab--active, .gem-segmented-button-selected',
              ),
            )
          ? true
          : undefined;
      return { control, label: labels.size === 1 ? [...labels][0] : undefined, selected };
    },
  };

  const editors = dom.find(main, 'rich-textarea .ql-editor[contenteditable="true"]');
  const [editor, duplicateEditor] = editors.length
    ? editors
    : dom.find(main, 'rich-textarea [role="textbox"][contenteditable="true"]');
  const input = editor && !duplicateEditor && dom.usable(editor) ? editor : undefined;
  const inputReady = input !== undefined;
  // Chromium's innerText adds paragraph margins. Quill uses one <p> per line,
  // including a lone <br> for a blank line. Preserve intentional whitespace.
  const lines = Array.from(editor?.childNodes ?? []);
  const plainLines =
    lines.length > 0 &&
    lines.every(
      (line) =>
        line instanceof HTMLElement &&
        line.localName === 'p' &&
        (!line.childElementCount ||
          (line.childNodes.length === 1 && line.firstElementChild?.localName === 'br')),
    );
  const editorText = plainLines
    ? lines
        .map((line) => line.textContent)
        .join('\n')
        .slice(0, 64_000)
    : dom.text(editor, 64_000);
  const inputText = editorText === '\n' && !editor?.textContent && !plainLines ? '' : editorText;

  const controls = 'button, [role="button"], [role="tab"], [role="radio"], mat-button-toggle';
  const controlScope = input?.closest('input-container, .input-area-container') ?? main;
  const modeControls = home
    ? dom
        .find(document, `chat-spark-toggle :is(${controls})`)
        .filter(
          (element) =>
            element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
            !Array.from(element.querySelectorAll(controls)).some(dom.visibleMessage),
        )
    : [];
  const modeSignals = modeControls.map((control) => dom.modeControlSignals(control, modeControls));
  const [task, extraTask] = modeSignals.filter(({ label }) => label === 'task');
  const [chat, extraChat] = modeSignals.filter(({ label }) => label === 'chat');
  const validSwitch =
    modeControls.length === 2 &&
    task &&
    chat &&
    !extraTask &&
    !extraChat &&
    task.control.closest('chat-spark-toggle') === chat.control.closest('chat-spark-toggle') &&
    task.selected !== null &&
    chat.selected !== null;
  const hasPlan =
    thread && dom.find(main, 'remy-plan-pill button, remy-plan-pill [role="button"]').length > 0;
  const mode =
    hasPlan || (validSwitch && task.selected === true && chat.selected !== true)
      ? 'task'
      : validSwitch && chat.selected === true && task.selected !== true
        ? 'chat'
        : 'unknown';

  const [send, duplicateSend] = dom.find(
    controlScope,
    'button.send-button, button[data-test-id="send-button"], button[aria-label="发送"], button[aria-label="发送消息"], button[aria-label="Send"], button[aria-label="Send message"]',
  );
  const stop =
    dom.find(
      controlScope,
      'button[data-test-id="stop-button"], button[aria-label="停止"], button[aria-label="停止生成"], button[aria-label="停止回答"], button[aria-label="Stop"], button[aria-label="Stop response"], button[aria-label="Stop generating"], button[aria-label="Stop responding"]',
    ).length > 0;

  const timeline = Array.from(main.querySelectorAll(messages)).filter(
    (element) =>
      !element.parentElement?.closest(`${sidebar}, ${messages}`) && dom.visibleMessage(element),
  );
  const users = timeline.filter((row) => row.localName === 'user-query');
  const replies = timeline.filter((row) => row.localName === 'model-response');
  const latestUser = users.at(-1);
  const latestReply = replies.at(-1);
  const finalReply =
    latestUser && latestReply && timeline.indexOf(latestReply) > timeline.indexOf(latestUser)
      ? latestReply
      : undefined;
  const userText = Array.from(
    latestUser?.querySelectorAll('.query-text, [data-test-id="user-query-text"]') ?? [],
  ).find((element) => dom.visibleQueryPart(element, latestUser));
  const queryLines = userText?.querySelectorAll('p.query-text-line');
  const lastUserText = queryLines?.length
    ? Array.from(queryLines)
        .filter((element) => dom.visibleQueryPart(element, latestUser))
        .map((line) => line.textContent ?? '')
        .join('\n')
        .slice(0, 64_000)
    : userText?.querySelector('h5, .cdk-visually-hidden')
      ? ''
      : dom.text(userText, 64_000);
  const replyContent = Array.from(finalReply?.querySelectorAll('message-content') ?? []).filter(
    dom.visibleMessage,
  );
  const markdown = replyContent.flatMap((element) =>
    Array.from(element.querySelectorAll('.markdown')),
  );
  const replyText = markdown.length ? markdown.find(dom.visibleMessage) : replyContent[0];
  const thinking = Boolean(
    finalReply &&
    dom.find(
      finalReply,
      '.avatar_spinner_animation, bard-avatar[is-thinking="true"], [aria-busy="true"], mat-progress-bar',
      'message-content',
    ).length,
  );
  const generating = stop || thinking;

  const signInLabel = /^(?:sign in|log in|登录|登入)$/i;
  const loginVisibility = { opacityProperty: true, visibilityProperty: true };
  const auth =
    dom.find(document, 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"]').length > 0 ||
    (home &&
      dom
        .find(document, 'gem-button > button')
        .some(
          (button) =>
            button instanceof HTMLButtonElement &&
            button.checkVisibility(loginVisibility) &&
            signInLabel.test(button.innerText.trim()),
        )) ||
    dom.find(document, 'a[href^="https://accounts.google.com/"]').some((link) => {
      const url = new URL(link.getAttribute('href') ?? '');
      return (
        link.checkVisibility(loginVisibility) &&
        (url.pathname === '/ServiceLogin' || (!editor && signInLabel.test(dom.label(link))))
      );
    });
  const approval = dom
    .find(document, '[role="alertdialog"], dialog[open], remy-approval-dialog')
    .some(
      (element) =>
        element.localName === 'remy-approval-dialog' ||
        /approval|your permission|your confirmation|requires your approval|需要.{0,8}(?:审批|授权|确认)/i.test(
          dom.label(element),
        ),
    );
  const error = dom
    .find(document, '[role="alert"], mat-snack-bar-container, .error-message')
    .some((element) =>
      /something went wrong|couldn.t generate|there was an error|usage limit|rate limit|too many requests|try again later|出(?:了点|现)问题|出错了|无法生成|已达到上限|请求过于频繁/i.test(
        dom.text(element, 256),
      ),
    );
  const blocked = auth ? 'auth' : approval ? 'approval' : error ? 'error' : 'none';
  const composer = input?.closest('input-container');
  // Gemini may render the switcher in the header even on a wide viewport.
  // The data-test-id then belongs to a wrapper, not the clickable button.
  const [trigger, duplicateTrigger] =
    composer && home && mode === 'task' && inputText
      ? [
          ...dom.find(composer, 'button[data-test-id="bard-mode-menu-button"]'),
          ...dom.find(
            main,
            'chat-app-side-nav-menu-button bard-mode-switcher gem-button[data-test-id="bard-mode-menu-button"] > button',
          ),
        ]
      : [];
  const model = trigger && !duplicateTrigger && dom.usable(trigger) ? trigger : undefined;
  const modelScope = model?.closest('bard-mode-switcher') ?? composer;
  const neonSelected = !!model && /^(?:Gemini\s*)?Neon$/.test(dom.text(model, 128).trim());
  const options =
    model && modelScope && !neonSelected
      ? dom.find(
          modelScope,
          'gem-menu gem-menu-item[role="menuitemradio"][data-test-id^="bard-mode-option-"]',
        )
      : [];
  const [neon, duplicateNeon] = options.filter(
    (option) => dom.text(option, 256).trim().split('\n').at(-1)?.trim() === 'Neon',
  );
  const mentionsOpen =
    home &&
    input &&
    inputText &&
    blocked === 'none' &&
    !generating &&
    !users.length &&
    !replies.length &&
    dom.find(
      document,
      '.cdk-overlay-pane.at-mentions-menu-redesign-panel .at-mentions-v2-panel[role="menu"]',
    ).length === 1 &&
    !dom.find(document, '[role="dialog"], [role="alertdialog"], dialog[open]').length;
  const observation = {
    ...(mentionsOpen ? { mentionsOpen: true as const } : {}),
    neonSelected,
    url,
    mode,
    inputReady,
    inputText,
    generating,
    userCount: users.length,
    lastUserText: lastUserText.trim(),
    replyCount: replies.length,
    lastReplyText: dom.text(replyText ?? undefined, 262_144).trim(),
    blocked,
  } satisfies GeminiObservation;
  const canAct = blocked === 'none' && !generating && inputReady;
  const readyTask = mode === 'task' && canAct;
  const plainDraft = plainLines || lines.every((line) => line.nodeType === 3);
  const canReplace =
    plainDraft &&
    home &&
    !users.length &&
    !replies.length &&
    !main.querySelector(
      'uploader-file-preview-container, rich-textarea .ql-editor [contenteditable="false"]',
    );
  const inputRef =
    readyTask &&
    (inputText === '' || canReplace) &&
    (!interaction?.focused || document.activeElement === input)
      ? input
      : undefined;
  if (interaction?.focusMentionDraft !== undefined) {
    if (
      !mentionsOpen ||
      !canReplace ||
      inputText !== interaction.focusMentionDraft ||
      !(input instanceof HTMLElement)
    )
      return null;
    // Restored drafts can show the picker while BODY still owns keyboard events.
    input.focus({ preventScroll: true });
    if (document.activeElement !== input) return null;
  }
  if (interaction?.selectDraft !== undefined) {
    if (!inputRef || !canReplace || inputText !== interaction.selectDraft || !interaction.focused)
      return null;
    const selection = window.getSelection();
    if (!selection) return null;
    selection.selectAllChildren(inputRef);
  }
  return {
    observation: JSON.stringify(observation),
    modelRef:
      readyTask && model && !neonSelected && !options.length && dom.hit(model) ? model : undefined,
    neonRef:
      readyTask &&
      neon &&
      !duplicateNeon &&
      dom.usable(neon) &&
      neon.getAttribute('aria-disabled') === 'false' &&
      !neon.getAttribute('data-test-id')?.includes('upsell') &&
      dom.hit(neon)
        ? neon
        : undefined,
    taskRef:
      canAct &&
      !mentionsOpen &&
      mode === 'chat' &&
      (!inputText || canReplace) &&
      task &&
      dom.usable(task.control) &&
      dom.hit(task.control)
        ? task.control
        : undefined,
    inputRef,
    sendRef:
      readyTask && inputText !== '' && send && !duplicateSend && dom.usable(send) && dom.hit(send)
        ? send
        : undefined,
  };
}
