/**
 * @file Implements project document sessions for synchronous text codecs.
 * @implementation Shares document revisions between sessions, submits edits immediately, and exposes flush errors without closing a dirty editor.
 * @updated 2027-01-01T03:11:25+08:00
 */
import { z } from 'zod';
import { createEvents } from './frame-events.js';
const textContent = z.object({ kind: z.literal('text'), text: z.string() });
type TextContent = z.infer<typeof textContent>;
type Codec<T> = { decode(content: TextContent): T; encode(scene: T): TextContent };
interface DocumentIO {
  load(): Promise<unknown>;
  save(content: TextContent): Promise<unknown>;
  flush(): Promise<unknown>;
}
export function createTextDocument(io: DocumentIO, report: (error: unknown | null) => void) {
  const changes = createEvents();
  const replacements = new Set<(content: TextContent, owner: symbol) => void>();
  let readOnly = false;
  let current: TextContent | undefined;
  let loading: Promise<TextContent> | undefined;
  let latest: Promise<unknown> = Promise.resolve();
  let version = 0;
  let writing: Promise<void> | undefined;
  let closed = false;
  const sessions = new Set<() => void>();
  const check = () => {
    if (closed) throw new Error('Document closed');
  };
  async function load() {
    check();
    if (current) return current;
    loading ??= io
      .load()
      .then((result) => {
        check();
        readOnly =
          textContent.extend({ readOnly: z.boolean().optional() }).parse(result).readOnly === true;
        current = textContent.parse(result);
        changes.emit('change', snapshot());
        return current;
      })
      .catch((error) => {
        loading = undefined;
        report(error);
        throw error;
      });
    return loading;
  }
  function flush() {
    check();
    writing ??= (async () => {
      let observed: number;
      do {
        observed = version;
        try {
          await latest;
          await io.flush();
        } catch (error) {
          if (version === observed) {
            if (!closed) report(error);
            throw error;
          }
        }
      } while (observed !== version);
      if (!closed) report(null);
    })().finally(() => {
      writing = undefined;
    });
    return writing;
  }
  const snapshot = () => ({ readOnly, version, content: current });
  const api = {
    onDidChange: (listener: (value: unknown) => void) => {
      if (!current) void load().catch(() => {});
      return changes.on('change', listener, current ? snapshot : undefined);
    },
    async session<T>(codec: Codec<T>) {
      let value = codec.decode(await load());
      check();
      const owner = Symbol();
      const events = createEvents();
      let released = false;
      function replace(next: TextContent, from: symbol) {
        if (from !== owner) {
          value = codec.decode(next);
          events.emit('replace', value);
        }
      }
      replacements.add(replace);
      function dispose() {
        released = true;
        replacements.delete(replace);
        events.dispose();
        sessions.delete(dispose);
      }
      sessions.add(dispose);
      return {
        get value() {
          return value;
        },
        readOnly,
        onReplace: (listener: (next: unknown) => void) => events.on('replace', listener),
        change(next: T) {
          check();
          if (readOnly) throw new Error('Document is read-only');
          if (released) throw new Error('Session closed');
          try {
            const encoded = textContent.parse(codec.encode(next));
            value = next;
            current = encoded;
            version++;
            latest = io.save(encoded);
            void latest.catch(() => {});
            void flush().catch(() => {});
            for (const listener of replacements) listener(encoded, owner);
            changes.emit('change', snapshot());
          } catch (error) {
            report(error);
            throw error;
          }
        },
        flush: () => {
          if (released) throw new Error('Session closed');
          return flush();
        },
        dispose,
      };
    },
  };
  return {
    api,
    dispose() {
      closed = true;
      for (const dispose of sessions) dispose();
      changes.dispose();
    },
  };
}
