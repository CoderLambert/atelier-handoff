/**
 * @file Todo Kanban 纯数据模型：快速录入解析、向后兼容卡片归一化、筛选与优先级流转。
 * @implementation 兼容 AI storageTools 写入的极简 { title, notes?, column } 载荷，同时支持 priority、tags、checklist、source、linkedTicketId 扩展字段。
 * @updated 2026-12-29T09:10:00-08:00
 */

export const COLUMNS = ['backlog', 'doing', 'done'];
export const PRIORITIES = ['normal', 'p2', 'p1'];
export const COLLECTION_PREFIX = 'todos:';

export function parseQuickInput(raw) {
  const input = String(raw ?? '').trim();
  if (!input) {
    return { title: '', priority: 'normal', tags: [] };
  }
  let priority = 'normal';
  const tags = [];
  const seen = new Set();
  const titleParts = [];

  for (const token of input.split(/\s+/)) {
    if (token === '!1') {
      priority = 'p1';
      continue;
    }
    if (token === '!2') {
      priority = 'p2';
      continue;
    }
    if (token.startsWith('#') && token.length > 1 && !/^#\d+$/.test(token)) {
      const tag = token.slice(1).toLowerCase();
      if (tag && !seen.has(tag)) {
        seen.add(tag);
        tags.push(tag);
      }
      continue;
    }
    titleParts.push(token);
  }

  return {
    title: titleParts.join(' ').trim(),
    priority,
    tags,
  };
}

export function normalizeChecklist(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) continue;
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `sub-${i + 1}`,
      text,
      done: Boolean(item.done),
    });
  }
  return out;
}

export function normalizeTags(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const clean = entry.replace(/^#+/, '').trim().toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function normalizeCard(row) {
  const key = typeof row?.key === 'string' ? row.key : '';
  const id = key.startsWith(COLLECTION_PREFIX) ? key.slice(COLLECTION_PREFIX.length) : key;
  const val = row?.value && typeof row.value === 'object' ? row.value : {};
  const column = COLUMNS.includes(val.column) ? val.column : 'backlog';
  const priority = PRIORITIES.includes(val.priority) ? val.priority : 'normal';
  const title = typeof val.title === 'string' && val.title.trim() ? val.title.trim() : id || 'Untitled';
  const notes = typeof val.notes === 'string' ? val.notes : '';
  const tags = normalizeTags(val.tags);
  const checklist = normalizeChecklist(val.checklist);
  const source = val.source === 'ai' ? 'ai' : 'user';
  const linkedTicketId =
    typeof val.linkedTicketId === 'string' && val.linkedTicketId.trim()
      ? val.linkedTicketId.trim()
      : '';

  return {
    id,
    title,
    notes,
    column,
    priority,
    tags,
    checklist,
    source,
    linkedTicketId,
    updatedAt: typeof row?.updatedAt === 'string' ? row.updatedAt : '',
  };
}

export function filterCards(cards, filters = {}) {
  const query = typeof filters.query === 'string' ? filters.query.trim().toLowerCase() : '';
  const priority = filters.priority === 'high' ? 'high' : 'all';
  const tag = typeof filters.tag === 'string' ? filters.tag.trim().toLowerCase() : '';

  return cards.filter((card) => {
    if (priority === 'high' && card.priority === 'normal') return false;
    if (tag && !card.tags.includes(tag)) return false;
    if (!query) return true;
    const haystack = [
      card.title,
      card.notes,
      card.linkedTicketId,
      ...card.tags.map((t) => `#${t}`),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function cyclePriority(current) {
  const idx = PRIORITIES.indexOf(current);
  return PRIORITIES[(idx + 1) % PRIORITIES.length];
}

export function collectPopularTags(cards, limit = 6) {
  const counts = new Map();
  for (const card of cards) {
    for (const tag of card.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag]) => tag);
}
