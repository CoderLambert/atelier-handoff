/**
 * @file Todo Kanban 插件前端交互入口：Operate 模式双视图看板、即时自动保存抽屉与宿主 MessagePort 实时同步。
 * @implementation 复用 todo-model.mjs、todo-i18n.mjs 与 todo-render.mjs，隔离跨项目写竞态并处理 RPC 失败回滚。
 * @updated 2026-12-29T09:26:00-08:00
 */
import {
  COLLECTION_PREFIX,
  COLUMNS,
  collectPopularTags,
  cyclePriority,
  filterCards,
  normalizeCard,
  normalizeTags,
  parseQuickInput,
} from './todo-model.mjs';
import { getStrings } from './todo-i18n.mjs';
import { createCardElement, createListRowElement } from './todo-render.mjs';

let port = null;
let rpcSeq = 0;
let refreshSeq = 0;
const pending = new Map();
let currentContext = { locale: 'en', projectId: null };
let cards = [];
let viewMode = 'board';
let doneCollapsed = false;
let searchQuery = '';
let priorityFilter = 'all';
let tagFilter = '';
let editingCardId = null;
let draggingCardId = null;
let autoSaveTimer = null;
let pendingAutoSaveCard = null;
let pendingAutoSaveProjectId = null;
let localWriteEchoes = 0;
let undoTimer = null;
let undoPayload = null;
let undoProjectId = null;
let aiBadgeTimer = null;

const $ = (id) => document.getElementById(id);

function dict() {
  return getStrings(currentContext.locale);
}

function rpc(method, params = {}) {
  if (!port) return Promise.reject(new Error('Bridge not ready'));
  const id = `rpc-${++rpcSeq}`;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    port.postMessage({ kind: 'rpc-request', id, method, params });
  });
}

function applyTheme(theme, cssVars) {
  const root = document.documentElement;
  if (theme === 'dark' || theme === 'light') {
    root.dataset.theme = theme;
  }
  if (cssVars && typeof cssVars === 'object') {
    for (const [k, v] of Object.entries(cssVars)) {
      if (k.startsWith('--') && typeof v === 'string') {
        root.style.setProperty(k, v);
      }
    }
  }
}

function notifyError(error) {
  const message = error instanceof Error ? error.message : String(error);
  void rpc('toast.show', { message, variant: 'error' }).catch(() => {});
}

function setShortcutsOpen(open) {
  $('shortcuts-popover').hidden = !open;
  $('shortcuts-btn').setAttribute('aria-expanded', String(open));
}

function clearPendingTimersForProjectSwitch() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  pendingAutoSaveCard = null;
  pendingAutoSaveProjectId = null;
  clearTimeout(undoTimer);
  undoTimer = null;
  undoPayload = null;
  undoProjectId = null;
  $('undo-toast').hidden = true;
}

function applyLocale() {
  const t = dict();
  $('view-board-btn').textContent = t.board;
  $('view-list-btn').textContent = t.list;
  $('search-input').placeholder = t.searchPlaceholder;
  $('new-card-title').placeholder = t.capturePlaceholder;
  $('add-btn').textContent = t.add;
  $('clear-done-btn').textContent = t.clearDone;
  $('ai-sync-label').textContent = t.aiSynced;
  $('drawer-heading').textContent = t.details;
  $('prop-status-label').textContent = t.status;
  $('prop-priority-label').textContent = t.priority;
  $('prop-tags-label').textContent = t.tags;
  $('drawer-tags-input').placeholder = t.tagsPlaceholder;
  $('drawer-notes-label').textContent = t.notes;
  $('drawer-notes-input').placeholder = t.notesPlaceholder;
  $('drawer-checklist-label').textContent = t.checklist;
  $('checklist-new-input').placeholder = t.checklistPlaceholder;
  $('checklist-add-btn').textContent = t.add;
  $('drawer-delete-btn').textContent = t.del;
  $('undo-toast-btn').textContent = t.undo;
  $('shortcuts-title').textContent = t.shortcuts;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key && typeof t[key] === 'string') el.textContent = t[key];
  });
}

