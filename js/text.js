// Fonctions pures sur le texte : saisie, variantes, fréquence.
export function plain(html) {
  return html
    .replace(/<su[bp]>[\s\S]*?<\/su[bp]>/g, ' ').replace(/<br>|<\/?div>/g, ' / ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

// « phrase 1 ; phrase 2 » → liste, sans couper les entités HTML.
export const examples = (html) => html.replace(/&nbsp;/g, '\u00a0').split(/(?<!&(?:amp|lt|gt))\s*;\s+/).map((s) => s.trim()).filter((s) => plain(s));

export function normalize(s) {
  return s.toLowerCase().normalize('NFKC')
    .replace(/[’‘`´]/g, "'").replace(/[^\p{L}\p{N}' -]/gu, ' ').replace(/-/g, ' ')
    .replace(/(^|\s)'+|'+(?=\s|$)/g, '$1').replace(/\s+/g, ' ').trim()
    .replace(/^(to|a|an|the|some|your) (?=.)/, '');
}

const STOP = new Set(`a an the to of in on at for with by from and or be is are was it that this your his her their my one sth sby up out off as not do
  i he she we you they get go come make have take some any`.split(/\s+/));
const variants = (enHtml) => plain(enHtml).replace(/\[[^\]]*\]|\p{RI}+\s*(especially)?/gu, ' ').split(/[\/;]/).map((s) => s.trim()).filter((s) => normalize(s));
const isFragment = (s) => normalize(s.replace(/[()]/g, ' ')).split(' ').every((w) => STOP.has(w));

// Réponses acceptées à la saisie ; vide si la carte se prête mal à la saisie :
// variante longue, ou barre oblique au milieu d'une expression (« to get / be / come to the point »).
export function answers(enHtml) {
  const out = new Set(), parts = variants(enHtml);
  if (parts.length > 1 && parts.some(isFragment)) return [];
  for (const part of parts) {
    if (/…|\.\.\./.test(part)) return [];
    const strip = (re) => normalize(part.replace(re, ' ').replace(/\b(sth|sby)\b/g, ' '));
    const bare = strip(/\([^)]*\)/g), full = strip(/[()]/g);
    if (!bare && !full) continue;
    if ((bare || full).split(' ').length > 3) return [];
    if (bare) out.add(bare);
    if (full) out.add(full);
  }
  return [...out];
}

export function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(row[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

const toUS = (s) => s
  .replace(/(\w{2,})is(e|es|ed|ing|ation)\b/g, '$1iz$2').replace(/(col|fav|hon|lab|hum|neighb|behavi|rum|flav|harb|vap|sav|vig|od)our/g, '$1or')
  .replace(/\b(cent|theat|met|lit|fib|spect)re\b/g, '$1er').replace(/([aeiou])ll(ed|ing|er)\b/g, '$1l$2').replace(/\bgrey/g, 'gray');

// 'exact' | 'typo' | 'wrong' — 'typo' est une erreur, seul le message change.
export function check(input, accepted) {
  const n = normalize(input);
  if (!n) return 'wrong';
  if (accepted.some((a) => a === n || toUS(a) === toUS(n))) return 'exact';
  if (accepted.some((a) => a.length >= 5 && distance(a, n) === 1)) return 'typo';
  return 'wrong';
}

// Plus petit = plus courant. Approximatif pour les expressions.
export function freqScore(enHtml, rank) {
  const parts = variants(enHtml);
  if (!parts.length) return 1e6;
  const text = parts.length > 1 && parts.some(isFragment) ? parts.join(' ') : parts[0];
  const all = normalize(text.replace(/\([^)]*\)/g, ' ')).split(' ').filter(Boolean);
  const words = all.filter((w) => !STOP.has(w));
  const use = words.length ? words : all;
  if (!use.length) return 1e6;
  const rarest = Math.max(...use.map((w) => rank.get(w) ?? 40000));
  return Math.round((rarest + 500) * (1 + 0.4 * (Math.min(all.length, 6) - 1)));
}
