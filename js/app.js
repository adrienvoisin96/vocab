import * as db from './db.js';
import { importApkg } from './importer.js';
import { check, examples, plain } from './text.js';
import { Rating, State, buckets, dayKey, grade, pickNext, preview, stats, unlock } from './schedule.js';

const root = document.getElementById('app');
const DEFAULTS = { minutes: 10, autoplay: true, four: false };
let notes = [], byId = new Map(), known = new Set(), rhythm = {}, cards = new Map(), log = [], settings = { ...DEFAULTS };
let today = { day: '', secs: 0 }, lastBackup = 0;
let session = null;

// h('p.mut', {props}, ...enfants)
function h(sel, props = {}, ...kids) {
  const [tag, ...cls] = sel.split('.');
  const el = document.createElement(tag);
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) k.startsWith('aria-') ? el.setAttribute(k, v) : (el[k] = v);
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const show = (...els) => {
  root.className = ''; root.replaceChildren(...els.flat().filter(Boolean)); window.scrollTo(0, 0);
  // Le lecteur d'écran repart du début du nouvel écran.
  const t = root.querySelector('h1, .q');
  if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
};
const ICONS = {
  cards: '<rect x="3" y="7" width="13" height="14" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v12"/>', chart: '<path d="M5 20v-6M12 20V4M19 20v-9"/>',
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>', undo: '<path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10"/>', check: '<path d="M5 13l4 4L19 7"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6"/>',
};
const icon = (n) => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`; return t.content.firstChild; };
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  clearTimeout(toastTimer); t.textContent = msg;
  if (msg) toastTimer = setTimeout(() => { t.textContent = ''; }, Math.max(3500, msg.length * 70));
}
const ask = (text, yes) => new Promise((res) => {
  const d = h('dialog', {}, h('p', {}, text), h('div.col', {}, btn(yes, () => d.close('y'), '.main'), btn('Annuler', () => d.close(), '.link')));
  d.onclose = () => { d.remove(); res(d.returnValue === 'y'); };
  document.body.append(d); d.showModal();
});
const btn = (label, onclick, cls = '') => h('button' + cls, { type: 'button', onclick }, label);
const rich = (sel, html) => h(sel, { innerHTML: html }); // html déjà nettoyé à l'import
const active = () => notes.filter((n) => !known.has(n.id));

async function load() {
  notes = (await db.all('notes')).sort((a, b) => a.score - b.score || (a.id < b.id ? -1 : 1));
  byId = new Map(notes.map((n) => [n.id, n]));
  cards = new Map((await db.all('cards')).map((c) => [c.id, c]));
  log = await db.all('log');
  known = new Set(await db.kv('known', []));
  rhythm = await db.kv('rhythm', {});
  settings = { ...DEFAULTS, ...await db.kv('settings', {}) };
  today = await db.kv('today', today);
  lastBackup = await db.kv('lastBackup', 0);
  rollDay();
}
function rollDay() { if (today.day !== dayKey()) today = { day: dayKey(), secs: 0 }; }

/* ---------- Onglets ---------- */
const TABS = [['cards', 'Réviser', () => home()], ['chart', 'Progrès', () => progressView()], ['gear', 'Réglages', () => settingsView()]];
function tabbed(current, ...els) {
  show(...els, h('nav.tabs', { 'aria-label': 'Navigation' }, TABS.map(([ic, name, go]) => {
    const b = h('button', { type: 'button', onclick: go }, icon(ic), name);
    if (name === current) b.setAttribute('aria-current', 'page');
    return b;
  })));
  root.className = 'tabbed';
}
const practiced = () => new Set(log.map((l) => dayKey(l.ts)));
const daysBack = (n) => Array.from({ length: n }, (_, i) => { const d = new Date(); if (d.getHours() < 4) d.setDate(d.getDate() - 1); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (n - 1 - i)); return d; });
const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;

function wordsBar(s) {
  const learning = s.started - s.acquired, total = s.started + s.fresh || 1;
  const line = (c, k, v) => h('div.' + c, {}, h('dt', {}, k), h('dd', {}, String(v)));
  return h('section', {}, h('h2', {}, 'Tes mots'),
    h('div.stack', { 'aria-hidden': 'true' }, h('i.a', { style: `width:${100 * s.acquired / total}%` }), h('i.b', { style: `width:${100 * learning / total}%` })),
    h('dl.key', {}, line('a', 'Acquis', s.acquired), line('b', 'En cours', learning), line('c', 'À découvrir', s.fresh)));
}

function home(msg = '') {
  stopSession(); rollDay(); toast(msg);
  if (!notes.length) {
    // navigator.standalone n'existe que sur iOS ; false = ouvert dans Safari, pas depuis l'icône.
    const inSafari = navigator.standalone === false;
    return show(h('h1', {}, 'Apprends ton vocabulaire, 10 minutes par jour'),
      inSafari && h('div.note', {}, h('h2', {}, "D'abord, installe l'app"), h('ol', {}, h('li', {}, 'Touche Partager dans Safari.'), h('li', {}, "Choisis « Sur l'écran d'accueil »."), h('li', {}, "Ouvre l'app depuis sa nouvelle icône.")),
        h('p.mut', {}, "Sinon, les cartes importées ici n'apparaîtront pas dans l'app installée.")),
      h('p', {}, "Choisis ton paquet Anki (.apkg) dans Fichiers. Tes cartes et ta progression restent sur cet appareil."),
      h('div.col', {}, importButton(inSafari ? '' : '.main'), restoreButton()));
  }
  const s = stats(active(), cards, log);
  const left = Math.max(0, settings.minutes * 60 - today.secs);
  const since = log.filter((l) => l.ts > lastBackup);
  const nothing = !s.due && !s.fresh;
  const plan = nothing ? 'Rien à réviser pour le moment.' : s.due ? plural(s.due, 'révision') + (left && s.fresh ? ', puis de nouveaux mots' : '') : 'De nouveaux mots à découvrir';
  const done = practiced();
  tabbed('Réviser', h('h1', {}, left ? "Aujourd'hui" : "C'est fait pour aujourd'hui"),
    h('section.hero', {}, h('strong', {}, left ? `${Math.ceil(left / 60)} min` : `${Math.round(today.secs / 60)} min`), h('p', {}, left ? plan : `de révision. ${plan}`),
      !nothing && btn(left ? (today.secs ? 'Reprendre' : 'Commencer') : 'Continuer 5 min', () => start(left || 300))),
    since.length > 0 && Date.now() - since[0].ts > 7 * 864e5 && h('div.note', {}, h('p', {}, `${plural(since.length, 'réponse')} sans sauvegarde depuis plus d'une semaine. Si l'app est supprimée, elles seront perdues.`), btn('Sauvegarder', backup)),
    h('section', {}, h('h2', {}, '7 derniers jours'), h('div.week', {}, daysBack(7).map((d, i) => {
      const on = done.has(dayKey(+d)), name = d.toLocaleDateString('fr', { weekday: 'short' }).replace('.', '');
      return h('div', { role: 'img', 'aria-label': `${d.toLocaleDateString('fr', { weekday: 'long' })} : ${on ? 'révisé' : 'pas de révision'}` }, h('i' + (on ? '.on' : ''), {}, on && icon('check')), i === 6 ? h('b', {}, name) : name);
    }))),
    wordsBar(s));
}
function progressView() {
  const s = stats(active(), cards, log), done = practiced(), days = daysBack(30);
  tabbed('Progrès', h('h1', {}, 'Progrès'), wordsBar(s),
    h('p.mut', {}, "Un mot est acquis quand tu devrais t'en souvenir encore trois semaines plus tard."),
    h('section', {}, h('h2', {}, `${plural(s.days, 'jour')} de révision sur 30`), h('div.month', { 'aria-hidden': 'true' }, days.map((d) => h('i' + (done.has(dayKey(+d)) ? '.on' : ''))))),
    h('section', {}, h('h2', {}, s.success === null ? 'Réussite' : `${s.success} % de réussite`),
      h('p.mut', {}, s.success === null ? 'Disponible après tes premières vraies révisions.' : "Sur les révisions des 30 derniers jours. L'app vise environ 90 %.")));
}

function importButton(cls = '') {
  // Pas d'attribut accept : iOS grise les extensions qu'il ne connaît pas.
  const input = h('input', { type: 'file', onchange: async () => {
    const f = input.files[0];
    if (!f) return;
    const status = h('p', { role: 'status' }, 'Préparation…'), fill = h('i', { style: 'width:0' });
    show(h('h1', {}, 'Import en cours'), h('div.bar', { style: 'flex:none' }, fill), status, h('p.mut', {}, "Garde l'app ouverte jusqu'à la fin."));
    try {
      const r = await importApkg(f, (t, part = 0) => { status.textContent = t; fill.style.width = `${100 * part}%`; });
      navigator.storage?.persist?.().catch(() => {});
      await load();
      home(`${r.notes} mots importés.` + (r.skipped ? ` ${r.skipped} notes incomplètes ignorées.` : '') + (r.missing ? ` ${r.missing} médias absents du paquet.` : ''));
    } catch (e) { console.error(e); home(e.name === 'QuotaExceededError' ? 'Espace insuffisant sur cet appareil.' : e.message); }
  } });
  return h('label.file' + cls, {}, 'Importer un paquet .apkg', input);
}

/* ---------- Sauvegarde ---------- */
async function backup() {
  const data = { app: 'vocab', version: 1, date: new Date().toISOString(), cards: [...cards.values()], log, known: [...known], rhythm, settings, today };
  const name = `vocab-${dayKey()}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {
      const a = h('a', { href: URL.createObjectURL(file), download: name });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
    }
    lastBackup = Date.now();
    await db.setKv('lastBackup', lastBackup);
    home('Sauvegarde créée.');
  } catch (e) { home(e.name === 'AbortError' ? 'Sauvegarde annulée.' : 'Sauvegarde impossible : ' + e.message); }
}
function restoreButton() {
  const input = h('input', { type: 'file', onchange: async () => {
    try {
      const d = JSON.parse(await input.files[0].text());
      if (d.app !== 'vocab' || d.version !== 1 || ![d.cards, d.log, d.known].every(Array.isArray)) throw 0;
      if (cards.size && !await ask(`Remplacer ta progression actuelle par celle du ${new Date(d.date).toLocaleDateString('fr')} ?`, 'Remplacer')) return;
      await db.write({ cards: d.cards, log: d.log, kv: [{ k: 'known', v: d.known }, { k: 'rhythm', v: d.rhythm ?? {} }, { k: 'settings', v: d.settings }, { k: 'today', v: d.today }, { k: 'lastBackup', v: Date.now() }] }, {}, ['cards', 'log']);
      await load();
      home(notes.length ? 'Progression restaurée.' : 'Progression restaurée. Importe maintenant ton paquet .apkg.');
    } catch { home("Ce fichier n'est pas une sauvegarde valide."); }
  } });
  return h('label.file', {}, 'Restaurer une sauvegarde', input);
}

