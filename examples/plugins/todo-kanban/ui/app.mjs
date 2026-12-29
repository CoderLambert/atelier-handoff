const COLUMNS = ['backlog', 'doing', 'done'];
const COLLECTION_PREFIX = 'todos:';

let port = null;
let rpcSeq = 0;
const pending = new Map();
let currentContext = { locale: 'en', projectId: null };
let cards = [];
let searchQuery = '';
let editingCardId = null;
let draggingCardId = null;

function createSvgIcon(paths, size = 13, className = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  for (const d of paths) {
    if (d.startsWith('circle:')) {
      const [cx, cy, r] = d.slice(7).split(',');
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', cx);
      c.setAttribute('cy', cy);
      c.setAttribute('r', r);
      svg.appendChild(c);
    } else {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
  }
  return svg;
}

const ICONS = {
  grip: () =>
    createSvgIcon(
      [
        'circle:9,12,1',
        'circle:9,5,1',
        'circle:9,19,1',
        'circle:15,12,1',
        'circle:15,5,1',
        'circle:15,19,1',
      ],
      13,
      'card-grip',
    ),
  plus: () => createSvgIcon(['M5 12h14', 'M12 5v14'], 12),
  backlog: () =>
    createSvgIcon(
      [
        'M10.1 2.182a10 10 0 0 1 3.8 0',
        'M13.9 21.818a10 10 0 0 1-3.8 0',
        'M17.609 3.721a10 10 0 0 1 2.69 2.7',
        'M2.182 13.9a10 10 0 0 1 0-3.8',
        'M20.279 17.609a10 10 0 0 1-2.7 2.69',
        'M21.818 10.1a10 10 0 0 1 0 3.8',
        'M3.721 6.391a10 10 0 0 1 2.7-2.69',
        'M6.391 20.279a10 10 0 0 1-2.69-2.7',
      ],
      14,
    ),
  doing: () => createSvgIcon(['M21 12a9 9 0 1 1-6.219-8.56'], 14),
  done: () => createSvgIcon(['circle:12,12,10', 'm9 12 2 2 4-4'], 14),
};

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

function getLabels(locale) {
  const zh = locale === 'zh-CN';
  return zh
    ? {
        title: 'Todo 看板',
        subtitle: currentContext.projectId
          ? '当前项目任务与 AI 实时同步'
          : '全局任务与 AI 实时同步',
        placeholder: '输入待办事项…',
        add: '添加',
        searchPlaceholder: '搜索任务或备注…',
        clearSearch: '清除搜索',
        clearFilter: '清除筛选',
        quickAddBacklog: '新建待办任务',
        backlog: '待办',
        doing: '进行中',
        done: '已完成',
        emptyTitle: {
          backlog: '暂无「待办」任务',
          doing: '暂无「进行中」任务',
          done: '暂无「已完成」任务',
        },
        emptyHint: {
          backlog: '快速登记要做的事，支持点击补充备注',
          doing: '拖拽卡片至此处，或点击卡片「开始」',
          done: '完成的任务会归档于此',
        },
        noMatchTitle: '无匹配任务',
        noMatchHint: '当前搜索词未命中该列任务',
        edit: '编辑',
        del: '删除',
        save: '保存',
        cancel: '取消',
        notesPlaceholder: '补充任务备注或验收要点（可选）…',
        start: '开始',
        back: '退回',
        complete: '完成',
        reopen: '重开',
        progress: (d, t) => `已完成 ${d} / ${t}`,
      }
    : {
        title: 'Todo Kanban',
        subtitle: currentContext.projectId
          ? 'Project-scoped tasks synced with AI'
          : 'Global tasks synced with AI',
        placeholder: 'Add a task...',
        add: 'Add',
        searchPlaceholder: 'Search tasks or notes...',
        clearSearch: 'Clear search',
        clearFilter: 'Clear filter',
        quickAddBacklog: 'Add task to Backlog',
        backlog: 'Backlog',
        doing: 'Doing',
        done: 'Done',
        emptyTitle: {
          backlog: 'No Backlog tasks',
          doing: 'No active tasks',
          done: 'No completed tasks',
        },
        emptyHint: {
          backlog: 'Add quick tasks here and click to add notes',
          doing: 'Drop a card here or click Start',
          done: 'Finished tasks are archived here',
        },
        noMatchTitle: 'No matching tasks',
        noMatchHint: 'Try clearing or adjusting your search',
        edit: 'Edit',
        del: 'Delete',
        save: 'Save',
        cancel: 'Cancel',
        notesPlaceholder: 'Optional notes or checklist...',
        start: 'Start',
        back: 'Back',
        complete: 'Done',
        reopen: 'Reopen',
        progress: (d, t) => `${d} / ${t} done`,
      };
}

function applyLocale(locale) {
  const labels = getLabels(locale);
  document.getElementById('board-title').textContent = labels.title;
  document.getElementById('board-subtitle').textContent = labels.subtitle;
  document.getElementById('new-card-title').placeholder = labels.placeholder;
  document.getElementById('add-btn-label').textContent = labels.add;
  const searchInput = document.getElementById('search-input');
  searchInput.placeholder = labels.searchPlaceholder;
  searchInput.setAttribute('aria-label', labels.searchPlaceholder);
  document.getElementById('search-clear-btn').setAttribute('aria-label', labels.clearSearch);
  document.getElementById('quick-add-backlog').setAttribute('aria-label', labels.quickAddBacklog);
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

function renderEmptyCard(col, labels, hasFilter) {
  const box = document.createElement('div');
  box.className = 'empty-card';

  const iconWrap = document.createElement('span');
  iconWrap.className = 'empty-icon';
  iconWrap.appendChild(ICONS[col]());
  box.appendChild(iconWrap);

  const title = document.createElement('span');
  title.className = 'empty-title';
  title.textContent = hasFilter ? labels.noMatchTitle : labels.emptyTitle[col];
  box.appendChild(title);

  const hint = document.createElement('span');
  hint.className = 'empty-hint';
  hint.textContent = hasFilter ? labels.noMatchHint : labels.emptyHint[col];
  box.appendChild(hint);

  if (hasFilter) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'empty-action-btn';
    clearBtn.textContent = labels.clearFilter;
    clearBtn.addEventListener('click', () => {
      searchQuery = '';
      const input = document.getElementById('search-input');
      input.value = '';
      renderBoard();
    });
    box.appendChild(clearBtn);
  } else if (col === 'backlog') {
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'empty-action-btn';
    addBtn.appendChild(ICONS.plus());
    const text = document.createElement('span');
    text.textContent = labels.quickAddBacklog;
    addBtn.appendChild(text);
    addBtn.addEventListener('click', () => document.getElementById('new-card-title').focus());
    box.appendChild(addBtn);
  }

  return box;
}

function renderCardEditForm(card, labels) {
  const form = document.createElement('form');
  form.className = 'card-edit-form';

  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.className = 'card-edit-title';
  titleInput.maxLength = 140;
  titleInput.value = card.title;
  titleInput.required = true;

  const notesInput = document.createElement('textarea');
  notesInput.className = 'card-edit-notes';
  notesInput.placeholder = labels.notesPlaceholder;
  notesInput.value = card.notes;

  const actions = document.createElement('div');
  actions.className = 'card-edit-actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'card-btn is-ghost';
  cancelBtn.textContent = labels.cancel;
  cancelBtn.addEventListener('click', () => {
    editingCardId = null;
    renderBoard();
  });

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'card-btn is-primary';
  saveBtn.textContent = labels.save;

  const handleKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      editingCardId = null;
      renderBoard();
    } else if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
      ev.preventDefault();
      form.requestSubmit();
    }
  };
  titleInput.addEventListener('keydown', handleKeyDown);
  notesInput.addEventListener('keydown', handleKeyDown);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nextTitle = titleInput.value.trim();
    if (!nextTitle) return;
    const ok = await saveCard({
      ...card,
      title: nextTitle,
      notes: notesInput.value.trim(),
    });
    if (ok) {
      editingCardId = null;
      renderBoard();
    }
  });

  actions.appendChild(cancelBtn);
  actions.appendChild(saveBtn);
  form.appendChild(titleInput);
  form.appendChild(notesInput);
  form.appendChild(actions);

  queueMicrotask(() => titleInput.focus());
  return form;
}

