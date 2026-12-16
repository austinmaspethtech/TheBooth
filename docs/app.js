import { createBooth, isScrimmage, parsePlay } from './booth.js';
import * as espn from './espn.js';
import * as crowd from './audio.js';
import { studio } from './studio.js';
import { drawPlay } from './chalk.js';

// With the Node server, data comes through /api (and Claude can write lines).
// On a static host (GitHub Pages) the browser reads ESPN's feed directly and the built-in booth writes.
let direct = false;
const demo = typeof window !== 'undefined' ? window.BOOTH_DEMO : null; // embedded game, for hosts that block outside data
const api = demo ? {
  games: async () => [demo.listing],
  game: async () => demo.game,
} : {
  games: async (date) => (direct ? espn.listGames(date) : (await fetch(`api/games${date ? '?date=' + date : ''}`)).json()),
  game: async (id) => {
    if (direct) return espn.getGame(id);
    const r = await fetch(`api/game/${id}`);
    if (!r.ok) throw new Error(`feed error ${r.status}`);
    return r.json();
  },
};

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const QTR = ['', '1st', '2nd', '3rd', '4th', 'OT', '2OT'];
const POLL_MS = 7000;

const state = {
  engine: 'builtin',
  game: null,
  booth: null,
  seen: new Set(),
  recent: [], // last booth lines, for Claude's continuity
  queue: [], // lines waiting to be spoken / shown
  mode: null, // 'live' | 'replay'
  paused: false,
  stopped: true,
  skip: false,
  timeouts: {},
  runId: 0,
};

// ---------------- game picker ----------------
const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
function lastSunday() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 7) % 7 || 7));
  return ymd(d);
}

async function loadGames(date) {
  const box = $('#games');
  box.innerHTML = '<p class="muted">Loading the schedule...</p>';
  try {
    const games = await api.games(date);
    if (!Array.isArray(games) || !games.length) {
      box.innerHTML = '<p class="muted">No games that day. Try "Last Sunday".</p>';
      return;
    }
    const order = { in: 0, pre: 1, post: 2 };
    games.sort((a, b) => order[a.state] - order[b.state] || new Date(a.date) - new Date(b.date));
    box.innerHTML = '';
    for (const g of games) {
      const btn = document.createElement('button');
      btn.className = 'game';
      const when = g.state === 'pre' ? new Date(g.date).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : g.detail;
      const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      btn.innerHTML = `
        <div class="when">${g.state === 'in' ? '<span class="live">● LIVE</span>' : esc(when)}</div>
        <div class="row"><img src="${esc(g.away.logo)}" alt=""><span class="nm">${esc(g.away.name)}</span><span class="sc">${g.state === 'pre' ? '' : esc(g.away.score)}</span></div>
        <div class="row"><img src="${esc(g.home.logo)}" alt=""><span class="nm">${esc(g.home.name)}</span><span class="sc">${g.state === 'pre' ? '' : esc(g.home.score)}</span></div>
        <div class="blurb">${g.state === 'in' ? 'Join the broadcast in progress.' : g.state === 'post' ? 'Replay, with Pat and John on the call.' : 'Pat and John take the air at kickoff.'}</div>`;
      btn.onclick = () => startGame(g.id);
      box.appendChild(btn);
    }
  } catch (e) {
    box.innerHTML = `<p class="muted">Couldn't reach the game feed (${e.message}).</p>`;
  }
}

document.querySelectorAll('.chip[data-when]').forEach((b) =>
  b.addEventListener('click', () => loadGames(b.dataset.when === 'last' ? lastSunday() : '')),
);
$('#date').addEventListener('change', (e) => e.target.value && loadGames(e.target.value.replace(/-/g, '')));

// ---------------- the broadcast ----------------
async function fetchGame(id) {
  return api.game(id);
}

