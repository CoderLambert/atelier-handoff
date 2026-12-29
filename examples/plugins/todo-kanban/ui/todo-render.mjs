/**
 * @file Todo Kanban 看板卡片与列表行 DOM 渲染模块。
 * @implementation 从 app.mjs 拆出纯 DOM 构建逻辑，保持所有用户文本通过 textContent 写入杜绝 XSS。
 * @updated 2026-12-29T09:26:00-08:00
 */
import { COLUMNS } from './todo-model.mjs';

export function buildMetaRow(card, t) {
  const meta = document.createElement('div');
  meta.className = 'card-meta';

  if (card.linkedTicketId) {
    const el = document.createElement('span');
    el.className = 'meta-pill is-ticket tabular-nums';
    el.textContent = card.linkedTicketId;
    meta.appendChild(el);
  }
  if (card.source === 'ai') {
    const el = document.createElement('span');
    el.className = 'meta-pill is-ai';
    el.textContent = t.aiBadge;
    meta.appendChild(el);
  }
  if (card.checklist.length > 0) {
    const doneCount = card.checklist.filter((i) => i.done).length;
    const el = document.createElement('span');
    el.className = 'meta-pill tabular-nums';
    el.textContent = `✓ ${doneCount}/${card.checklist.length}`;
    meta.appendChild(el);
  }

  for (const tag of card.tags.slice(0, 2)) {
    const el = document.createElement('span');
    el.className = 'meta-pill';
    el.textContent = `#${tag}`;
    meta.appendChild(el);
  }
  if (card.tags.length > 2) {
    const el = document.createElement('span');
    el.className = 'meta-pill tabular-nums';
    el.textContent = `+${card.tags.length - 2}`;
    meta.appendChild(el);
  }

  return meta.childElementCount > 0 ? meta : null;
}

export function createCardElement(card, t, handlers) {
  const el = document.createElement('article');
  el.className = `card${card.priority !== 'normal' ? ` is-${card.priority}` : ''}${card.column === 'done' ? ' is-done' : ''}`;
  el.draggable = true;
  el.tabIndex = 0;
  el.dataset.cardId = card.id;

  el.addEventListener('dragstart', (ev) => {
    handlers.onDragStart(card.id, el, ev);
  });
  el.addEventListener('dragend', () => {
    handlers.onDragEnd(el);
  });
  el.addEventListener('click', (ev) => {
    if (ev.target.closest('button')) return;
    handlers.onOpen(card.id);
  });
  el.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target === el) {
      handlers.onOpen(card.id);
    }
  });

  const top = document.createElement('div');
  top.className = 'card-top';

  const title = document.createElement('h3');
  title.className = 'card-title';
  title.textContent = card.title;
  top.appendChild(title);

  const actions = document.createElement('div');
  actions.className = 'card-actions';

  const colIdx = COLUMNS.indexOf(card.column);
  if (colIdx > 0) {
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'card-act-btn';
    prevBtn.title = t.movePrev;
    prevBtn.setAttribute('aria-label', t.movePrev);
    prevBtn.textContent = '←';
    prevBtn.addEventListener('click', () => handlers.onMove(card.id, COLUMNS[colIdx - 1]));
    actions.appendChild(prevBtn);
  }
  if (colIdx < COLUMNS.length - 1) {
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'card-act-btn';
    nextBtn.title = t.moveNext;
    nextBtn.setAttribute('aria-label', t.moveNext);
    nextBtn.textContent = '→';
    nextBtn.addEventListener('click', () => handlers.onMove(card.id, COLUMNS[colIdx + 1]));
    actions.appendChild(nextBtn);
  }

  const prioBtn = document.createElement('button');
  prioBtn.type = 'button';
  prioBtn.className = 'card-act-btn';
  prioBtn.title = t.cyclePrio;
  prioBtn.setAttribute('aria-label', t.cyclePrio);
  prioBtn.textContent = '!';
  prioBtn.addEventListener('click', () => handlers.onCyclePriority(card));
  actions.appendChild(prioBtn);

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'card-act-btn is-danger';
  delBtn.title = t.del;
  delBtn.setAttribute('aria-label', t.del);
  delBtn.textContent = '×';
  delBtn.addEventListener('click', () => handlers.onDelete(card));
  actions.appendChild(delBtn);

  top.appendChild(actions);
  el.appendChild(top);

  if (card.notes) {
    const notes = document.createElement('p');
    notes.className = 'card-notes';
    notes.textContent = card.notes;
    el.appendChild(notes);
  }

  const meta = buildMetaRow(card, t);
  if (meta) el.appendChild(meta);
  return el;
}

export function createListRowElement(card, t, handlers) {
  const row = document.createElement('div');
  row.className = `list-row${card.priority !== 'normal' ? ` is-${card.priority}` : ''}${card.column === 'done' ? ' is-done' : ''}`;
  row.addEventListener('click', (ev) => {
    if (ev.target.closest('button')) return;
    handlers.onOpen(card.id);
  });

  const main = document.createElement('div');
  main.className = 'list-row-main';

  const check = document.createElement('button');
  check.type = 'button';
  check.className = `list-check${card.column === 'done' ? ' is-done' : ''}`;
  check.setAttribute('aria-label', card.title);
  check.textContent = card.column === 'done' ? '✓' : '';
  check.addEventListener('click', () =>
    handlers.onMove(card.id, card.column === 'done' ? 'backlog' : 'done'),
  );

  const title = document.createElement('span');
  title.className = 'list-row-title';
  title.textContent = card.title;
  main.append(check, title);

  const meta = buildMetaRow(card, t);
  row.appendChild(main);
  if (meta) {
    meta.style.marginTop = '0';
    row.appendChild(meta);
  }
  return row;
}