function settingsView() {
  const save = () => db.setKv('settings', settings);
  const toggle = (label, k) => h('label.row.set', {}, label, h('input', { type: 'checkbox', checked: settings[k], onchange: (e) => { settings[k] = e.target.checked; save(); } }));
  tabbed('Réglages', h('h1', {}, 'Réglages'),
    h('section', {}, h('h2', {}, 'Révision'),
      h('label.row.set', {}, 'Minutes par jour', h('input', { type: 'number', inputMode: 'numeric', min: 1, max: 120, value: settings.minutes, onchange: (e) => {
        settings.minutes = Math.min(120, Math.max(1, Math.round(+e.target.value) || 10)); e.target.value = settings.minutes; save(); } })),
      toggle("Lire l'anglais automatiquement", 'autoplay'), toggle('Ajouter le bouton « Facile »', 'four')),
    h('section.col', {}, h('h2', {}, 'Données'), btn('Sauvegarder ma progression', backup), restoreButton(), importButton(),
      known.size > 0 && btn(`Réintégrer ${plural(known.size, 'mot écarté', 'mots écartés')}`, async () => {
        if (!await ask('Remettre tous les mots « déjà connus » dans tes révisions ?', 'Réintégrer')) return;
        known.clear(); await db.setKv('known', []); settingsView(); toast('Mots réintégrés.'); })),
    h('p.mut', {}, 'Fréquences : wordfreq (CC BY-SA 4.0). Répétition espacée : ts-fsrs (MIT). Lecture du paquet : sql.js (MIT).'));
}