async function startGame(id) {
  const run = ++state.runId;
  crowd.startCrowd();
  crowd.setOn($('#crowd-on').checked);
  stopSpeech();
  Object.assign(state, { seen: new Set(), recent: [], queue: [], paused: false, stopped: false, timeouts: {} });
  setPaused(false);
  $('#transcript').innerHTML = '';
  $('#picker').classList.add('hidden');
  $('#broadcast').classList.remove('hidden');
  setStatus('Connecting to the game feed...');

  const game = await fetchGame(id);
  state.game = game;
  state.booth = createBooth(game);
  for (const t of [game.teams.home, game.teams.away]) state.timeouts[t.abbr] = 3;
  paintTeams(game);
  history.replaceState(null, '', `#game=${id}`);
  // Tell the live chat which game room to join.
  window.dispatchEvent(new CustomEvent('booth:game', { detail: { id, away: game.teams.away.abbr, home: game.teams.home.abbr } }));

  const speaker = runSpeaker(run);

  if (game.state === 'pre') {
    setMode('PREGAME');
    setStatus(`Kickoff ${game.detail}. The booth will open when the game starts.`);
    while (run === state.runId) {
      await sleep(30000);
      const g = await fetchGame(id).catch(() => null);
      if (g && g.state !== 'pre') return startGame(id);
    }
    return;
  }

  if (game.state === 'in') {
    state.mode = 'live';
    setMode('LIVE');
    document.body.classList.add('live');
    // Catch up silently so the booth knows the score, timeouts and John's opinions, then call the latest play.
    const plays = game.plays;
    const lastIdx = lastIndex(plays, isScrimmage);
    plays.forEach((p, i) => {
      state.seen.add(p.id);
      if (i < lastIdx) { state.booth.call(p, nextScrimmage(plays, i)); trackTimeouts(p); }
    });
    await say(await linesFor({ intro: true, plays: [] }), null);
    if (lastIdx >= 0) await narrate([plays[lastIdx]], plays);
    setStatus('Live. New plays are called as soon as the feed has them.');
    liveLoop(id, run);
  } else {
    state.mode = 'replay';
    setMode('REPLAY');
    setStatus(`${/final/i.test(game.detail || '') ? game.detail : 'Final'}. Replaying the whole game with commentary.`);
    await say(await linesFor({ intro: true, plays: [] }), null);
    const plays = game.plays;
    for (let i = 0; i < plays.length && run === state.runId; i++) {
      while (state.queue.length > 1 && run === state.runId) await sleep(150); // stay just ahead of the voice
      state.seen.add(plays[i].id);
      await narrate([plays[i]], plays, nextScrimmage(plays, i));
      if (Math.random() < 0.55) await say(state.booth.filler(nextScrimmage(plays, i)), null);
      await sleep(400 / pace());
    }
  }
  await speaker;
}

async function liveLoop(id, run) {
  let quietSince = Date.now(), filled = false;
  while (run === state.runId) {
    await sleep(POLL_MS);
    // Dead air between plays: the booth talks about the game so far.
    if (!state.queue.length && !filled && Date.now() - quietSince > 14000 && !state.paused) {
      const f = state.booth.filler();
      if (f.length) { await say(f, null); filled = true; }
    }
    let g;
    try { g = await fetchGame(id); } catch { setStatus('Feed hiccup, retrying...'); continue; }
    state.game = { ...state.game, state: g.state, detail: g.detail };
    const fresh = g.plays.filter((p) => !state.seen.has(p.id));
    if (fresh.length) {
      quietSince = Date.now(); filled = false;
      fresh.forEach((p) => state.seen.add(p.id));
      await narrate(fresh, g.plays);
      setStatus(`Live. Last update ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}.`);
    }
    if (g.state === 'post') { setMode('FINAL'); setStatus(`Final: ${g.detail}.`); break; }
  }
}

const lastIndex = (arr, f) => { for (let i = arr.length - 1; i >= 0; i--) if (f(arr[i])) return i; return -1; };
function nextScrimmage(plays, i) {
  for (let j = i + 1; j < plays.length; j++) if (isScrimmage(plays[j]) && plays[j].start?.down > 0) return plays[j];
  return undefined;
}

/** Commentary for new plays, then queue it. */
async function narrate(plays, all, next) {
  // Built-in booth always runs so its state (score, timeouts, John's opinions) stays current.
  const builtin = [];
  for (const p of plays) {
    const idx = all.indexOf(p);
    builtin.push(state.booth.call(p, next ?? (idx >= 0 ? nextScrimmage(all, idx) : undefined)));
    trackTimeouts(p);
  }
  let lines = null;
  if (state.engine === 'claude') lines = await claudeFor(plays);
  if (lines) {
    await say(lines, plays[plays.length - 1]);
  } else {
    for (let i = 0; i < plays.length; i++) await say(builtin[i], plays[i]);
  }
}

