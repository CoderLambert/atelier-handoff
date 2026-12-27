/**
 * @file 提供 Postman v2.1 集合导入器与自动规范格式识别入口（autoImportSpec）。
 * @implementation 递归展开 Postman 文件夹并映射鉴权、Header、Query 与请求体，自动分派 OpenAPI/Swagger/Postman。
 * @updated 2026-12-26T19:35:00-08:00
 */
import {
  createEmptyEndpoint,
  type ApiCollection,
  type ApiEndpoint,
  type ApiFolder,
  type AuthConfig,
  type BodyConfig,
  type KeyValueRow,
} from '../types.js';
import {
  kvRow,
  makeId,
  normalizeMethod,
  parseCurlCommand,
  parseStructuredDocument,
} from './curl.js';
import { importOpenApiDocument } from './openapi.js';

function extractPostmanAuth(rawAuth: unknown): AuthConfig {
  if (!rawAuth || typeof rawAuth !== 'object') return { type: 'none' };
  const auth = rawAuth as Record<string, unknown>;
  const type = String(auth.type ?? '').toLowerCase();
  const list = Array.isArray(auth[type]) ? (auth[type] as Array<Record<string, unknown>>) : [];
  const getVal = (k: string): string => {
    const found = list.find((item) => item?.key === k);
    return found && typeof found.value === 'string' ? found.value : '';
  };
  if (type === 'bearer') return { type: 'bearer', token: getVal('token') };
  if (type === 'basic')
    return { type: 'basic', username: getVal('username'), password: getVal('password') };
  if (type === 'apikey') {
    const where = getVal('in') === 'query' ? 'query' : 'header';
    return { type: 'apikey', key: getVal('key') || 'X-API-Key', value: getVal('value'), in: where };
  }
  return { type: 'none' };
}