/* ---------- Audio et images ---------- */
const player = new Audio();
let media = { urls: [], aud: [], img: [] }, playToken = 0;
const MIME = { ogg: 'audio/ogg', mp3: 'audio/mpeg', svg: 'image/svg+xml', jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif' };
function freeMedia() { playToken++; player.pause(); window.speechSynthesis?.cancel(); media.urls.forEach((u) => URL.revokeObjectURL(u)); media = { urls: [], aud: [], img: [] }; }
async function loadMedia(note) {
  const m = { urls: [], aud: [], img: [] };
  for (const k of ['aud', 'img']) for (const name of note[k]) {
    const r = await db.get('media', name).catch(() => null);
    if (!r) continue;
    const u = URL.createObjectURL(new Blob([r.data], { type: MIME[name.split('.').pop().toLowerCase()] || '' }));
    m.urls.push(u); m[k].push(u);
  }
  return m;
}
function speak(note) {
  if (!window.speechSynthesis) return;
  const text = plain(note.en).replace(/\[[^\]]*\]|[🇬🇧🇺🇸]/gu, ' ').replace(/\bsth\b/g, 'something').replace(/\bsby\b/g, 'somebody').replace(/\//g, ', ');
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; speechSynthesis.cancel(); speechSynthesis.speak(u);
}
async function play(note) {
  const token = ++playToken;
  if (!media.aud.length) return speak(note);
  for (const src of media.aud) {
    try {
      player.src = src;
      await player.play();
      await new Promise((r) => { player.onended = player.onerror = player.onpause = r; });
    } catch (e) {
      // Lecture auto bloquée : le bouton reste disponible. Format illisible : voix de l'appareil.
      if (token === playToken && e.name === 'NotSupportedError') speak(note);
      return;
    }
    if (token !== playToken) return;
  }
}

/* ---------- Session ---------- */
function start(secs) {
  toast('');
  session = { missed: new Map(), ok: 0, left: secs, total: secs, last: null, undo: null, seen: 0, cardSecs: 0, busy: false };
  session.timer = setInterval(() => {
    // Le temps ne compte que si l'app est visible, et au plus 60 s par carte.
    if (document.hidden || session.cardSecs >= 60) return;
    rollDay();
    session.cardSecs++; session.left--; today.secs++;
    if (today.secs % 5 === 0) db.setKv('today', today);
    const bar = document.querySelector('.bar i');
    const lab = document.querySelector('.head span');
    if (lab) lab.textContent = leftLabel();
    if (bar) bar.style.width = `${Math.min(100, 100 * (1 - session.left / session.total))}%`;
  }, 1000);
  next();
}
function stopSession() {
  if (!session) return;
  clearInterval(session.timer); session = null; freeMedia(); db.setKv('today', today);
}

async function next(force = null) {
  freeMedia();
  const s = session;
  if (!force && s.left <= 0) return finish(true);
  const card = force || pickNext(active(), cards, Date.now(), s.last);
  if (!card) return finish(false);
  s.cardSecs = 0; s.busy = false;
  const note = byId.get(card.note), m = await loadMedia(note);
  if (session !== s) return m.urls.forEach((u) => URL.revokeObjectURL(u));
  media = m;
  question(card, note);
}
function finish(timeUp) {
  const { seen, ok, missed } = session;
  stopSession();
  const b = buckets(active(), cards);
  show(h('h1', {}, timeUp ? 'Session terminée' : 'Tu es à jour'),
    seen > 0 && h('section.hero', {}, h('strong', {}, `${ok} sur ${seen}`), h('p', {}, seen > 1 ? 'réponses justes' : 'réponse juste')),
    timeUp && b.reviews.length > 0 && h('p', {}, `Il reste ${plural(b.reviews.length, 'révision')} : elles passeront en premier la prochaine fois.`),
    missed.size > 0 && h('section', {}, h('h2', {}, 'À retravailler'), h('ul.missed', {}, [...missed.values()].slice(0, 8).map((n) => h('li', {}, rich('div', n.en), rich('div.mut', n.fr))))),
    h('div', { style: 'flex:1' }),
    h('div.col.foot', {}, btn('Terminer', () => home(), '.main'), timeUp && btn('Continuer 5 min', () => start(300), '.link')));
}

const leftLabel = () => (session.left > 60 ? `${Math.ceil(session.left / 60)} min` : session.left > 0 ? '< 1 min' : 'Dernière carte');
const top = () => h('div.row.head', {}, h('button.link', { type: 'button', 'aria-label': 'Quitter la session', onclick: () => home() }, icon('close')),
  h('div.bar', { 'aria-hidden': 'true' }, h('i', { style: `width:${Math.min(100, 100 * (1 - session.left / session.total))}%` })), h('span', {}, leftLabel()),
  session.undo && h('button.link', { type: 'button', 'aria-label': 'Annuler la dernière réponse', onclick: undo }, icon('undo'), 'Annuler'));
// Bloc d'une langue : bleu pour l'anglais, jaune pour le français.
function word(note, lang, ...extra) {
  const html = note[lang], q = rich('div.q' + (plain(html).length > 60 ? '.long' : ''), html);
  q.lang = lang;
  const listen = lang === 'en' && h('button.pill', { type: 'button', onclick: (e) => { e.stopPropagation(); play(note); } }, icon('sound'), 'Écouter');
  return h('section.word.' + lang, {}, h('div.tag', {}, lang === 'en' ? 'Anglais' : 'Français'), q, lang === 'en' && note.ipa && rich('div.ipa', note.ipa), listen, ...extra);
}

function question(card, note) {
  const skip = btn('Je connais déjà ce mot', () => markKnown(card), '.link');
  const reveal = () => { answer(card, note, null); if (card.kind === 'p' && settings.autoplay) play(note); };
  if (card.kind === 'r') {
    const w = word(note, 'en');
    w.querySelector('.tag').textContent = card.state === State.New ? 'Nouveau mot · Que veut-il dire ?' : 'Que veut dire ce mot ?';
    show(top(), h('div.deck.ask', { onclick: reveal }, w), h('div.col.foot', {}, btn('Voir la réponse', reveal, '.main'), skip));
    if (settings.autoplay) play(note);
    return;
  }
  const hint = note.hint && h('button.pill', { type: 'button', onclick: (e) => { e.stopPropagation(); e.currentTarget.replaceWith(rich('div', note.hint)); } }, 'Indice');
  const w = word(note, 'fr', hint);
  w.querySelector('.tag').textContent = 'Comment le dit-on en anglais ?';
  if (!note.ans.length) {
    show(top(), h('div.deck.ask', { onclick: reveal }, w), h('div.col.foot', {}, btn('Voir la réponse', reveal, '.main'), skip));
    return;
  }
  const input = h('input', { type: 'text', placeholder: 'Ta réponse en anglais', autocapitalize: 'off', autocomplete: 'off', spellcheck: false, enterKeyHint: 'done', lang: 'en', 'aria-label': 'Ta réponse en anglais' });
  input.setAttribute('autocorrect', 'off');
  const submit = (text) => { input.blur(); answer(card, note, { text, result: check(text, note.ans) }); if (settings.autoplay) play(note); };
  const go = h('button.main', { type: 'submit' }, 'Je ne sais pas');
  input.oninput = () => { go.textContent = input.value.trim() ? 'Vérifier' : 'Je ne sais pas'; };
  show(top(), h('form.deck', { onsubmit: (e) => { e.preventDefault(); submit(input.value.trim()); } }, w, input, go), h('div.col.foot', {}, skip));
  input.focus({ preventScroll: true });
}

function interval(ms) {
  const m = ms / 6e4;
  if (m < 60) return `${Math.max(1, Math.round(m))} min`;
  if (m < 1440) return `${Math.round(m / 60)} h`;
  const d = Math.round(m / 1440);
  return d < 60 ? `${d} j` : `${Math.round(d / 30)} mois`;
}

function answer(card, note, typed) {
  const isR = card.kind === 'r';
  let verdict = null, buttons, deck;
  const delays = []; // mis à jour quand le rythme du mot change
  const refresh = () => { const p = preview(card, Date.now(), rhythm[note.id]); for (const [el, r] of delays) el.textContent = `dans ${interval(p[r])}`; };
  const g = (label, r, cls = '') => { const el = h('small'); delays.push([el, r]); return h('button' + cls, { type: 'button', onclick: () => rate(card, r) }, label, el); };
  if (typed) {
    const { text, result } = typed;
    const wrong = result !== 'exact';
    verdict = h('p.verdict.' + (wrong ? 'bad' : 'ok'), { role: 'status' }, icon(wrong ? 'close' : 'check'),
      h('span', {}, result === 'exact' ? 'Juste' : result === 'typo' ? `Faute d'orthographe : « ${text} »` : text ? `Pas tout à fait. Ta réponse : « ${text} »` : 'Voici la réponse'));
    buttons = wrong
      ? [btn('Continuer', () => rate(card, Rating.Again), '.main'), text && result === 'wrong' && btn("J'avais bon quand même", () => rate(card, Rating.Good), '.link')]
      : [h('div.grades', {}, g('Pas sûr', 2), g('Je savais', 3, '.yes'), settings.four && g('Facile', 4))];
  } else buttons = [h('div.grades', {}, settings.four
    ? [g('À revoir', 1, '.no'), g('Pas sûr', 2), g('Je savais', 3, '.yes'), g('Facile', 4)] : [g('À revoir', 1, '.no'), g('Pas sûr', 2), g('Je savais', 3, '.yes')])];
  const list = note.ex ? examples(note.ex) : [];
  const ex = list.length > 0 && h('div.ex', { lang: 'en' }, rich('div', list[0]));
  const rest = (list.length > 1 || note.more) && btn(list.length > 1 ? `Voir ${plural(list.length - 1, 'autre exemple', 'autres exemples')}` : 'Voir la note', (e) => {
    e.currentTarget.replaceWith(h('div.ex', {}, list.slice(1).map((x) => rich('div', x)), note.more && rich('div.mut', note.more))); }, '.link');
  deck = h('div.deck', {}, word(note, isR ? 'en' : 'fr'), verdict, word(note, isR ? 'fr' : 'en'),
    ex, rest, rhythmControl(note, refresh), media.img.length > 0 && h('div.imgs', {}, media.img.map((src) => h('img', { src, alt: '' }))));
  refresh();
  show(top(), deck, h('div.col.foot', {}, buttons));
  // Question très longue : repliée, pour que la réponse reste visible.
  const q = deck.querySelector('.q');
  if (q.scrollHeight > innerHeight * 0.3) {
    q.classList.add('cut');
    const more = h('button.pill', { type: 'button', onclick: (e) => { e.stopPropagation(); q.classList.remove('cut'); more.remove(); } }, 'Tout afficher');
    q.after(more);
  }
  if (!typed) swipe(deck, (dir) => rate(card, dir > 0 ? Rating.Good : Rating.Again));
}
// Réglage durable, propre à ce mot et valable dans les deux sens.
function rhythmControl(note, onchange) {
  const choices = [['more', 'Plus souvent'], ['normal', 'Normal'], ['less', 'Moins souvent']];
  const mark = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(choices[i][0] === (rhythm[note.id] ?? 'normal'))));
  const buttons = choices.map(([k, label]) => btn(label, async () => {
    const next = { ...rhythm };
    if (k === 'normal') delete next[note.id]; else next[note.id] = k;
    if (!await commit({ kv: [{ k: 'rhythm', v: next }] })) return;
    rhythm = next; mark(); onchange();
  }));
  mark();
  return h('section.rhythm', { role: 'group', 'aria-label': 'Rythme de ce mot' }, h('div.mut', {}, 'Revoir ce mot'), h('div.seg', {}, buttons));
}
// Glisser à droite = su, à gauche = à revoir. Raccourci seulement : les boutons font la même chose.
function swipe(el, done) {
  let x = 0, y = 0, dx = 0, id = null;
  el.style.touchAction = 'pan-y';
  el.onpointerdown = (e) => { if (!e.target.closest('button') && e.clientX > 24) { id = e.pointerId; x = e.clientX; y = e.clientY; dx = 0; el.classList.remove('back'); } };
  el.onpointermove = (e) => {
    if (e.pointerId !== id) return;
    dx = e.clientX - x;
    if (Math.abs(dx) < 12 || Math.abs(e.clientY - y) > Math.abs(dx)) return;
    el.setPointerCapture(id); el.style.animation = 'none'; el.style.transform = `translateX(${dx}px)`;
  };
  const end = (ok) => (e) => {
    if (e.pointerId !== id) return;
    id = null; el.classList.add('back'); el.style.transform = '';
    if (ok && Math.abs(dx) > 100 && Math.abs(e.clientY - y) < Math.abs(dx)) done(dx);
  };
  el.onpointerup = end(true); el.onpointercancel = end(false);
}