async function linesFor({ intro }) {
  if (state.engine === 'claude') {
    const l = await claudeFor([], intro);
    if (l) return l;
  }
  return state.booth.intro();
}

async function claudeFor(plays, intro = false) {
  const g = state.game;
  try {
    const r = await fetch('api/commentary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teams: g.teams, venue: g.venue, weather: g.weather, recent: state.recent.slice(-16), plays, intro, timeouts: state.timeouts }),
    });
    if (!r.ok) throw new Error((await r.json()).error);
    return (await r.json()).lines;
  } catch (e) {
    console.warn('Claude booth unavailable, using built-in lines:', e.message);
    state.engine = 'builtin';
    setEngine('built-in (Claude call failed: ' + e.message.slice(0, 60) + ')');
    return null;
  }
}

function trackTimeouts(p) {
  const m = parsePlay(p);
  if (m.kind === 'timeout' && state.timeouts[m.team] != null) state.timeouts[m.team] = Math.max(0, 3 - m.number);
  if (p.period === 3 && !state._half2) { state._half2 = true; Object.keys(state.timeouts).forEach((k) => (state.timeouts[k] = 3)); }
}

/** Put lines on the queue (with the play card first). Resolves when they're queued, not spoken. */
async function say(lines, play) {
  if (play && (lines.length || ['tv', 'endq', 'half'].includes(parsePlay(play).kind))) state.queue.push({ play });
  for (const l of lines) state.queue.push(l);
  for (const l of lines) if (l.text) state.recent.push({ who: l.who, text: l.text });
  state.recent = state.recent.slice(-40);
}

// ---------------- speaker: shows + reads each line in order ----------------
async function runSpeaker(run) {
  while (run === state.runId) {
    if (state.paused || !state.queue.length) { await sleep(120); continue; }
    const item = state.queue.shift();
    if (item.play) { showPlay(item.play); continue; }
    if (item.who === 'PAUSE') { addLine('pause', '', '...'); await sleep((item.ms || 1600) / pace()); continue; }
    const li = addLine(item.who, item.who === 'PAT' ? 'PAT' : 'JOHN', item.text);
    li.classList.add('speaking');
    if (item.callout) li.classList.add('callout');
    document.body.dataset.speaking = item.who;
    document.body.classList.add('speaking');
    crowd.micClick();
    if (item.who === 'JOHN') johnVisuals(item.text);
    await speak(item);
    li.classList.remove('speaking');
    document.body.classList.remove('speaking');
    delete document.body.dataset.speaking;
    await sleep((item.who === 'PAT' ? 250 : 400) / pace());
  }
}

// John on the telestrator: draw on the replay when he says "watch", "look", "see"; BOOM on a boom.
let teleTimer;
function johnVisuals(text) {
  const b = document.body;
  if (/\b(watch|look|see)\b/i.test(text)) {
    b.classList.remove('tele-on'); void b.offsetWidth; b.classList.add('tele-on');
    clearTimeout(teleTimer); teleTimer = setTimeout(() => b.classList.remove('tele-on'), 6000);
  }
  if (/\b(boom|whap|bam)\b/i.test(text)) { b.classList.remove('boom-on'); void b.offsetWidth; b.classList.add('boom-on'); }
}

