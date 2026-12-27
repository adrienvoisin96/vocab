import * as db from './db.js';
import { answers, freqScore, plain } from './text.js';

// Lecteur ZIP minimal : lit par morceaux, sans charger tout le paquet en mémoire.
async function openZip(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("Ce fichier n'est pas un paquet .apkg valide.");
  const size = tail.getUint32(e + 12, true), off = tail.getUint32(e + 16, true);
  if (off === 0xffffffff) throw new Error('Paquet trop volumineux (format ZIP64 non géré).');
  const cd = new DataView(await blob.slice(off, off + size).arrayBuffer());
  const files = new Map(), td = new TextDecoder();
  for (let p = 0; p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50;) {
    const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    const name = td.decode(new Uint8Array(cd.buffer, p + 46, nl));
    files.set(name, { method: cd.getUint16(p + 10, true), csize: cd.getUint32(p + 20, true), at: cd.getUint32(p + 42, true) });
    p += 46 + nl + xl + cl;
  }
  return {
    has: (n) => files.has(n),
    async read(n) {
      const f = files.get(n);
      const h = new DataView(await blob.slice(f.at, f.at + 30).arrayBuffer());
      const s = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const data = blob.slice(s, s + f.csize);
      if (f.method === 0) return data.arrayBuffer();
      if (f.method !== 8) throw new Error('Compression ZIP non gérée.');
      return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    },
  };
}

const KEEP = new Set(['B', 'I', 'U', 'SUP', 'SUB', 'BR', 'DIV']);
const FLAGS = { 'britishflag.svg': '🇬🇧', 'americanflag.svg': '🇺🇸', 'quebecflag.svg': '(Québec)' };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;');
// Ne garde que quelques balises sans attribut : le contenu du paquet n'est pas fiable.
export function clean(html) {
  const walk = (n) => {
    if (n.nodeType === 3) return esc(n.data);
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE)$/i.test(n.tagName)) return '';
    if (n.tagName === 'IMG') return FLAGS[n.getAttribute('src')] || '';
    if (n.tagName === 'BR') return '<br>';
    if (n.tagName === 'U' && !n.textContent.trim()) return '_'.repeat(Math.max(1, n.textContent.length));
    const inner = [...n.childNodes].map(walk).join('');
    const t = n.tagName === 'LI' ? 'DIV' : n.tagName;
    if (t === 'DIV' && !inner.trim()) return '';
    return KEEP.has(t) ? `<${t.toLowerCase()}>${inner}</${t.toLowerCase()}>` : inner;
  };
  const doc = new DOMParser().parseFromString(html.replace(/\[sound:[^\]]*\]/g, ''), 'text/html');
  return [...doc.body.childNodes].map(walk).join('').trim();
}
const decode = (s) => new DOMParser().parseFromString(s, 'text/html').body.textContent;
const sounds = (s) => [...(s || '').matchAll(/\[sound:([^\]]+)\]/g)].map((m) => decode(m[1]));
const images = (s) => [...new DOMParser().parseFromString(s || '', 'text/html').querySelectorAll('img')]
  .map((i) => i.getAttribute('src')).filter((x) => x && !FLAGS[x]);

export function toNote(id, f, tags, rank) {
  // Quelques notes ont l'anglais dans Back2 et le français dans Front.
  const swapped = !plain(clean(f.Back || '')) && plain(clean(f.Back2 || ''));
  const pick = swapped
    ? { en: f.Back2, fr: f.Front, ex: f.ExempleFR, aud: f.AudioBack2 || f.AudioFR, ipa: f['prononciationBack2'] || f['prononciationFR'] }
    : { en: f.Front, fr: f.Back, ex: f.ExempleEN, aud: f.AudioEN, ipa: f['prononciationEN'], exFr: f.ExempleFR };
  const en = clean(pick.en || ''), fr = clean(pick.fr || '');
  if (!plain(en) || !plain(fr)) return null;
  return {
    id, en, fr, ex: clean(pick.ex || ''), exFr: clean(pick.exFr || ''), ipa: clean(pick.ipa || ''),
    hint: clean(f.Indice || ''), more: clean([f['ComplémentFR'], f['ComplémentEN']].filter(Boolean).join('<br>')),
    theme: plain(clean(f.LexiqueFR || '')), tags,
    aud: sounds(pick.aud), img: [...new Set([...images(f.Image), ...images(f.Image2)])].slice(0, 2),
    ans: answers(en), score: freqScore(en, rank),
  };
}

export async function importApkg(file, progress) {
  progress('Lecture du paquet…');
  const zip = await openZip(file);
  if (zip.has('collection.anki21b'))
    throw new Error("Format Anki récent non géré. Réexporte le paquet en cochant « Prendre en charge les anciennes versions d'Anki ».");
  const colName = ['collection.anki21', 'collection.anki2'].find(zip.has);
  if (!colName) throw new Error('Aucune collection Anki dans ce fichier.');
  const SQL = await window.initSqlJs({ locateFile: (f) => `vendor/${f}` });
  const rank = new Map((await (await fetch('data/freq.json')).json()).map((w, i) => [w, i]));
  const sql = new SQL.Database(new Uint8Array(await zip.read(colName)));
  const notes = [];
  let skipped = 0;
  try {
    const models = JSON.parse(sql.exec('select models from col')[0].values[0][0]);
    for (const [id, mid, flds, tags] of sql.exec('select id, mid, flds, tags from notes')[0]?.values ?? []) {
      const v = flds.split('\x1f');
      const f = Object.fromEntries(models[mid].flds.map((x, i) => [x.name, v[i] || '']));
      if (!('Front' in f && 'Back' in f)) { skipped++; continue; }
      const n = toNote(String(id), f, tags.trim().split(/\s+/).filter(Boolean), rank);
      n ? notes.push(n) : skipped++;
    }
  } finally { sql.close(); }
  if (!notes.length) throw new Error('Aucune carte reconnue : ce paquet a une structure différente.');

  const index = new Map();
  if (zip.has('media'))
    for (const [k, name] of Object.entries(JSON.parse(new TextDecoder().decode(await zip.read('media'))))) index.set(name.normalize('NFC'), k);
  const wanted = new Set(notes.flatMap((n) => [...n.aud, ...n.img]));
  const have = new Set(await db.keys('media'));
  let missing = 0, done = 0, batch = [];
  for (const name of wanted) {
    done++;
    if (have.has(name)) continue;
    const k = index.get(name.normalize('NFC'));
    if (k === undefined || !zip.has(k)) { missing++; continue; }
    batch.push({ name, data: await zip.read(k) });
    if (batch.length >= 50) { await db.write({ media: batch }); batch = []; progress(`Sons et images : ${done} sur ${wanted.size}`, done / wanted.size); }
  }
  if (batch.length) await db.write({ media: batch });
  await db.write({ notes });
  return { notes: notes.length, skipped, missing };
}