async function commit(puts, dels = {}) {
  try { await db.write(puts, dels); return true; } catch (e) {
    console.error(e); home("Réponse non enregistrée : " + (e?.message || 'erreur de stockage')); return false;
  }
}
async function rate(card, rating) {
  if (session.busy) return;
  session.busy = true;
  const before = cards.get(card.id) ?? null;
  const after = grade(card, rating, Date.now(), rhythm[card.note]), extra = unlock(after, cards);
  const ts = Math.max(Date.now(), (log.at(-1)?.ts ?? 0) + 1);
  const entry = { ts, card: card.id, rating, state: card.state };
  if (!await commit({ cards: [after, extra].filter(Boolean), log: [entry] })) return;
  cards.set(after.id, after); if (extra) cards.set(extra.id, extra);
  log.push(entry);
  if (!session) return;
  session.undo = { card, before, extra: extra?.id, ts }; session.last = card.id; session.seen++;
  if (rating > 1) session.ok++; else session.missed.set(card.note, byId.get(card.note));
  next();
}
async function markKnown(card) {
  if (session.busy) return;
  session.busy = true;
  known.add(card.note);
  if (!await commit({ kv: [{ k: 'known', v: [...known] }] })) { known.delete(card.note); return; }
  if (!session) return;
  session.undo = { card, known: card.note }; toast('Mot écarté de tes révisions.'); next();
}
async function undo() {
  const u = session.undo;
  if (!u || session.busy) return;
  session.busy = true;
  if (u.known) {
    known.delete(u.known);
    if (!await commit({ kv: [{ k: 'known', v: [...known] }] })) return;
  } else {
    const gone = [u.before ? null : u.card.id, u.extra].filter(Boolean);
    if (!await commit(u.before ? { cards: [u.before] } : {}, { cards: gone, log: [u.ts] })) return;
    gone.forEach((id) => cards.delete(id));
    if (u.before) cards.set(u.before.id, u.before);
    const e = log.find((l) => l.ts === u.ts);
    if (e.rating > 1) session.ok--; else if (!log.some((l) => l.ts > u.ts - 36e5 && l.ts < u.ts && l.rating === 1 && l.card === e.card)) session.missed.delete(u.card.note);
    log = log.filter((l) => l.ts !== u.ts); session.seen--;
  }
  if (!session) return;
  session.undo = null; toast(''); next(u.card);
}

document.addEventListener('visibilitychange', () => { if (document.hidden && session) db.setKv('today', today); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
load().then(() => home()).catch((e) => show(h('h1', {}, 'Erreur'), h('p.bad', {}, 'Stockage inaccessible : ' + (e?.message || e))));