let breakTimer;
function showPlay(p) {
  // Chalk up the play, and park John's telestrator circle on the spot that mattered.
  const focus = drawPlay(document.getElementById('xo'), p, parsePlay(p));
  const ring = document.getElementById('tele2');
  if (focus && ring) { ring.setAttribute('cx', focus.x); ring.setAttribute('cy', focus.y); }
  // TV timeouts and quarter breaks roll the color bars.
  if (['tv', 'endq', 'half'].includes(parsePlay(p).kind)) {
    document.body.classList.add('on-break');
    clearTimeout(breakTimer);
    breakTimer = setTimeout(() => document.body.classList.remove('on-break'), 4500 / pace());
  }
  // The crowd reacts to the play.
  const big = p.scoring || p.turnover || Math.abs(p.yards || 0) >= 20 || /TOUCHDOWN|INTERCEPT|FUMBLE|sacked/i.test(p.text);
  if (big) crowd.roar(p.scoring || p.turnover ? 1 : 0.6);
  const late = (p.period >= 4 || p.period === 2) && /^[0-2]:/.test(p.clock || '');
  crowd.mood(late || (p.start?.down >= 3) ? 0.8 : 0.3);
  const sbN = document.getElementById('sb-names'), sbS = document.getElementById('sb-score');
  if (sbN && state.game) sbN.textContent = `${state.game.teams.away.abbr} · ${state.game.teams.home.abbr}`;
  if (sbS && p.awayScore != null) sbS.textContent = `${String(p.awayScore).padStart(2, '0')} · ${String(p.homeScore).padStart(2, '0')}`;
  const led = document.getElementById('vcr-led'); if (led && p.clock) led.textContent = p.clock.padStart(5, ' ');
  $('#playtext').textContent = p.text;
  const li = document.createElement('li');
  li.className = 'play';
  li.textContent = `Q${p.period} ${p.clock || ''} · ${p.text}`;
  $('#transcript').appendChild(li);
  // Score bug follows the commentary, not the feed, so it never spoils the call.
  const bug = $('#scorebug');
  if (p.awayScore != null) bug.querySelector('.away .score').textContent = p.awayScore;
  if (p.homeScore != null) bug.querySelector('.home .score').textContent = p.homeScore;
  $('#qtr').textContent = QTR[p.period] || `Q${p.period}`;
  $('#clock').textContent = p.clock || '';
  const s = p.end?.down > 0 ? p.end : p.start;
  $('#dd').textContent = !p.scoring && s?.down > 0 ? `${['', '1st', '2nd', '3rd', '4th'][s.down]} & ${s.distance >= s.yardsToEndzone ? 'Goal' : s.distance}` : '';
  paintTimeouts();
  scrollDown();
}

function addLine(cls, who, text) {
  const li = document.createElement('li');
  li.className = cls;
  li.innerHTML = `<span class="who">${who}</span><span class="txt"></span>`;
  li.querySelector('.txt').textContent = text;
  $('#transcript').appendChild(li);
  scrollDown();
  return li;
}
const scrollDown = () => { const t = $('#transcript'); t.scrollTop = t.scrollHeight; };

function paintTeams(g) {
  const bug = $('#scorebug');
  for (const side of ['away', 'home']) {
    const t = g.teams[side];
    const el = bug.querySelector(`.${side}`);
    el.style.setProperty('--c', t.color);
    el.querySelector('img').src = t.logo || '';
    el.querySelector('.abbr').textContent = t.abbr;
    el.querySelector('.score').textContent = state.mode === 'live' ? t.score : 0;
  }
  paintTimeouts();
}
function paintTimeouts() {
  const g = state.game;
  if (!g) return;
  for (const side of ['away', 'home']) {
    const left = state.timeouts[g.teams[side].abbr] ?? 3;
    $(`#scorebug .${side} .tos`).innerHTML = [0, 1, 2].map((i) => `<i class="${i < left ? '' : 'used'}"></i>`).join('');
  }
}

// ---------------- voices ----------------
const synth = window.speechSynthesis;
let voices = [];
const PAT_PREF = ['Microsoft Davis', 'Microsoft Guy', 'Microsoft Andrew', 'Microsoft Steffan', 'Alex', 'Aaron', 'Daniel', 'Google UK English Male', 'Microsoft Mark'];
const JOHN_PREF = ['Microsoft Roger', 'Microsoft Christopher', 'Microsoft Eric', 'Microsoft Brian', 'Ralph', 'Fred', 'Rocko', 'Eddy', 'Microsoft David', 'Google US English'];

function loadVoices() {
  if (studio.active()) { voices = (synth?.getVoices() || []).filter((v) => v.lang?.startsWith('en')); return; }
  voices = (synth?.getVoices() || []).filter((v) => v.lang?.startsWith('en'));
  for (const [sel, pref, key, fallback] of [['#voice-pat', PAT_PREF, 'voice-pat', 0], ['#voice-john', JOHN_PREF, 'voice-john', 1]]) {
    const el = $(sel);
    el.innerHTML = voices.map((v, i) => `<option value="${i}">${v.name} (${v.lang})</option>`).join('');
    const saved = voices.findIndex((v) => v.name === localStorage.getItem(key));
    const preferred = voices.findIndex((v) => pref.some((p) => v.name.includes(p)));
    el.value = String(saved >= 0 ? saved : preferred >= 0 ? preferred : Math.min(fallback, voices.length - 1));
    el.onchange = () => localStorage.setItem(key, voices[el.value]?.name);
  }
  if ($('#voice-pat').value === $('#voice-john').value && voices.length > 1) $('#voice-john').value = String((Number($('#voice-pat').value) + 1) % voices.length);
}
if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }

function stopSpeech() { try { synth?.cancel(); } catch {} }

/** Speak one line; resolves when done. Long lines are split into sentences (Chrome cuts off long utterances). */
async function speak(line) {
  const words = line.text.split(/\s+/).length;
  // Studio voices: fetch audio (already prefetched, usually) and play it through the 80s booth mic.
  if ($('#voice-on').checked && studio.active()) {
    try {
      prefetchNext();
      const buf = await studio.audio(line);
      if (state.skip) { state.skip = false; return; }
      const run = state.runId;
      await crowd.playVoice(buf.slice(0), line.who, Math.min(1.25, Math.max(0.9, pace())));
      if (state.runId !== run) return;
      state.skip = false;
      updateStudioNote();
      return;
    } catch (e) {
      console.warn('Studio voice failed, using browser voice:', e.message);
      setStudioNote(`${studio.active()?.label || 'Studio'} voice failed (${e.message}). Using browser voices for this line.`);
    }
  }
  if (!$('#voice-on').checked || !synth || !voices.length) {
    await sleep((900 + words * 260) / pace());
    return;
  }
  const isPat = line.who === 'PAT';
  const voice = voices[Number($(isPat ? '#voice-pat' : '#voice-john').value)];
  const parts = line.text.match(/[^.!?]+[.!?]*(\s|$)/g) || [line.text];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (state.skip) break;
    const run = state.runId;
    let cut = false;
    await new Promise((resolve) => {
      const check = setInterval(() => { if (state.paused || state.runId !== run) { cut = true; clearInterval(check); resolve(); } }, 100);
      const done = () => { clearInterval(check); resolve(); };
      const u = new SpeechSynthesisUtterance(part.trim());
      u.voice = voice;
      // Pat: low, unhurried baritone. John: quicker, a bit higher, punchier.
      u.rate = (isPat ? 0.88 : 1.14) * Math.min(1.6, Math.max(0.8, pace()));
      u.pitch = isPat ? 0.62 : 0.92;
      u.onend = u.onerror = done;
      setTimeout(done, 2500 + part.length * 120); // never hang if the browser drops an event
      synth.speak(u);
    });
    if (state.runId !== run) return;
    if (cut) { // paused mid-sentence: wait, then say that sentence again
      while (state.paused && state.runId === run) await sleep(150);
      if (state.runId !== run) return;
      i--;
    }
  }
  state.skip = false;
}

// Fetch the next couple of lines' audio while the current one plays.
function prefetchNext() {
  let n = 0;
  for (const item of state.queue) {
    if (item.text && (item.who === 'PAT' || item.who === 'JOHN')) { studio.audio(item)?.catch(() => {}); if (++n >= 2) break; }
  }
}

// ---------------- studio voice settings ----------------
function setStudioNote(t) { $('#studio-note').textContent = t; }
function updateStudioNote() {
  const p = studio.active();
  setStudioNote(p ? `${p.label} voices through the booth mic · ${studio.chars.toLocaleString()} characters this session` : 'Tip: Microsoft Edge has the most natural browser voices.');
}
let browserVoiceOptions = '';
async function loadStudio() {
  const prov = studio.provider();
  document.body.dataset.studio = prov;
  $('#studio-provider').value = prov;
  for (const id of ['az-key', 'az-region', 'el-key']) $('#' + id).value = studio.get(id);
  if (!browserVoiceOptions) browserVoiceOptions = [$('#voice-pat').innerHTML, $('#voice-john').innerHTML];
  const p = studio.active();
  if (!p) {
    if (prov) setStudioNote('Paste your key and press Connect.');
    else { loadVoices(); updateStudioNote(); }
    return;
  }
  try {
    setStudioNote(`Connecting to ${p.label}...`);
    const list = await p.voices();
    const opts = list.map((v) => `<option value="${v.id.replace(/"/g, '')}">${v.name.replace(/</g, '&lt;')}</option>`).join('');
    for (const who of ['PAT', 'JOHN']) {
      const el = $(who === 'PAT' ? '#voice-pat' : '#voice-john');
      el.innerHTML = opts;
      el.value = studio.get(studio.voiceKey(who));
      el.onchange = () => { studio.set(studio.voiceKey(who), el.value); };
    }
    updateStudioNote();
  } catch (e) {
    setStudioNote(e.message.includes('Failed to fetch') ? `Couldn't reach ${p.label}. Check the region and key.` : e.message);
  }
}
$('#studio-provider').onchange = (e) => { studio.setProvider(e.target.value); loadStudio(); };
$('#studio-connect').onclick = () => {
  for (const id of ['az-key', 'az-region', 'el-key']) studio.set(id, id === 'az-region' ? $('#' + id).value.trim().toLowerCase() : $('#' + id).value.trim());
  crowd.startCrowd();
  loadStudio();
};