function showAiSyncPulse() {
  const badge = $('ai-sync-badge');
  badge.hidden = false;
  clearTimeout(aiBadgeTimer);
  aiBadgeTimer = setTimeout(() => {
    badge.hidden = true;
  }, 3200);
}

function showUndoToast(message, restoreCards, projectId) {
  undoPayload = restoreCards;
  undoProjectId = projectId;
  $('undo-toast-text').textContent = message;
  $('undo-toast').hidden = false;
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => {
    $('undo-toast').hidden = true;
    undoPayload = null;
    undoProjectId = null;
  }, 5000);
}

async function persistCard(card, expectedProjectId = currentContext.projectId) {
  if (expectedProjectId !== currentContext.projectId) return false;
  localWriteEchoes += 1;
  try {
    await rpc('storage.put', {
      scope: 'project',
      key: `${COLLECTION_PREFIX}${card.id}`,
      value: {
        title: card.title,
        notes: card.notes,
        column: card.column,
        priority: card.priority,
        tags: card.tags,
        checklist: card.checklist,
        source: card.source,
        ...(card.linkedTicketId ? { linkedTicketId: card.linkedTicketId } : {}),
      },
    });
    return true;
  } catch (error) {
    localWriteEchoes = Math.max(0, localWriteEchoes - 1);
    notifyError(error);
    return false;
  }
}

async function deleteCardById(cardId, expectedProjectId = currentContext.projectId) {
  if (expectedProjectId !== currentContext.projectId) return false;
  localWriteEchoes += 1;
  try {
    await rpc('storage.delete', {
      scope: 'project',
      key: `${COLLECTION_PREFIX}${cardId}`,
    });
    return true;
  } catch (error) {
    localWriteEchoes = Math.max(0, localWriteEchoes - 1);
    notifyError(error);
    return false;
  }
}

async function refreshCards() {
  const seq = ++refreshSeq;
  const targetProjectId = currentContext.projectId;
  try {
    const rows = await rpc('storage.list', { scope: 'project', prefix: COLLECTION_PREFIX });
    if (seq !== refreshSeq || targetProjectId !== currentContext.projectId) return;
    cards = Array.isArray(rows) ? rows.map(normalizeCard) : [];
    render();
    if (editingCardId && !cards.some((c) => c.id === editingCardId)) {
      closeDrawer();
    }
  } catch (error) {
    if (seq !== refreshSeq || targetProjectId !== currentContext.projectId) return;
    notifyError(error);
  }
}

function renderFilters() {
  const t = dict();
  const strip = $('filter-strip');
  strip.innerHTML = '';

  const highBtn = document.createElement('button');
  highBtn.type = 'button';
  highBtn.className = `filter-chip${priorityFilter === 'high' ? ' is-active' : ''}`;
  highBtn.textContent = t.highPriority;
  highBtn.addEventListener('click', () => {
    priorityFilter = priorityFilter === 'high' ? 'all' : 'high';
    render();
  });
  strip.appendChild(highBtn);

  for (const tag of collectPopularTags(cards, 5)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `filter-chip${tagFilter === tag ? ' is-active' : ''}`;
    btn.textContent = `#${tag}`;
    btn.addEventListener('click', () => {
      tagFilter = tagFilter === tag ? '' : tag;
      render();
    });
    strip.appendChild(btn);
  }
}

const cardHandlers = {
  onDragStart: (cardId, el, ev) => {
    draggingCardId = cardId;
    el.classList.add('is-dragging');
    ev.dataTransfer?.setData('text/plain', cardId);
  },
  onDragEnd: (el) => {
    draggingCardId = null;
    el.classList.remove('is-dragging');
  },
  onOpen: (cardId) => openDrawer(cardId),
  onMove: (cardId, col) => void moveCard(cardId, col),
  onCyclePriority: async (card) => {
    const prev = card.priority;
    card.priority = cyclePriority(prev);
    render();
    const ok = await persistCard(card);
    if (!ok) {
      card.priority = prev;
      render();
    }
  },
  onDelete: (card) => void removeCardWithUndo(card),
};

