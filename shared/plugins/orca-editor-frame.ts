/**
 * @file Injects the scoped document API before the reviewed Orca editor entry executes.
 * @implementation Connects once to the parent using a private MessagePort, adapts original codecs and awaits editor flush handlers.
 * @updated 2027-01-01T13:00:00+08:00
 */
export const ORCA_EDITOR_FRAME_SCRIPT = String.raw`(() => {
  const channel = new MessageChannel();
  const port = channel.port1;
  const ready = Promise.withResolvers();
  const flushers = new Set();
  const themes = new Set();
  const changes = new Set();
  const replacements = new Set();
  let content;
  let readOnly = true;
  let writableExport = false;
  let revision = 0;
  let pending = Promise.resolve();
  let saveError;
  const subscribe = (listeners, listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const call = (kind, data = {}) => new Promise((resolve, reject) => {
    const rpc = new MessageChannel();
    const timer = setTimeout(() => {
      rpc.port1.close();
      reject(new Error('The document editor did not respond.'));
    }, 60000);
    rpc.port1.onmessage = ({data: reply}) => {
      clearTimeout(timer);
      rpc.port1.close();
      if (reply.ok) resolve(reply.value);
      else reject(new Error(reply.error || 'Document request failed.'));
    };
    port.postMessage({kind, ...data}, [rpc.port2]);
  });
  const notify = () => {
    for (const listener of changes) listener({content, readOnly, version: revision});
  };
  async function flush() {
    for (const listener of flushers) await listener();
    await pending;
    if (saveError) throw saveError;
  }
  port.onmessage = async ({data, ports}) => {
    if (data.kind === 'theme') {
      const root = document.documentElement;
      root.lang = data.locale;
      root.classList.toggle('dark', data.theme === 'dark');
      for (const [name, value] of Object.entries(data.colors)) {
        if (/^--[a-z-]+$/.test(name)) root.style.setProperty('--orca-' + name.slice(2), value);
      }
      for (const listener of themes) listener(data.theme);
    } else if (data.kind === 'document') {
      content = {kind:'bytes', bytes:data.bytes, fileType:data.fileType};
      readOnly = data.readOnly;
      writableExport = data.exportable;
      revision = data.revision;
      for (const replace of replacements) replace(content);
      notify();
      ready.resolve();
    } else if (data.kind === 'flush' && ports[0]) {
      try {
        await flush();
        ports[0].postMessage({ok:true});
      } catch (error) {
        ports[0].postMessage({ok:false,error:String(error)});
      } finally {
        ports[0].close();
      }
    }
  };
  const files = {saveAs(options) {
    if (!navigator.userActivation.isActive) return Promise.reject(new Error('Click Export to save a copy.'));
    return call('export', {name:options.suggestedName, mime:options.mimeType, bytes:options.data});
  }};
  Object.defineProperty(window, 'orca', {value: Object.freeze({
    on(event, listener) {
      if (event === 'editor.flush') return subscribe(flushers, listener);
      if (event === 'theme') return subscribe(themes, listener);
      return () => {};
    },
    get files() { return writableExport ? files : undefined; },
    host: {has: (name) => name === 'files.saveAs' && writableExport},
    document: {
      onDidChange(listener) {
        if (content) listener({content, readOnly, version:revision});
        return subscribe(changes, listener);
      },
      async session(codec) {
        await ready.promise;
        let value = codec.decode(content);
        let base = value;
        const listeners = new Set();
        const replace = (next) => {
          const outside = codec.decode(next);
          value = value !== base && codec.merge ? codec.merge(base, outside, value) : outside;
          base = outside;
          for (const listener of listeners) listener(value);
        };
        const unsubscribe = subscribe(replacements, replace);
        return {
          get value() { return value; },
          get readOnly() { return readOnly; },
          onReplace: (listener) => subscribe(listeners, listener),
          change(next) {
            if (readOnly) throw new Error('Document is read-only.');
            const encoded = codec.encode(next);
            if (encoded.kind !== 'bytes' || !(encoded.bytes instanceof ArrayBuffer)) throw new Error('Expected binary document.');
            const previous = revision++;
            value = next;
            content = encoded;
            pending = call('edit', {revision:previous, bytes:encoded.bytes}).then(() => {
              base = next;
              saveError = undefined;
            }, (error) => { saveError = error; });
            notify();
          },
          async flush() { await pending; if (saveError) throw saveError; },
          dispose() { unsubscribe(); listeners.clear(); }
        };
      }
    }
  })});
  document.addEventListener('input', (event) => {
    if (!readOnly && event.isTrusted) port.postMessage({kind:'dirty'});
  }, true);
  window.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!readOnly) port.postMessage({kind:'save'});
    }
  }, true);
  parent.postMessage({kind:'orca-document-connect', token:location.hash.slice(1)}, '*', [channel.port2]);
})();`;