function renderCard(card, labels) {
  const el = document.createElement('article');
  const isEditing = editingCardId === card.id;
  el.className = `card${card.column === 'done' ? ' is-done' : ''}${draggingCardId === card.id ? ' is-dragging' : ''}`;
  el.draggable = !isEditing;
  el.dataset.cardId = card.id;

  if (isEditing) {
    el.appendChild(renderCardEditForm(card, labels));
    return el;
  }

  el.addEventListener('dragstart', (ev) => {
    draggingCardId = card.id;
    ev.dataTransfer?.setData('text/plain', card.id);
    if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
    requestAnimationFrame(() => el.classList.add('is-dragging'));
  });
  el.addEventListener('dragend', () => {
    draggingCardId = null;
    el.classList.remove('is-dragging');
    for (const colEl of document.querySelectorAll('.column')) {
      colEl.classList.remove('drag-over');
    }
  });

  const top = document.createElement('div');
  top.className = 'card-top';
  top.appendChild(ICONS.grip());

  const title = document.createElement('div');
  title.className = 'card-title';
  title.textContent = card.title;
  top.appendChild(title);
  el.appendChild(top);

  if (card.notes) {
    const notes = document.createElement('div');
    notes.className = 'card-notes';
    notes.textContent = card.notes;
    el.appendChild(notes);
  }

  const footer = document.createElement('div');
  footer.className = 'card-footer';

  const moveGroup = document.createElement('div');
  moveGroup.className = 'card-move-group';

  const addMoveBtn = (text, targetCol) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card-btn';
    btn.textContent = text;
    btn.addEventListener('click', () => void saveCard({ ...card, column: targetCol }));
    moveGroup.appendChild(btn);
  };

  if (card.column === 'backlog') {
    addMoveBtn(labels.start, 'doing');
  } else if (card.column === 'doing') {
    addMoveBtn(labels.back, 'backlog');
    addMoveBtn(labels.complete, 'done');
  } else {
    addMoveBtn(labels.reopen, 'doing');
  }

  const utilGroup = document.createElement('div');
  utilGroup.className = 'card-util-group';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'card-btn is-ghost';
  editBtn.textContent = labels.edit;
  editBtn.addEventListener('click', () => {
    editingCardId = card.id;
    renderBoard();
  });

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'card-btn is-ghost is-danger';
  delBtn.textContent = labels.del;
  delBtn.addEventListener('click', () => void deleteCard(card.id));

  utilGroup.appendChild(editBtn);
  utilGroup.appendChild(delBtn);

  footer.appendChild(moveGroup);
  footer.appendChild(utilGroup);
  el.appendChild(footer);

  return el;
}