function renderBoard(visibleCards) {
  const t = dict();
  const hasFilter = Boolean(searchQuery.trim() || priorityFilter !== 'all' || tagFilter);
  $('clear-done-btn').hidden = !cards.some((c) => c.column === 'done');

  for (const col of COLUMNS) {
    const listEl = document.querySelector(`[data-list="${col}"]`);
    const countEl = document.querySelector(`[data-count="${col}"]`);
    const colCards = visibleCards.filter((c) => c.column === col);
    countEl.textContent = String(colCards.length);
    listEl.innerHTML = '';

    if (colCards.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-lane';
      empty.textContent = hasFilter ? t.emptyFiltered : t.emptyLane;
      listEl.appendChild(empty);
      continue;
    }

    for (const card of colCards) {
      listEl.appendChild(createCardElement(card, t, cardHandlers));
    }
  }
}

function renderList(visibleCards) {
  const t = dict();
  const container = $('list-view');
  container.innerHTML = '';

  for (const col of COLUMNS) {
    const colCards = visibleCards.filter((c) => c.column === col);
    const group = document.createElement('div');
    group.className = 'list-group';

    const head = document.createElement('div');
    head.className = 'list-group-head';
    head.textContent = `${t[col]} · ${colCards.length}`;
    group.appendChild(head);

    if (colCards.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-lane';
      empty.textContent = t.emptyLane;
      group.appendChild(empty);
    } else {
      for (const card of colCards) {
        group.appendChild(createListRowElement(card, t, cardHandlers));
      }
    }
    container.appendChild(group);
  }
}

function render() {
  const t = dict();
  const doneCount = cards.filter((c) => c.column === 'done').length;
  $('progress-text').textContent = t.progress(doneCount, cards.length);
  $('search-clear-btn').hidden = !searchQuery;
  $('search-kbd').hidden = Boolean(searchQuery);

  $('board-view').hidden = viewMode !== 'board';
  $('list-view').hidden = viewMode !== 'list';
  $('view-board-btn').classList.toggle('is-active', viewMode === 'board');
  $('view-list-btn').classList.toggle('is-active', viewMode === 'list');
  $('view-board-btn').setAttribute('aria-selected', String(viewMode === 'board'));
  $('view-list-btn').setAttribute('aria-selected', String(viewMode === 'list'));

  $('board-view').classList.toggle('is-done-collapsed', doneCollapsed);
  $('done-column').classList.toggle('is-collapsed', doneCollapsed);
  $('collapse-done-btn').textContent = doneCollapsed ? '«' : '»';

  renderFilters();
  const visible = filterCards(cards, {
    query: searchQuery,
    priority: priorityFilter,
    tag: tagFilter,
  });

  if (viewMode === 'board') renderBoard(visible);
  else renderList(visible);
}

async function moveCard(cardId, targetColumn) {
  const card = cards.find((c) => c.id === cardId);
  if (!card || card.column === targetColumn) return;
  const prevColumn = card.column;
  const prevUpdatedAt = card.updatedAt;
  card.column = targetColumn;
  card.updatedAt = new Date().toISOString();
  render();
  if (editingCardId === card.id) renderDrawer(card);
  const ok = await persistCard(card);
  if (!ok) {
    card.column = prevColumn;
    card.updatedAt = prevUpdatedAt;
    render();
    if (editingCardId === card.id) renderDrawer(card);
  }
}

async function removeCardWithUndo(card) {
  const t = dict();
  const snapshot = structuredClone(card);
  const projectId = currentContext.projectId;
  cards = cards.filter((c) => c.id !== card.id);
  if (editingCardId === card.id) closeDrawer();
  render();
  const ok = await deleteCardById(card.id, projectId);
  if (ok) {
    showUndoToast(t.deletedToast(card.title), [snapshot], projectId);
  } else if (projectId === currentContext.projectId) {
    cards = [snapshot, ...cards];
    render();
  }
}

