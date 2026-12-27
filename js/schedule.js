import { fsrs, createEmptyCard, Rating, State } from '../vendor/ts-fsrs.js';
export { Rating, State };

// Rythme choisi mot par mot : on vise plus ou moins de chances de s'en souvenir le jour de la révision.
const RETENTION = { more: 0.95, normal: 0.9, less: 0.85 };
const engines = Object.fromEntries(Object.entries(RETENTION).map(([k, r]) => [k, fsrs({ request_retention: r, enable_fuzz: true })]));
const engineFor = (rhythm) => engines[rhythm] ?? engines.normal;
export const UNLOCK_DAYS = 7;    // stabilité EN→FR à partir de laquelle FR→EN s'ouvre
export const ACQUIRED_DAYS = 21; // stabilité à partir de laquelle un mot compte comme acquis
const DAY = 864e5;

// La journée change à 4 h du matin.
export function dayStart(now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() < 4) d.setDate(d.getDate() - 1);
  d.setHours(4, 0, 0, 0);
  return d.getTime();
}
export function dayEnd(now = Date.now()) {
  const d = new Date(dayStart(now));
  d.setDate(d.getDate() + 1);
  return d.getTime();
}
export function dayKey(now = Date.now()) {
  const d = new Date(dayStart(now));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const pack = (id, note, kind, c) => ({ ...c, id, note, kind, due: +new Date(c.due), last_review: c.last_review ? +new Date(c.last_review) : null });
const unpack = (c) => ({ ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined });

export function newCard(noteId, kind, due = Date.now()) {
  return pack(`${noteId}:${kind}`, noteId, kind, createEmptyCard(new Date(due)));
}
export function grade(card, rating, now = Date.now(), rhythm = 'normal') {
  return pack(card.id, card.note, card.kind, engineFor(rhythm).next(unpack(card), new Date(now), rating).card);
}
export function preview(card, now = Date.now(), rhythm = 'normal') {
  const r = engineFor(rhythm).repeat(unpack(card), new Date(now));
  return Object.fromEntries([1, 2, 3, 4].map((g) => [g, +r[g].card.due - now]));
}

// cards : Map id→carte ; notes : actives, triées par fréquence.
export function buckets(notes, cards, now = Date.now()) {
  const start = dayStart(now), end = dayEnd(now);
  const learning = [], reviews = [], opened = [], fresh = [];
  for (const n of notes) {
    const r = cards.get(`${n.id}:r`), p = cards.get(`${n.id}:p`);
    if (!r) { fresh.push(n); continue; }
    for (const [c, sib] of [[r, p], [p, r]]) {
      if (!c) continue;
      if (c.state === State.Learning || c.state === State.Relearning) { learning.push(c); continue; }
      if (c.due >= end) continue;
      // Pas les deux sens d'un même mot le même jour ; EN→FR passe d'abord.
      if (sib && sib.last_review >= start) continue;
      if (c.kind === 'p' && r.state === State.Review && r.due < end) continue;
      (c.state === State.New ? opened : reviews).push(c);
    }
  }
  learning.sort((a, b) => a.due - b.due);
  reviews.sort((a, b) => a.due - b.due);
  return { learning, reviews, opened, fresh };
}

export function pickNext(notes, cards, now = Date.now(), lastId = null) {
  const { learning, reviews, opened, fresh } = buckets(notes, cards, now);
  const ready = learning.filter((c) => c.due <= now);
  const pick = ready.find((c) => c.id !== lastId) || reviews[0] || opened[0];
  if (pick) return pick;
  if (fresh[0]) return newCard(fresh[0].id, 'r', now);
  return learning.find((c) => c.due <= now + 20 * 6e4) || null;
}

// Carte FR→EN à créer après une réponse EN→FR, ou null.
export function unlock(card, cards, now = Date.now()) {
  if (card.kind !== 'r' || card.state !== State.Review || card.stability < UNLOCK_DAYS) return null;
  return cards.has(`${card.note}:p`) ? null : newCard(card.note, 'p', dayEnd(now));
}

export function stats(notes, cards, log, now = Date.now()) {
  const ids = new Set(notes.map((n) => n.id));
  let acquired = 0, started = 0;
  for (const c of cards.values()) {
    if (c.kind !== 'r' || !ids.has(c.note)) continue;
    started++;
    if (c.state === State.Review && c.stability >= ACQUIRED_DAYS) acquired++;
  }
  const since = dayStart(now) - 29 * DAY - 36e5; // marge pour le changement d'heure
  const recent = log.filter((l) => l.ts >= since);
  const rev = recent.filter((l) => l.state === State.Review);
  const b = buckets(notes, cards, now);
  return {
    acquired, started, fresh: b.fresh.length,
    due: b.learning.filter((c) => c.due < dayEnd(now)).length + b.reviews.length + b.opened.length,
    success: rev.length ? Math.round(100 * rev.filter((l) => l.rating > 1).length / rev.length) : null,
    days: new Set(recent.map((l) => dayKey(l.ts))).size,
  };
}