export function importPostmanCollection(
  rawOrDoc: string | Record<string, unknown>,
  origin = 'postman',
): ApiCollection {
  const doc = typeof rawOrDoc === 'string' ? parseStructuredDocument(rawOrDoc) : rawOrDoc;
  const info = (doc.info && typeof doc.info === 'object' ? doc.info : {}) as Record<
    string,
    unknown
  >;
  if (!Array.isArray(doc.item)) {
    throw new Error('Not a valid Postman Collection v2.1 document (missing "item" array).');
  }

  const name =
    typeof info.name === 'string' && info.name.trim() ? info.name.trim() : 'Postman Collection';
  const description = typeof info.description === 'string' ? info.description : undefined;
  const now = new Date().toISOString();
  const folders: ApiFolder[] = [];
  const endpoints: ApiEndpoint[] = [];

  function walkItems(items: unknown[], parentFolderId: string | null, pathPrefix: string): void {
    for (let i = 0; i < items.length; i++) {
      const raw = items[i];
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const itemName =
        typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `Item ${i + 1}`;
      const itemPath = `${pathPrefix}/${itemName}`;

      if (Array.isArray(item.item)) {
        const folderId = makeId('fld', `${origin}:${itemPath}`);
        folders.push({
          id: folderId,
          name: itemName,
          parentId: parentFolderId,
          source: { kind: 'postman', origin, externalId: `folder:${itemPath}`, syncedAt: now },
        });
        walkItems(item.item, folderId, itemPath);
        continue;
      }

      if (!item.request || typeof item.request !== 'object') continue;
      const req = item.request as Record<string, unknown>;
      const method = normalizeMethod(typeof req.method === 'string' ? req.method : 'GET');
      let url = '';
      const pathParams: KeyValueRow[] = [];
      const params: KeyValueRow[] = [];
      if (typeof req.url === 'string') {
        url = req.url;
      } else if (req.url && typeof req.url === 'object') {
        const urlObj = req.url as Record<string, unknown>;
        url = typeof urlObj.raw === 'string' ? urlObj.raw : '';
        if (Array.isArray(urlObj.variable)) {
          for (const v of urlObj.variable) {
            if (!v || typeof v !== 'object') continue;
            const vObj = v as Record<string, unknown>;
            if (typeof vObj.key === 'string' && vObj.key.trim()) {
              const desc = typeof vObj.description === 'string' ? vObj.description : undefined;
              pathParams.push(
                kvRow(
                  vObj.key.trim(),
                  String(vObj.value ?? ''),
                  vObj.disabled !== true,
                  desc,
                  true,
                ),
              );
            }
          }
        }
        if (Array.isArray(urlObj.query)) {
          for (const q of urlObj.query) {
            if (!q || typeof q !== 'object') continue;
            const qObj = q as Record<string, unknown>;
            if (typeof qObj.key === 'string') {
              params.push(kvRow(qObj.key, String(qObj.value ?? ''), qObj.disabled !== true));
            }
          }
          // Strip query from raw url to avoid duplication
          const qIdx = url.indexOf('?');
          if (qIdx >= 0) url = url.slice(0, qIdx);
        }
      }

      const headers: KeyValueRow[] = [];
      if (Array.isArray(req.header)) {
        for (const h of req.header) {
          if (!h || typeof h !== 'object') continue;
          const hObj = h as Record<string, unknown>;
          if (typeof hObj.key === 'string') {
            headers.push(kvRow(hObj.key, String(hObj.value ?? ''), hObj.disabled !== true));
          }
        }
      }

      let body: BodyConfig = { mode: 'none', content: '' };
      if (req.body && typeof req.body === 'object') {
        const b = req.body as Record<string, unknown>;
        if (b.mode === 'raw' && typeof b.raw === 'string') {
          const lang = (b.options as Record<string, Record<string, unknown>> | undefined)?.raw
            ?.language;
          body = {
            mode: lang === 'json' || b.raw.trim().startsWith('{') ? 'json' : 'text',
            content: b.raw,
          };
        } else if (b.mode === 'urlencoded' && Array.isArray(b.urlencoded)) {
          const rows: KeyValueRow[] = [];
          for (const entry of b.urlencoded) {
            if (!entry || typeof entry !== 'object') continue;
            const e = entry as Record<string, unknown>;
            if (typeof e.key === 'string') {
              rows.push(kvRow(e.key, String(e.value ?? ''), e.disabled !== true));
            }
          }
          body = { mode: 'form-urlencoded', content: '', formRows: rows };
        }
      }

      endpoints.push(
        createEmptyEndpoint({
          id: makeId('ep', `${origin}:${itemPath}:${method}:${url}`),
          name: itemName,
          folderId: parentFolderId,
          method,
          url,
          description: typeof req.description === 'string' ? req.description : undefined,
          ...(pathParams.length > 0 ? { pathParams } : {}),
          params,
          headers,
          auth: extractPostmanAuth(req.auth),
          body,
          source: {
            kind: 'postman',
            origin,
            externalId: `${itemPath}:${method}`,
            syncedAt: now,
          },
          updatedAt: now,
        }),
      );
    }
  }

  walkItems(doc.item, null, name);

  return {
    id: makeId('col', `postman:${origin}:${name}`),
    name,
    description,
    folders,
    endpoints,
    source: { kind: 'postman', origin, externalId: `postman:${origin}`, syncedAt: now },
    updatedAt: now,
  };
}

export function autoImportSpec(
  rawText: string,
  origin = 'import',
):
  | { kind: 'curl'; endpoint: ApiEndpoint }
  | { kind: 'openapi' | 'postman'; collection: ApiCollection } {
  const trimmed = rawText.trim();
  if (/^curl\s+/iu.test(trimmed)) {
    return { kind: 'curl', endpoint: parseCurlCommand(trimmed) };
  }
  const doc = parseStructuredDocument(trimmed);
  if (typeof doc.openapi === 'string' || typeof doc.swagger === 'string') {
    return { kind: 'openapi', collection: importOpenApiDocument(doc, origin, 'openapi') };
  }
  if (Array.isArray(doc.item) && doc.info && typeof doc.info === 'object') {
    return { kind: 'postman', collection: importPostmanCollection(doc, origin) };
  }
  throw new Error(
    'Unsupported format. Expected cURL, OpenAPI 3.0, Swagger 2.0, or Postman v2.1 (JSON/YAML).',
  );
}

/* ── 5. Idempotent Collection Merge (for Workspace Scan & Apifox Sync) ── */