function flushPendingAutoSave() {
  if (!autoSaveTimer || !pendingAutoSaveCard) return;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  const card = pendingAutoSaveCard;
  const projectId = pendingAutoSaveProjectId;
  pendingAutoSaveCard = null;
  pendingAutoSaveProjectId = null;
  if (projectId !== currentContext.projectId) return;
  card.updatedAt = new Date().toISOString();
  void persistCard(card, projectId);
}

function scheduleAutoSave(card) {
  const t = dict();
  const projectId = currentContext.projectId;
  pendingAutoSaveCard = card;
  pendingAutoSaveProjectId = projectId;
  $('drawer-save-status').textContent = t.saving;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    void (async () => {
      autoSaveTimer = null;
      pendingAutoSaveCard = null;
      pendingAutoSaveProjectId = null;
      if (projectId !== currentContext.projectId) return;
      card.updatedAt = new Date().toISOString();
      const ok = await persistCard(card, projectId);
      if (projectId !== currentContext.projectId) return;
      $('drawer-save-status').textContent = ok ? dict().autoSaved : dict().saveFailed;
    })();
  }, 240);
}

function renderDrawer(card) {
  const t = dict();
  $('drawer-title-input').value = card.title;
  $('drawer-tags-input').value = card.tags.join(', ');
  $('drawer-notes-input').value = card.notes;
  $('drawer-save-status').textContent = t.autoSaved;
  $('drawer-updated-at').textContent = card.updatedAt
    ? new Date(card.updatedAt).toLocaleString()
    : '';

  const statusGroup = $('drawer-status-group');
  statusGroup.innerHTML = '';
  for (const col of COLUMNS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(card.column === col));
    btn.className = `prop-seg-btn${card.column === col ? ' is-active' : ''}`;
    btn.textContent = t[col];
    btn.addEventListener('click', () => {
      card.column = col;
      renderDrawer(card);
      render();
      scheduleAutoSave(card);
    });
    statusGroup.appendChild(btn);
  }

  const prioGroup = $('drawer-priority-group');
  prioGroup.innerHTML = '';
  for (const [val, label] of [
    ['normal', t.pNormal],
    ['p2', t.p2],
    ['p1', t.p1],
  ]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(card.priority === val));
    btn.className = `prop-seg-btn${card.priority === val ? ' is-active' : ''}`;
    btn.textContent = label;
    btn.addEventListener('click', () => {
      card.priority = val;
      renderDrawer(card);
      render();
      scheduleAutoSave(card);
    });
    prioGroup.appendChild(btn);
  }

  const list = $('drawer-checklist');
  list.innerHTML = '';
  const doneCount = card.checklist.filter((i) => i.done).length;
  $('drawer-checklist-count').textContent = `${doneCount}/${card.checklist.length}`;

  for (const item of card.checklist) {
    const row = document.createElement('div');
    row.className = `checklist-row${item.done ? ' is-done' : ''}`;

    const check = document.createElement('button');
    check.type = 'button';
    check.className = `list-check${item.done ? ' is-done' : ''}`;
    check.textContent = item.done ? '✓' : '';
    check.addEventListener('click', () => {
      item.done = !item.done;
      renderDrawer(card);
      render();
      scheduleAutoSave(card);
    });

    const text = document.createElement('span');
    text.className = 'checklist-text';
    text.textContent = item.text;

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'card-act-btn';
    rm.textContent = '×';
    rm.addEventListener('click', () => {
      card.checklist = card.checklist.filter((x) => x.id !== item.id);
      renderDrawer(card);
      render();
      scheduleAutoSave(card);
    });

    row.append(check, text, rm);
    list.appendChild(row);
  }
}

function openDrawer(cardId) {
  const card = cards.find((c) => c.id === cardId);
  if (!card) return;
  editingCardId = cardId;
  renderDrawer(card);
  $('drawer-backdrop').hidden = false;
  $('detail-drawer').hidden = false;
}

function closeDrawer(options = { flush: true }) {
  if (options.flush) {
    flushPendingAutoSave();
  } else {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
    pendingAutoSaveCard = null;
    pendingAutoSaveProjectId = null;
  }
  editingCardId = null;
  $('drawer-backdrop').hidden = true;
  $('detail-drawer').hidden = true;
}

