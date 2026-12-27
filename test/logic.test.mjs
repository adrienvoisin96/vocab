import test from 'node:test';
import assert from 'node:assert/strict';
import { answers, check, examples, freqScore } from '../js/text.js';
import { State, buckets, dayEnd, dayStart, grade, preview, newCard, pickNext, stats, unlock } from '../js/schedule.js';

test('saisie', () => {
  const a = answers('<b>to condone</b> sth');
  assert.deepEqual(a, ['condone']);
  assert.equal(check('To condone', a), 'exact');
  assert.equal(check('condonne', a), 'typo');
  assert.equal(check('allow', a), 'wrong');
  assert.equal(check('', a), 'wrong');
  assert.deepEqual(answers('<b>stern /</b><div><b>strict</b></div>'), ['stern', 'strict']);
  assert.equal(check('decentralize', ['decentralise']), 'exact');
  assert.equal(check('color', ['colour']), 'exact');
  assert.deepEqual(answers('to cut to the chase right now'), []);
});
test('fragments refusés', () => {
  assert.deepEqual(answers('to get / be / come<b> to the point</b>'), []);
  assert.deepEqual(answers('<b>his / her foster father</b>'), []);
  assert.deepEqual(answers('<b>a (kick) scooter</b>'), ['scooter', 'kick scooter']);
});
test('fréquence', () => {
  const rank = new Map([['hour', 200], ['scum', 15000]]);
  assert.ok(freqScore('an hour', rank) < freqScore('a scum', rank));
});
const N = (id) => ({ id });
const now = new Date(2026, 5, 10, 12).getTime(), DAY = 864e5;
test('révisions avant nouveaux mots, retard compris', () => {
  const c = { ...newCard('b', 'r', now), state: State.Review, stability: 5, difficulty: 5, reps: 3, due: now - 9 * DAY, last_review: now - 14 * DAY };
  assert.equal(pickNext([N('a'), N('b')], new Map([[c.id, c]]), now).id, 'b:r');
  assert.equal(pickNext([N('a')], new Map(), now).id, 'a:r');
  assert.equal(pickNext([], new Map(), now), null);
});
test('FR→EN débloqué, jamais le même jour', () => {
  let c = newCard('a', 'r', now), t = now; const cards = new Map(); let p = null;
  for (let i = 0; i < 12 && !p; i++) { c = grade(c, 3, t); cards.set(c.id, c); p = unlock(c, cards, t); if (!p) t = c.due; }
  assert.ok(p && c.stability >= 7);
  cards.set(p.id, p);
  assert.equal(pickNext([N('a')], cards, t), null);
  assert.equal(pickNext([N('a')], cards, dayEnd(t) + 36e5).id, 'a:p');
  assert.equal(unlock(c, cards, t), null);
});
test('journée à 4 h', () => {
  assert.equal(dayStart(new Date(2026, 5, 10, 2).getTime()), new Date(2026, 5, 9, 4).getTime());
});
test('stats', () => {
  const c = { ...newCard('a', 'r', now), state: State.Review, stability: 30, due: now + DAY };
  const s = stats([N('a'), N('b')], new Map([[c.id, c]]), [{ ts: now, rating: 1, state: 2 }, { ts: now + 1, rating: 3, state: 2 }], now);
  assert.deepEqual([s.acquired, s.fresh, s.due, s.success, s.days], [1, 1, 0, 50, 1]);
  assert.equal(buckets([N('a')], new Map([[c.id, c]]), now).reviews.length, 0);
});
test('étiquettes régionales ignorées', () => assert.deepEqual(answers('<b>la-di-da</b>&nbsp;🇬🇧&nbsp;especially [informal]'), ['la di da']));
test('exemples séparés', () => assert.deepEqual(examples('he&nbsp;<b>ran</b>\u202f; Q&amp;A ; end'), ['he\u00a0<b>ran</b>', 'Q&amp;A', 'end']));
test('rythme par mot', () => {
  const c = { ...newCard('a', 'r', now), state: State.Review, stability: 20, difficulty: 5, reps: 4, due: now, last_review: now - 20 * DAY };
  const d = (r) => preview(c, now, r)[3] / DAY;
  console.log('jours', [2, 3, 4].map((g) => ['more', 'normal', 'less'].map((r) => Math.round(preview(c, now, r)[g] / DAY))));
  assert.ok(d('more') < 0.7 * d('normal') && d('less') > 1.3 * d('normal'));
  assert.ok(preview(c, now)[2] < preview(c, now)[3]);
  assert.equal(grade(c, 3, now, 'more').stability, grade(c, 3, now).stability);
});
