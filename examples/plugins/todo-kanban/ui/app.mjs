const COLUMNS = ['backlog', 'doing', 'done'];
const COLLECTION_PREFIX = 'todos:';

let port = null;
let rpcSeq = 0;
const pending = new Map();
let currentContext = { locale: 'en', projectId: null };
let cards = [];

function applyTheme(theme, cssVars) {
  document.documentElement.dataset.theme = theme || 'light';
  if (cssVars && typeof cssVars === 'object') {
    for (const [key, value] of Object.entries(cssVars)) {
      if (key.startsWith('--') && typeof value === 'string') {
        document.documentElement.style.setProperty(key, value);
      }
    }
  }
}

function applyLocale(locale) {
  const zh = locale === 'zh-CN';
  const labels = zh
    ? {
        title: 'Todo 看板',
        subtitle: currentContext.projectId
          ? '当前项目任务与 AI 实时同步'
          : '全局任务与 AI 实时同步',
        placeholder: '输入待办事项…',
        add: '添加',
        backlog: '待办 (Backlog)',
        doing: '进行中 (Doing)',
        done: '已完成 (Done)',
        del: '删除',
      }
    : {
        title: 'Todo Kanban',
        subtitle: currentContext.projectId
          ? 'Project-scoped tasks synced live with AI tools'
          : 'Global tasks synced live with AI tools',
        placeholder: 'Add a task...',
        add: 'Add',
        backlog: 'Backlog',
        doing: 'Doing',
        done: 'Done',
        del: 'Delete',
      };
  document.getElementById('board-title').textContent = labels.title;
  document.getElementById('board-subtitle').textContent = labels.subtitle;
  document.getElementById('new-card-title').placeholder = labels.placeholder;
  document.getElementById('add-btn').textContent = labels.add;
  for (const col of COLUMNS) {
    const el = document.querySelector(`[data-i18n="${col}"]`);
    if (el) el.textContent = labels[col];
  }
  return labels;
}

function rpc(method, params) {
  if (!port) return Promise.reject(new Error('Bridge not ready'));
  const id = `rpc-${++rpcSeq}`;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    port.postMessage({ kind: 'rpc-request', id, method, params });
  });
}

function normalizeCard(item) {
  const id = item.key.startsWith(COLLECTION_PREFIX)
    ? item.key.slice(COLLECTION_PREFIX.length)
    : item.key;
  const val = item.value && typeof item.value === 'object' ? item.value : {};
  const col = COLUMNS.includes(val.column) ? val.column : 'backlog';
  return {
    id,
    title: typeof val.title === 'string' && val.title.trim() ? val.title.trim() : id,
    notes: typeof val.notes === 'string' ? val.notes : '',
    column: col,
  };
}

function renderBoard() {
  const labels = applyLocale(currentContext.locale);
  for (const col of COLUMNS) {
    const listEl = document.querySelector(`[data-list="${col}"]`);
    const countEl = document.querySelector(`[data-count="${col}"]`);
    const colCards = cards.filter((c) => c.column === col);
    countEl.textContent = String(colCards.length);
    listEl.innerHTML = '';

    for (const card of colCards) {
      const el = document.createElement('article');
      el.className = 'card';
      el.draggable = true;
      el.dataset.cardId = card.id;
      el.addEventListener('dragstart', (ev) => {
        ev.dataTransfer?.setData('text/plain', card.id);
      });

      const title = document.createElement('div');
      title.className = 'card-title';
      title.textContent = card.title;
      el.appendChild(title);

      if (card.notes) {
        const notes = document.createElement('div');
        notes.className = 'card-notes';
        notes.textContent = card.notes;
        el.appendChild(notes);
      }

      const actions = document.createElement('div');
      actions.className = 'card-actions';
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-btn';
      delBtn.textContent = labels.del;
      delBtn.addEventListener('click', () => void deleteCard(card.id));
      actions.appendChild(delBtn);
      el.appendChild(actions);

      listEl.appendChild(el);
    }
  }
}

function notifyError(error) {
  const message = error instanceof Error ? error.message : String(error);
  void rpc('toast.show', { message, variant: 'error' }).catch(() => {});
}

async function loadCards() {
  try {
    const items = await rpc('storage.list', { scope: 'project', prefix: COLLECTION_PREFIX });
    cards = Array.isArray(items) ? items.map(normalizeCard) : [];
    renderBoard();
  } catch (error) {
    notifyError(error);
  }
}

async function saveCard(card) {
  try {
    await rpc('storage.put', {
      scope: 'project',
      key: `${COLLECTION_PREFIX}${card.id}`,
      value: { title: card.title, notes: card.notes, column: card.column },
    });
    await loadCards();
    return true;
  } catch (error) {
    notifyError(error);
    return false;
  }
}

async function deleteCard(id) {
  try {
    await rpc('storage.delete', {
      scope: 'project',
      key: `${COLLECTION_PREFIX}${id}`,
    });
    await loadCards();
  } catch (error) {
    notifyError(error);
  }
}

async function submitNewCard() {
  const input = document.getElementById('new-card-title');
  const title = input.value.trim();
  if (!title) return;
  const id = `todo-${Date.now().toString(36)}`;
  const ok = await saveCard({ id, title, notes: '', column: 'backlog' });
  if (ok) {
    input.value = '';
    input.focus();
  }
}

document.getElementById('new-card-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  void submitNewCard();
});

for (const colEl of document.querySelectorAll('.column')) {
  colEl.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    colEl.classList.add('drag-over');
  });
  colEl.addEventListener('dragleave', () => {
    colEl.classList.remove('drag-over');
  });
  colEl.addEventListener('drop', (ev) => {
    ev.preventDefault();
    colEl.classList.remove('drag-over');
    const cardId = ev.dataTransfer?.getData('text/plain');
    const targetCol = colEl.dataset.column;
    const card = cards.find((c) => c.id === cardId);
    if (card && targetCol && card.column !== targetCol) {
      void saveCard({ ...card, column: targetCol });
    }
  });
}

window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'atelier:plugin-init' || !event.ports || !event.ports[0]) return;
  port = event.ports[0];
  currentContext = data.context || currentContext;
  applyTheme(currentContext.theme, currentContext.cssVars);
  applyLocale(currentContext.locale);

  port.onmessage = (msgEvent) => {
    const msg = msgEvent.data;
    if (!msg) return;
    if (msg.kind === 'rpc-response') {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error?.message || 'RPC error'));
      return;
    }
    if (msg.kind === 'host-event') {
      if (msg.event === 'theme.changed') {
        applyTheme(msg.payload.theme, msg.payload.cssVars);
      } else if (msg.event === 'context.changed') {
        currentContext = msg.payload;
        applyTheme(currentContext.theme, currentContext.cssVars);
        void loadCards();
      } else if (msg.event === 'storage.updated') {
        void loadCards();
      }
    }
  };
  port.start();
  void loadCards();
});