function wireEvents() {
  $('view-board-btn').addEventListener('click', () => {
    viewMode = 'board';
    render();
  });
  $('view-list-btn').addEventListener('click', () => {
    viewMode = 'list';
    render();
  });

  $('search-input').addEventListener('input', (ev) => {
    searchQuery = ev.target.value;
    render();
  });
  $('search-clear-btn').addEventListener('click', () => {
    searchQuery = '';
    $('search-input').value = '';
    render();
    $('search-input').focus();
  });

  $('new-card-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    void (async () => {
    const parsed = parseQuickInput($('new-card-title').value);
    if (!parsed.title) return;
    const projectId = currentContext.projectId;
    const card = {
      id: `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: parsed.title,
      notes: '',
      column: 'backlog',
      priority: parsed.priority,
      tags: parsed.tags,
      checklist: [],
      source: 'user',
      linkedTicketId: '',
      updatedAt: new Date().toISOString(),
    };
    $('new-card-title').value = '';
    cards = [card, ...cards];
    render();
    const ok = await persistCard(card, projectId);
    if (!ok && projectId === currentContext.projectId) {
      cards = cards.filter((c) => c.id !== card.id);
      render();
    }
    })();
  });

  $('quick-add-backlog').addEventListener('click', () => $('new-card-title').focus());

  $('collapse-done-btn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    doneCollapsed = !doneCollapsed;
    render();
  });
  $('done-column').addEventListener('click', () => {
    if (doneCollapsed) {
      doneCollapsed = false;
      render();
    }
  });

  $('clear-done-btn').addEventListener('click', () => {
    void (async () => {
    const t = dict();
    const projectId = currentContext.projectId;
    const completed = cards.filter((c) => c.column === 'done');
    if (completed.length === 0) return;
    if (editingCardId && completed.some((c) => c.id === editingCardId)) {
      closeDrawer({ flush: false });
    }
    cards = cards.filter((c) => c.column !== 'done');
    render();
    const results = await Promise.all(completed.map((c) => deleteCardById(c.id, projectId)));
    const deleted = completed.filter((_, idx) => results[idx]);
    const failed = completed.filter((_, idx) => !results[idx]);
    if (deleted.length > 0 && projectId === currentContext.projectId) {
      showUndoToast(t.clearedToast(deleted.length), deleted, projectId);
    }
    if (failed.length > 0 && projectId === currentContext.projectId) {
      cards = [...failed, ...cards];
      render();
    }
    })();
  });

  document.querySelectorAll('.column').forEach((colEl) => {
    const col = colEl.dataset.column;
    colEl.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      colEl.classList.add('is-drag-over');
    });
    colEl.addEventListener('dragleave', () => colEl.classList.remove('is-drag-over'));
    colEl.addEventListener('drop', (ev) => {
      ev.preventDefault();
      colEl.classList.remove('is-drag-over');
      const cardId = draggingCardId || ev.dataTransfer?.getData('text/plain');
      if (cardId && col) void moveCard(cardId, col);
    });
  });

  $('drawer-backdrop').addEventListener('click', closeDrawer);
  $('drawer-close-btn').addEventListener('click', closeDrawer);

  $('drawer-title-input').addEventListener('input', (ev) => {
    const card = cards.find((c) => c.id === editingCardId);
    const nextTitle = ev.target.value.trim();
    if (!card || !nextTitle) return;
    card.title = nextTitle;
    render();
    scheduleAutoSave(card);
  });
  $('drawer-tags-input').addEventListener('input', (ev) => {
    const card = cards.find((c) => c.id === editingCardId);
    if (!card) return;
    card.tags = normalizeTags(ev.target.value.split(/[\s,]+/));
    render();
    scheduleAutoSave(card);
  });
  $('drawer-notes-input').addEventListener('input', (ev) => {
    const card = cards.find((c) => c.id === editingCardId);
    if (!card) return;
    card.notes = ev.target.value;
    render();
    scheduleAutoSave(card);
  });

  $('checklist-add-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const card = cards.find((c) => c.id === editingCardId);
    const text = $('checklist-new-input').value.trim();
    if (!card || !text) return;
    card.checklist = [
      ...card.checklist,
      { id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, text, done: false },
    ];
    $('checklist-new-input').value = '';
    renderDrawer(card);
    render();
    scheduleAutoSave(card);
  });

  $('drawer-delete-btn').addEventListener('click', () => {
    const card = cards.find((c) => c.id === editingCardId);
    if (card) void removeCardWithUndo(card);
  });

  $('undo-toast-btn').addEventListener('click', () => {
    void (async () => {
    if (!undoPayload || undoProjectId !== currentContext.projectId) return;
    const toRestore = undoPayload;
    const projectId = undoProjectId;
    $('undo-toast').hidden = true;
    cards = [...toRestore, ...cards];
    render();
    const results = await Promise.all(toRestore.map((c) => persistCard(c, projectId)));
    const failedIds = new Set(toRestore.filter((_, i) => !results[i]).map((c) => c.id));
    if (failedIds.size > 0 && projectId === currentContext.projectId) {
      cards = cards.filter((c) => !failedIds.has(c.id));
      render();
    }
    undoPayload = null;
    undoProjectId = null;
    })();
  });

  $('shortcuts-btn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    setShortcutsOpen($('shortcuts-popover').hidden);
  });
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('.popover-anchor')) {
      setShortcutsOpen(false);
    }
  });

  document.addEventListener('keydown', (ev) => {
    const inInput = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    if (ev.key === 'Escape') {
      if (editingCardId) {
        closeDrawer();
      } else if (!$('shortcuts-popover').hidden) {
        setShortcutsOpen(false);
      } else if (searchQuery || priorityFilter !== 'all' || tagFilter) {
        searchQuery = '';
        priorityFilter = 'all';
        tagFilter = '';
        $('search-input').value = '';
        render();
      }
      return;
    }
    if (inInput) return;
    if (ev.key === 'c' || ev.key === 'C') {
      ev.preventDefault();
      $('new-card-title').focus();
    } else if (ev.key === '/') {
      ev.preventDefault();
      $('search-input').focus();
    } else if (ev.key === 'v' || ev.key === 'V') {
      ev.preventDefault();
      viewMode = viewMode === 'board' ? 'list' : 'board';
      render();
    } else if (ev.key === '?') {
      ev.preventDefault();
      setShortcutsOpen($('shortcuts-popover').hidden);
    }
  });
}

function handleBridgeMessage(ev) {
  const msg = ev.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.kind === 'rpc-response') {
    const waiter = pending.get(msg.id);
    if (!waiter) return;
    pending.delete(msg.id);
    if (msg.ok) waiter.resolve(msg.result);
    else waiter.reject(new Error(msg.error?.message || 'RPC error'));
    return;
  }
  if (msg.kind === 'host-event') {
    if (msg.event === 'theme.changed') {
      applyTheme(msg.payload?.theme, msg.payload?.cssVars);
    } else if (msg.event === 'context.changed') {
      const prevProject = currentContext.projectId;
      currentContext = { ...currentContext, ...(msg.payload || {}) };
      applyTheme(currentContext.theme, currentContext.cssVars);
      applyLocale();
      if (prevProject !== currentContext.projectId) {
        clearPendingTimersForProjectSwitch();
        closeDrawer({ flush: false });
        void refreshCards();
      } else {
        render();
      }
    } else if (msg.event === 'storage.updated') {
      if (localWriteEchoes > 0) {
        localWriteEchoes -= 1;
      } else {
        showAiSyncPulse();
      }
      void refreshCards();
    }
  }
}

window.addEventListener('message', (ev) => {
  const data = ev.data;
  if (!data || data.type !== 'atelier:plugin-init' || !ev.ports || !ev.ports[0]) return;
  port = ev.ports[0];
  currentContext = { ...currentContext, ...(data.context || {}) };
  applyTheme(currentContext.theme, currentContext.cssVars);
  applyLocale();
  port.onmessage = handleBridgeMessage;
  port.start();
  void refreshCards();
});

wireEvents();
applyLocale();
render();
