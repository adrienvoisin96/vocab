let dbp;
const STORES = { notes: 'id', cards: 'id', log: 'ts', kv: 'k', media: 'name' };
function open() {
  return dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('vocab', 1);
    r.onupgradeneeded = () => { for (const [s, k] of Object.entries(STORES)) r.result.createObjectStore(s, { keyPath: k }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  });
}
const wrap = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
export const all = async (s) => wrap((await open()).transaction(s).objectStore(s).getAll());
export const get = async (s, k) => wrap((await open()).transaction(s).objectStore(s).get(k));
export const keys = async (s) => wrap((await open()).transaction(s).objectStore(s).getAllKeys());
export const kv = async (k, d) => (await get('kv', k))?.v ?? d;
export const setKv = (k, v) => write({ kv: [{ k, v }] });

// Écriture atomique. puts : {store: [objets]}, dels : {store: [clés]}, clear : [stores]
export async function write(puts = {}, dels = {}, clear = []) {
  const db = await open();
  const names = [...new Set([...Object.keys(puts), ...Object.keys(dels), ...clear])];
  return new Promise((res, rej) => {
    const t = db.transaction(names, 'readwrite');
    t.oncomplete = () => res();
    t.onerror = t.onabort = () => rej(t.error || new Error('Écriture impossible'));
    for (const s of clear) t.objectStore(s).clear();
    for (const [s, ks] of Object.entries(dels)) for (const k of ks) t.objectStore(s).delete(k);
    for (const [s, os] of Object.entries(puts)) for (const o of os) t.objectStore(s).put(o);
  });
}
