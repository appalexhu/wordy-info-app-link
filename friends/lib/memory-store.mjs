/** The store of the preview and the tests: same behaviour as the live one, gone when the process ends. */
export function memoryStore() {
  const data = new Map();
  let version = 0;
  return {
    data,
    async get(key) { const hit = data.get(key); return hit ? { value: structuredClone(hit.value), etag: hit.etag } : null; },
    async put(key, value, { ifNew, ifMatch } = {}) {
      if (ifNew && data.has(key)) return false;
      if (ifMatch && data.get(key)?.etag !== ifMatch) return false;
      data.set(key, { value: structuredClone(value), etag: String(++version) });
      return true;
    },
    async del(key) { data.delete(key); },
    async keys(prefix) { return [...data.keys()].filter(key => key.startsWith(prefix)); },
  };
}