function renderBoard() {
  const labels = applyLocale(currentContext.locale);
  const keyword = searchQuery.trim().toLowerCase();
  const hasFilter = keyword.length > 0;
  document.getElementById('search-clear-btn').hidden = !hasFilter;

  if (editingCardId && !cards.some((c) => c.id === editingCardId)) {
    editingCardId = null;
  }
  if (draggingCardId && !cards.some((c) => c.id === draggingCardId)) {
    draggingCardId = null;
  }

  const totalCount = cards.length;
  const doneCount = cards.filter((c) => c.column === 'done').length;
  const progressPill = document.getElementById('progress-pill');
  progressPill.textContent = labels.progress(doneCount, totalCount);
  progressPill.classList.toggle('is-complete', totalCount > 0 && doneCount === totalCount);

  for (const col of COLUMNS) {
    const listEl = document.querySelector(`[data-list="${col}"]`);
    const countEl = document.querySelector(`[data-count="${col}"]`);
    const colCards = cards.filter((c) => {
      if (c.column !== col) return false;
      if (!hasFilter) return true;
      return `${c.title} ${c.notes}`.toLowerCase().includes(keyword);
    });

    countEl.textContent = String(colCards.length);
    countEl.className = `column-count tabular-nums${colCards.length > 0 && col !== 'backlog' ? ` is-${col}` : ''}`;
    listEl.replaceChildren();

    if (colCards.length === 0) {
      listEl.appendChild(renderEmptyCard(col, labels, hasFilter));
      continue;
    }

    for (const card of colCards) {
      listEl.appendChild(renderCard(card, labels));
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
    if (editingCardId === id) editingCardId = null;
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

document.getElementById('quick-add-backlog').addEventListener('click', () => {
  document.getElementById('new-card-title').focus();
});

const searchInputEl = document.getElementById('search-input');
searchInputEl.addEventListener('input', () => {
  searchQuery = searchInputEl.value;
  renderBoard();
});
searchInputEl.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && searchQuery) {
    searchQuery = '';
    searchInputEl.value = '';
    renderBoard();
  }
});

document.getElementById('search-clear-btn').addEventListener('click', () => {
  searchQuery = '';
  searchInputEl.value = '';
  searchInputEl.focus();
  renderBoard();
});

for (const colEl of document.querySelectorAll('.column')) {
  colEl.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    colEl.classList.add('drag-over');
  });
  colEl.addEventListener('dragleave', (ev) => {
    if (!colEl.contains(ev.relatedTarget)) {
      colEl.classList.remove('drag-over');
    }
  });
  colEl.addEventListener('drop', (ev) => {
    ev.preventDefault();
    colEl.classList.remove('drag-over');
    const cardId = draggingCardId || ev.dataTransfer?.getData('text/plain');
    draggingCardId = null;
    const targetCol = colEl.dataset.column;
    const card = cards.find((c) => c.id === cardId);
    if (card && targetCol && card.column !== targetCol) {
      void saveCard({ ...card, column: targetCol });
    }
  });
}

renderBoard();

window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'atelier:plugin-init' || !event.ports || !event.ports[0]) return;
  port = event.ports[0];
  currentContext = data.context || currentContext;
  applyTheme(currentContext.theme, currentContext.cssVars);
  renderBoard();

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