// ---------------- hard stop ----------------
// Chrome's speechSynthesis.pause() is unreliable, so pausing cancels speech and re-speaks the
// interrupted sentence on resume. Leaving the page stops everything.
function silenceNow() {
  try { synth?.cancel(); } catch {}
  crowd.stopVoice();
  crowd.pauseAll(true);
}
function setPaused(p) {
  state.paused = p;
  $('#btn-pause').textContent = p ? '▶ Play' : '❚❚ Pause';
  if (p) silenceNow(); else crowd.pauseAll(false);
}
function stopBroadcast() {
  state.runId++;
  state.queue = [];
  state.paused = false;
  silenceNow();
  document.body.classList.remove('live', 'speaking', 'tele-on', 'boom-on', 'on-break');
}
document.addEventListener('visibilitychange', () => { if (document.hidden && !state.stopped && !state.paused) setPaused(true); });
addEventListener('pagehide', stopBroadcast);
addEventListener('beforeunload', stopBroadcast);

// ---------------- controls ----------------
const pace = () => Number($('#pace').value) || 1;
function setStatus(t) { $('#status').textContent = t; }
function setMode(m) { const b = $('#mode-badge'); b.textContent = m; b.classList.toggle('live', m === 'LIVE'); }
function setEngine(label) { $('#engine').textContent = `Booth writer: ${label}`; }

$('#btn-pause').onclick = () => setPaused(!state.paused);
$('#btn-skip').onclick = () => { state.skip = true; stopSpeech(); crowd.stopVoice(); };
$('#crowd-on').onchange = (e) => crowd.setOn(e.target.checked);
$('#btn-voices').onclick = () => $('#voices').classList.toggle('hidden');
$('#btn-test-voices').onclick = async () => {
  crowd.startCrowd();
  await speak({ who: 'PAT', text: 'Third and four. Clock running.' });
  await speak({ who: 'JOHN', text: 'Now watch the left guard here. Boom! He just keeps him going.' });
};
$('#btn-back').onclick = () => {
  window.dispatchEvent(new CustomEvent('booth:game', { detail: null }));
  stopBroadcast();
  state.stopped = true;
  history.replaceState(null, '', '#');
  $('#broadcast').classList.add('hidden');
  $('#picker').classList.remove('hidden');
};

// Hide team logos that can't load (some hosts block outside images).
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true);

// Live chat "Ask Pat" callouts: approved viewer notes join the queue, so Pat reads them in his own voice
// right after the line he's on. (docs/chat.js sends these; the lines come pre-written by the callout server.)
window.addEventListener('booth:callout', (e) => {
  if (state.stopped || $('#broadcast').classList.contains('hidden')) return;
  for (const l of e.detail?.lines || []) if (l.text) state.queue.push({ who: 'PAT', text: l.text, callout: true });
});

// ---------------- boot ----------------
(async () => {
  try {
    state.engine = (await (await fetch('api/config')).json()).engine;
  } catch {
    direct = true; // no server here: static hosting
  }
  if (demo) {
    document.querySelector('.picker-controls')?.classList.add('hidden');
    document.querySelector('.picker-head h2').textContent = 'Demo: a replay of a real game';
  }
  setEngine(state.engine === 'claude' ? 'Claude' : 'built-in');
  loadStudio();
  const m = location.hash.match(/game=(\d+)/);
  loadGames('');
  if (m) {
    // Browsers only allow speech after a click, so ask for one.
    const go = confirmStart(m[1]);
    if (go) startGame(m[1]);
  }
})();

function confirmStart(id) {
  const box = $('#games');
  const b = document.createElement('button');
  b.className = 'chip';
  b.textContent = 'Resume the last game';
  b.onclick = () => startGame(id);
  box.before(b);
  return false;
}
