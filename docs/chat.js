// Live chat beside the broadcast ("The Stands"), sign-in and profiles, and "Ask Pat" callouts.
//
// Two ways to run:
// - Connected: Supabase does sign-in, the chat rooms, profile pictures and the callout server.
//   Fill in chat-config.js to turn it on (see CHAT-SETUP.md).
// - Practice mode (no config): everything works, but chat stays in this browser (shared across its tabs).
import { SUPABASE_URL, SUPABASE_ANON_KEY, SIGN_IN } from './chat-config.js';
import { checkMessage, checkName, createSlowMode, LIMITS } from './moderation.js';
import { patCallout } from './callout.js';
import { priceLabel, isFree, startCheckout } from './payments.js';
import { EMOTES, REACTIONS, emoteHTML, renderText, onlyEmotes } from './emotes.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const AVATARS = {
  football: '🏈', hotdog: '🌭', turkey: '🦃', tv: '📺', headset: '🎧', cap: '🧢', drumstick: '🍗', bus: '🚌',
  megaphone: '📣', stadium: '🏟️', soda: '🥤', snow: '❄️', trophy: '🏆', pizza: '🍕', boombox: '📻', mustache: '🥸',
};
export const COLORS = ['#f4c542', '#e8742c', '#ff6b5a', '#8fd3ff', '#9cff9c', '#ffa8e0', '#c9a7ff', '#ffffff'];

// =====================================================================
// Backends
// =====================================================================

/** Supabase: real accounts, rooms shared by everyone watching the same game. */
async function supabaseBackend() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const profiles = new Map();
  let me = null;
  let channel = null;

  async function loadMe(session) {
    const user = session?.user;
    if (!user) return (me = null);
    const { data } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
    me = { id: user.id, email: user.email, profile: data };
    if (data) profiles.set(data.id, data);
    return me;
  }
  async function profileOf(id) {
    if (!profiles.has(id)) {
      const { data } = await sb.from('profiles').select('id, username, avatar_preset, avatar_url, color, role').eq('id', id).maybeSingle();
      profiles.set(id, data || { id, username: 'viewer', avatar_preset: 'football', color: '#ccc' });
    }
    return profiles.get(id);
  }
  const shape = async (m) => ({ ...m, author: m.profiles || (await profileOf(m.user_id)) });

  return {
    mode: 'live',
    async init(onChange) {
      const { data } = await sb.auth.getSession();
      await loadMe(data.session);
      sb.auth.onAuthStateChange(async (_e, session) => { await loadMe(session); onChange(me); });
      return me;
    },
    me: () => me,
    async signInEmail(email) {
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split('#')[0] } });
      if (error) throw error;
    },
    async signInGoogle() {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.href.split('#')[0] } });
      if (error) throw error;
    },
    async signOut() { await sb.auth.signOut(); me = null; },
    async saveProfile(p) {
      const row = { id: me.id, username: p.username, avatar_preset: p.avatar_preset, avatar_url: p.avatar_url ?? null, color: p.color, accepted_rules_at: p.accepted ? new Date().toISOString() : null };
      const { data, error } = await sb.from('profiles').upsert(row).select().single();
      if (error) throw new Error(/profiles_username_key|duplicate/.test(error.message) ? 'That name is taken.' : error.message);
      me.profile = data;
      profiles.set(data.id, data);
      return data;
    },
    async uploadAvatar(blob) {
      const path = `${me.id}/avatar.jpg`;
      const { error } = await sb.storage.from('avatars').upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
      if (error) throw error;
      return `${sb.storage.from('avatars').getPublicUrl(path).data.publicUrl}?v=${Date.now()}`;
    },
    async join(gameId, on) {
      const { data } = await sb
        .from('messages')
        .select('id, game_id, user_id, body, kind, hidden, created_at, profiles(id, username, avatar_preset, avatar_url, color, role)')
        .eq('game_id', gameId)
        .eq('hidden', false)
        .order('created_at', { ascending: false })
        .limit(60);
      for (const m of (data || []).reverse()) on.message(await shape(m), { history: true });
      const ch = sb
        .channel(`game-${gameId}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `game_id=eq.${gameId}` }, async ({ new: m }) => on.message(await shape(m)))
        // A removed message can't be read any more, so its UPDATE never reaches viewers. The moderator's
        // page announces the removal instead, and each viewer double-checks before taking it down.
        .on('broadcast', { event: 'hide' }, async ({ payload }) => {
          const { data: still } = await sb.from('messages').select('id').eq('id', payload?.id).eq('hidden', false).maybeSingle();
          if (!still) on.hide(payload?.id);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'callouts', filter: `game_id=eq.${gameId}` }, ({ new: c }) => c?.status === 'approved' && on.callout(c))
        .on('broadcast', { event: 'react' }, ({ payload }) => EMOTES[payload?.code] && on.react(payload.code))
        .subscribe();
      channel = ch;
      return () => { sb.removeChannel(ch); if (channel === ch) channel = null; };
    },
    async react(_gameId, code) {
      channel?.send({ type: 'broadcast', event: 'react', payload: { code } });
    },
    async send(gameId, body) {
      const { error } = await sb.from('messages').insert({ game_id: gameId, user_id: me.id, body });
      if (error) throw new Error(/slow mode/.test(error.message) ? 'Slow mode is on. Wait a second.' : "Couldn't send that.");
    },
    async callout(gameId, body, game) {
      const { data, error } = await sb.functions.invoke('callout', { body: { game_id: gameId, body, game } });
      if (error) {
        let msg = 'The booth is busy. Try again in a minute.';
        try { msg = (await error.context.json()).error || msg; } catch {}
        throw new Error(msg);
      }
      return data;
    },
    async report(messageId, reason) {
      const { error } = await sb.from('reports').insert({ message_id: messageId, reporter_id: me.id, reason });
      if (error && !/duplicate/.test(error.message)) throw error;
    },
    async hide(messageId) {
      const { error } = await sb.from('messages').update({ hidden: true }).eq('id', messageId);
      if (error) throw error;
      channel?.send({ type: 'broadcast', event: 'hide', payload: { id: messageId } });
    },
  };
}

/** Practice mode: no server. Chat is saved in this browser and shared between its tabs. */
function practiceBackend() {
  const KEY = 'booth.chat.me';
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('booth-chat') : null;
  let me = JSON.parse(localStorage.getItem(KEY) || 'null');
  const roomKey = (g) => `booth.chat.room.${g}`;
  const lastCallout = { t: 0 };
  const store = (g, m) => {
    const list = JSON.parse(localStorage.getItem(roomKey(g)) || '[]');
    list.push(m);
    localStorage.setItem(roomKey(g), JSON.stringify(list.slice(-150)));
  };
  const author = () => ({ id: me.id, ...me.profile });
  let here = null; // this tab's room handlers, so our own messages show up here too
  return {
    mode: 'practice',
    async init() { return me; },
    me: () => me,
    async signInEmail() {
      me = { id: crypto.randomUUID(), email: null, profile: null };
      localStorage.setItem(KEY, JSON.stringify(me));
    },
    async signInGoogle() { return this.signInEmail(); },
    async signOut() { me = null; localStorage.removeItem(KEY); },
    async saveProfile(p) {
      me.profile = { id: me.id, username: p.username, avatar_preset: p.avatar_preset, avatar_url: p.avatar_url ?? null, color: p.color, role: 'viewer', accepted_rules_at: p.accepted ? new Date().toISOString() : null };
      localStorage.setItem(KEY, JSON.stringify(me));
      return me.profile;
    },
    async uploadAvatar(blob) {
      return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
    },
    async join(gameId, on) {
      for (const m of JSON.parse(localStorage.getItem(roomKey(gameId)) || '[]')) on.message(m, { history: true });
      const listen = (e) => {
        const { type, gameId: g, payload } = e.data || {};
        if (g !== gameId) return;
        if (type === 'message') on.message(payload);
        if (type === 'callout') on.callout(payload);
        if (type === 'react' && EMOTES[payload]) on.react(payload);
      };
      bc?.addEventListener('message', listen);
      here = on;
      return () => { bc?.removeEventListener('message', listen); if (here === on) here = null; };
    },
    async react(gameId, code) {
      bc?.postMessage({ type: 'react', gameId, payload: code });
    },
    async send(gameId, body, { kind = 'chat' } = {}) {
      const m = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, game_id: gameId, user_id: me.id, body, kind, created_at: new Date().toISOString(), author: author() };
      store(gameId, m);
      bc?.postMessage({ type: 'message', gameId, payload: m });
      here?.message(m);
      return m;
    },
    async callout(gameId, body) {
      if (Date.now() - lastCallout.t < LIMITS.calloutCooldownMs) throw new Error('One callout every two minutes. Pat needs a breather.');
      const r = checkMessage(body, { kind: 'callout' });
      if (!r.ok) return { status: 'rejected', reason: r.reason };
      lastCallout.t = Date.now();
      const msg = await this.send(gameId, body, { kind: 'callout' });
      const c = { id: msg.id, game_id: gameId, status: 'approved', pat_lines: patCallout({ name: me.profile.username, text: body, id: msg.id }), created_at: msg.created_at };
      bc?.postMessage({ type: 'callout', gameId, payload: c });
      return { status: 'approved', id: c.id, lines: c.pat_lines, _callout: c };
    },
    async report() {},
    async hide() {},
  };
}

// =====================================================================
// UI
// =====================================================================

let api;
let room = null; // { id, away, home, leave }
const slow = createSlowMode();
const muted = new Set(JSON.parse(localStorage.getItem('booth.chat.muted') || '[]'));
const aired = new Set(JSON.parse(sessionStorage.getItem('booth.chat.aired') || '[]'));

function avatarHTML(p, size = 28) {
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.62)}px`;
  if (p?.avatar_url) return `<img class="av" style="${style}" src="${esc(p.avatar_url)}" alt="">`;
  return `<span class="av" style="${style}" aria-hidden="true">${AVATARS[p?.avatar_preset] || AVATARS.football}</span>`;
}

function renderAccount() {
  const me = api?.me();
  const btn = $('#account-btn');
  if (!btn) return;
  if (me?.profile) {
    btn.innerHTML = `${avatarHTML(me.profile, 26)}<span>${esc(me.profile.username)}</span>`;
    btn.title = 'Your profile';
  } else {
    btn.innerHTML = '<span>Sign in to chat</span>';
    btn.title = 'Sign in';
  }
  renderComposer();
}

function renderComposer() {
  const me = api?.me();
  const ready = !!me?.profile?.accepted_rules_at;
  $('#chat-form').classList.toggle('hidden', !ready || !room);
  $('#chat-gate').classList.toggle('hidden', ready && !!room);
  $('#chat-gate').innerHTML = !room
    ? '<p>Pick a game and the stands open up.</p>'
    : `<p>Join the stands to chat and send notes up to the booth.</p><button type="button" class="chat-btn" id="gate-btn">${me ? 'Finish your profile' : 'Sign in to chat'}</button>`;
  $('#gate-btn')?.addEventListener('click', openAccount);
}

function addChatLine(m, { history = false } = {}) {
  if (!m || muted.has(m.user_id) || document.getElementById(`m-${m.id}`)) return;
  const list = $('#chat-list');
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  const a = m.author || {};
  const li = document.createElement('li');
  li.id = `m-${m.id}`;
  li.className = `msg ${m.kind === 'callout' ? 'to-booth' : ''}`;
  li.dataset.user = m.user_id;
  const time = new Date(m.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  li.innerHTML = `
    ${m.kind === 'callout' ? '<span class="tag">📣 TO THE BOOTH</span>' : ''}
    ${avatarHTML(a)}
    <span class="body"><b class="nm" style="color:${esc(a.color || '#f4c542')}">${esc(a.username || 'viewer')}</b>${a.role === 'mod' || a.role === 'admin' ? '<span class="modtag">MOD</span>' : ''}<span class="txt${onlyEmotes(m.body) ? ' big' : ''}">${renderText(m.body)}</span></span>
    <time>${time}</time>
    <button class="more" type="button" aria-label="Message options" title="Options">⋯</button>`;
  li.querySelector('.more').onclick = (e) => openMenu(e, m);
  list.appendChild(li);
  while (list.children.length > 200) list.firstElementChild.remove();
  if (atBottom || history || m.user_id === api.me()?.id) list.scrollTop = list.scrollHeight;
}

function sysLine(text, cls = '') {
  const li = document.createElement('li');
  li.className = `sys ${cls}`;
  li.textContent = text;
  $('#chat-list').appendChild(li);
  $('#chat-list').scrollTop = $('#chat-list').scrollHeight;
}

function airCallout(c) {
  if (!c || aired.has(String(c.id))) return;
  // Don't read old notes to someone who just tuned in.
  if (c.created_at && Date.now() - new Date(c.created_at).getTime() > 5 * 60 * 1000) return;
  aired.add(String(c.id));
  sessionStorage.setItem('booth.chat.aired', JSON.stringify([...aired].slice(-200)));
  window.dispatchEvent(new CustomEvent('booth:callout', { detail: { id: c.id, lines: c.pat_lines || [], audio: c.audio_url || null } }));
  const li = c.message_id ? document.getElementById(`m-${c.message_id}`) : document.getElementById(`m-${c.id}`);
  li?.classList.add('aired');
}

// ---------- the message menu: report, mute, hide (mods) ----------
function openMenu(e, m) {
  closeMenu();
  const me = api.me();
  const mine = m.user_id === me?.id;
  const isMod = ['mod', 'admin'].includes(me?.profile?.role);
  const menu = document.createElement('div');
  menu.className = 'msg-menu';
  menu.innerHTML = `
    ${!mine && me ? '<button data-a="report">Report</button>' : ''}
    ${!mine ? '<button data-a="mute">Mute this viewer</button>' : ''}
    ${isMod ? '<button data-a="hide">Remove message</button>' : ''}
    ${mine ? '<span class="muted">Your message</span>' : ''}
    ${!me && !mine ? '<span class="muted">Sign in to report</span>' : ''}`;
  menu.onclick = async (ev) => {
    const a = ev.target.dataset.a;
    if (!a) return;
    closeMenu();
    try {
      if (a === 'report') {
        const reason = prompt_('Report this message', ['Hate or harassment', 'Threat or self-harm', 'Sexual content', 'Personal info', 'Spam or scam', 'Something else']);
        const r = await reason;
        if (r) { await api.report(m.id, r); sysLine('Thanks. A moderator will take a look.'); }
      }
      if (a === 'mute') {
        muted.add(m.user_id);
        localStorage.setItem('booth.chat.muted', JSON.stringify([...muted]));
        document.querySelectorAll(`#chat-list li[data-user="${CSS.escape(m.user_id)}"]`).forEach((n) => n.remove());
        sysLine(`Muted ${m.author?.username || 'that viewer'}. You won't see their messages.`);
      }
      if (a === 'hide') { await api.hide(m.id); document.getElementById(`m-${m.id}`)?.remove(); }
    } catch (err) { sysLine(err.message || 'That did not work.', 'err'); }
  };
  document.body.appendChild(menu);
  const r = e.currentTarget.getBoundingClientRect();
  menu.style.top = `${Math.min(window.innerHeight - menu.offsetHeight - 8, r.bottom + 4)}px`;
  menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
  setTimeout(() => document.addEventListener('click', closeMenu, { once: true }), 0);
}
function closeMenu() { document.querySelector('.msg-menu')?.remove(); }

/** Small choice dialog (no browser pop-ups: they freeze speech). Resolves to the choice or null. */
function prompt_(title, options) {
  return new Promise((resolve) => {
    const d = openDialog(`<h3>${esc(title)}</h3><div class="choices">${options.map((o) => `<button class="chat-btn ghost" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div><button class="chat-btn ghost" data-v="">Cancel</button>`);
    d.onclick = (e) => { if (e.target.dataset.v !== undefined) { closeDialog(); resolve(e.target.dataset.v || null); } };
  });
}

// ---------- dialogs ----------
function openDialog(html, cls = '') {
  closeDialog();
  const wrap = document.createElement('div');
  wrap.className = 'chat-dialog-wrap';
  wrap.innerHTML = `<div class="chat-dialog ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  wrap.addEventListener('click', (e) => e.target === wrap && closeDialog());
  document.body.appendChild(wrap);
  const d = wrap.firstElementChild;
  setTimeout(() => d.querySelector('input, button')?.focus(), 30);
  return d;
}
function closeDialog() { document.querySelector('.chat-dialog-wrap')?.remove(); }
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeDialog());

function openAccount() {
  const me = api.me();
  if (!me) return openSignIn();
  openProfile();
}

function openSignIn() {
  const practice = api.mode === 'practice';
  const d = openDialog(`
    <div class="ticket-top">ADMIT ONE · THE STANDS</div>
    <h3>Sign in to chat</h3>
    ${practice
      ? `<p class="note">Practice mode: the chat server isn't connected yet, so your name and messages stay on this computer. No email needed.</p>
         <button class="chat-btn" id="si-practice">Pick a name</button>`
      : `<form id="si-form">
          <label>Email <input type="email" id="si-email" required autocomplete="email" placeholder="you@example.com"></label>
          <button class="chat-btn" type="submit">Email me a sign-in link</button>
        </form>
        ${SIGN_IN.includes('google') ? '<button class="chat-btn ghost" id="si-google">Continue with Google</button>' : ''}
        <p class="note">No password. We email a link; tap it and you're in.</p>`}
    <p class="note">By joining you agree to the <a href="community.html" target="_blank">stands rules</a>.</p>`);
  $('#si-practice', d)?.addEventListener('click', async () => { await api.signInEmail(); openProfile(); });
  $('#si-google', d)?.addEventListener('click', () => api.signInGoogle().catch((e) => alertIn(d, e.message)));
  $('#si-form', d)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.signInEmail($('#si-email', d).value.trim());
      d.innerHTML = `<div class="ticket-top">CHECK YOUR MAIL</div><h3>Link sent</h3><p>Open the email from The Booth on this device and tap the link. You can close this.</p><button class="chat-btn" onclick="this.closest('.chat-dialog-wrap').remove()">OK</button>`;
    } catch (err) { alertIn(d, err.message || 'Could not send the link.'); }
  });
}

function alertIn(d, text) {
  let p = $('.err', d);
  if (!p) { p = document.createElement('p'); p.className = 'err'; p.setAttribute('role', 'alert'); d.appendChild(p); }
  p.textContent = text;
}

function openProfile() {
  const me = api.me();
  const p = me.profile || {};
  let preset = p.avatar_preset || 'football';
  let color = p.color || COLORS[0];
  let url = p.avatar_url || null;
  const d = openDialog(`
    <div class="ticket-top">SEASON TICKET HOLDER</div>
    <h3>${p.username ? 'Your profile' : 'Make your profile'}</h3>
    <form id="pf">
      <div class="pf-preview"><span id="pf-av"></span><b id="pf-name"></b></div>
      <label>Chat name <input id="pf-username" maxlength="${LIMITS.nameMax}" required value="${esc(p.username || '')}" placeholder="Big_Dave" autocomplete="nickname"></label>
      <fieldset><legend>Your icon</legend><div class="pf-icons">${Object.entries(AVATARS).map(([k, v]) => `<button type="button" data-k="${k}" aria-label="${k}">${v}</button>`).join('')}</div>
        <label class="pf-upload">or upload a picture <input type="file" id="pf-file" accept="image/png,image/jpeg,image/webp"></label>
      </fieldset>
      <fieldset><legend>Name color</legend><div class="pf-colors">${COLORS.map((c) => `<button type="button" data-c="${c}" style="background:${c}" aria-label="color ${c}"></button>`).join('')}</div></fieldset>
      <label class="pf-rules"><input type="checkbox" id="pf-accept" ${p.accepted_rules_at ? 'checked' : ''} required> I've read the <a href="community.html" target="_blank">stands rules</a>, and I'm 13 or older.</label>
      <div class="pf-actions"><button class="chat-btn" type="submit">Save</button><button class="chat-btn ghost" type="button" id="pf-out">Sign out</button></div>
    </form>`);
  const paint = () => {
    $('#pf-av', d).innerHTML = avatarHTML({ avatar_preset: preset, avatar_url: url }, 44);
    $('#pf-name', d).textContent = $('#pf-username', d).value || 'Your name';
    $('#pf-name', d).style.color = color;
    d.querySelectorAll('.pf-icons button').forEach((b) => b.classList.toggle('on', !url && b.dataset.k === preset));
    d.querySelectorAll('.pf-colors button').forEach((b) => b.classList.toggle('on', b.dataset.c === color));
  };
  paint();
  $('#pf-username', d).oninput = paint;
  $('.pf-icons', d).onclick = (e) => { const k = e.target.closest('button')?.dataset.k; if (k) { preset = k; url = null; paint(); } };
  $('.pf-colors', d).onclick = (e) => { const c = e.target.dataset.c; if (c) { color = c; paint(); } };
  $('#pf-file', d).onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 5e6) return alertIn(d, 'Pick a picture under 5 MB.');
    try { url = await api.uploadAvatar(await shrink(f)); paint(); } catch (err) { alertIn(d, err.message || 'Upload failed.'); }
  };
  $('#pf-out', d).onclick = async () => { await api.signOut(); closeDialog(); renderAccount(); };
  $('#pf', d).onsubmit = async (e) => {
    e.preventDefault();
    const username = $('#pf-username', d).value.trim();
    const ok = checkName(username);
    if (!ok.ok) return alertIn(d, ok.reason);
    try {
      await api.saveProfile({ username, avatar_preset: preset, avatar_url: url, color, accepted: $('#pf-accept', d).checked });
      closeDialog();
      renderAccount();
    } catch (err) { alertIn(d, err.message || 'Could not save.'); }
  };
}

/** Resize a picture to 128×128 (center crop) so uploads are small. */
async function shrink(file) {
  const img = await createImageBitmap(file);
  const s = Math.min(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128);
  return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
}

// ---------- Ask Pat ----------
function gameContext() {
  const t = (s) => document.querySelector(s)?.textContent?.trim();
  return {
    matchup: room ? `${room.away} at ${room.home}` : '',
    score: `${t('.scorebug .away .abbr')} ${t('.scorebug .away .score')}, ${t('.scorebug .home .abbr')} ${t('.scorebug .home .score')}`,
    clock: `${t('#qtr')} ${t('#clock')}`,
  };
}

function openAskPat(prefill = '') {
  if (!room) return;
  const d = openDialog(`
    <div class="ticket-top">NOTE TO THE BOOTH</div>
    <h3>📣 Ask Pat to read it on the air</h3>
    <form id="ap">
      <label for="ap-text">Your note</label>
      <textarea id="ap-text" maxlength="${LIMITS.calloutMax}" rows="3" required placeholder="Happy birthday to my dad Frank, 40 years a fan!">${esc(prefill)}</textarea>
      <div class="ap-meta"><span id="ap-count">0/${LIMITS.calloutMax}</span><span class="price">${esc(priceLabel())}</span></div>
      <p class="note">Every note is checked against the <a href="community.html#callouts" target="_blank">stands rules</a> before it goes up. Pat reads it in everyone's broadcast and it shows in chat with your name. One note every two minutes.</p>
      <button class="chat-btn" type="submit" id="ap-go">${isFree() ? 'Send it up' : 'Continue to payment'}</button>
    </form>`, 'askpat');
  const ta = $('#ap-text', d);
  const count = () => ($('#ap-count', d).textContent = `${ta.value.length}/${LIMITS.calloutMax}`);
  ta.oninput = count;
  count();
  $('#ap', d).onsubmit = async (e) => {
    e.preventDefault();
    const text = ta.value.replace(/\s+/g, ' ').trim();
    const r = checkMessage(text, { kind: 'callout' });
    if (!r.ok) return alertIn(d, r.reason);
    $('#ap-go', d).disabled = true;
    $('#ap-go', d).textContent = 'Checking with the booth...';
    try {
      const res = await api.callout(room.id, text, gameContext());
      if (res.status === 'rejected') { alertIn(d, `Not this one: ${res.reason}`); $('#ap-go', d).disabled = false; $('#ap-go', d).textContent = 'Try again'; return; }
      if (res.status === 'awaiting_payment') {
        const pay = await startCheckout({ calloutId: res.id, amountCents: res.amount_cents });
        if (!pay.ok) { alertIn(d, pay.error || 'Payment did not go through.'); $('#ap-go', d).disabled = false; return; }
      }
      closeDialog();
      sysLine('Your note is on its way up to the booth. Pat reads it after the current call.', 'ok');
      if (res._callout) airCallout(res._callout); // practice mode: this tab hears it right away
    } catch (err) {
      alertIn(d, err.message || 'Could not reach the booth.');
      $('#ap-go', d).disabled = false;
      $('#ap-go', d).textContent = 'Send it up';
    }
  };
}

// ---------- emotes and reactions ----------
/** A reaction floats up the stands, Twitch-style. Capped so a flood can't bury the chat. */
function floatReaction(code) {
  const box = $('#chat-floats');
  if (!box || !EMOTES[code] || box.childElementCount > 24) return;
  const el = document.createElement('span');
  el.className = 'float';
  el.innerHTML = emoteHTML(code, 'emote');
  el.style.left = `${10 + Math.random() * 70}%`;
  el.style.setProperty('--drift', `${(Math.random() * 60 - 30).toFixed(0)}px`);
  box.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

let lastReact = 0;
function sendReaction(code) {
  if (!room || !api.me()?.profile?.accepted_rules_at) return openAccount();
  const now = Date.now();
  if (now - lastReact < 900) return; // one a second
  lastReact = now;
  floatReaction(code);
  api.react(room.id, code).catch(() => {});
}

function buildEmoteUI() {
  const bar = $('#chat-reacts');
  bar.innerHTML = REACTIONS.map((c) => `<button type="button" class="react" data-c="${c}" aria-label="React: ${EMOTES[c].name}" title="${EMOTES[c].name}">${EMOTES[c].art}</button>`).join('');
  bar.onclick = (e) => { const c = e.target.closest('button')?.dataset.c; if (c) sendReaction(c); };

  const menu = $('#emote-menu');
  menu.innerHTML = `<div class="em-title">THE STANDS · EMOTES</div>${Object.entries(EMOTES)
    .map(([c, e]) => `<button type="button" data-c="${c}" title=":${c}:"><span class="emote">${e.art}</span><span>${e.name}</span></button>`)
    .join('')}`;
  menu.onclick = (e) => {
    const c = e.target.closest('button')?.dataset.c;
    if (!c) return;
    const input = $('#chat-input');
    const pos = input.selectionStart ?? input.value.length;
    const ins = `${input.value && !/\s$/.test(input.value.slice(0, pos)) ? ' ' : ''}:${c}: `;
    input.value = input.value.slice(0, pos) + ins + input.value.slice(pos);
    input.focus();
    input.setSelectionRange(pos + ins.length, pos + ins.length);
    menu.classList.add('hidden');
  };
  $('#btn-emotes').onclick = (e) => { e.stopPropagation(); menu.classList.toggle('hidden'); };
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.classList.add('hidden'); });
}

// ---------- room ----------
async function joinRoom(g) {
  room?.leave?.();
  room = null;
  $('#chat-list').innerHTML = '';
  $('#chat-room').textContent = g ? `${g.away} at ${g.home}` : 'No game on';
  if (g) {
    room = { ...g };
    sysLine(`Welcome to the stands for ${g.away} at ${g.home}. Be a good neighbor: stands rules are linked below.`);
    try {
      const leave = await api.join(g.id, {
        message: (m, o) => addChatLine(m, o),
        hide: (id) => document.getElementById(`m-${id}`)?.remove(),
        callout: airCallout,
        react: floatReaction,
      });
      if (room?.id === g.id) room.leave = leave; else leave?.();
    } catch (err) { sysLine(`Couldn't open the chat (${err.message}).`, 'err'); }
  }
  renderComposer();
}

async function sendChat(e) {
  e.preventDefault();
  const input = $('#chat-input');
  const text = input.value.replace(/\s+/g, ' ').trim();
  if (!text || !room) return;
  const r = checkMessage(text);
  if (!r.ok) return flash(r.reason);
  const s = slow(text);
  if (!s.ok) return flash(s.reason);
  input.value = '';
  try {
    const m = await api.send(room.id, text);
    if (m) addChatLine(m); // practice mode echoes locally; Supabase echoes through the room
  } catch (err) { input.value = text; flash(err.message); }
}

let flashTimer;
function flash(text) {
  const f = $('#chat-flash');
  f.textContent = text;
  f.classList.remove('hidden');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => f.classList.add('hidden'), 3500);
}

// ---------- boot ----------
(async () => {
  const configured = SUPABASE_URL && SUPABASE_ANON_KEY;
  try {
    api = configured ? await supabaseBackend() : practiceBackend();
  } catch (err) {
    console.warn('Chat server unreachable, using practice mode', err);
    api = practiceBackend();
  }
  $('#chat-mode').textContent = api.mode === 'practice' ? 'PRACTICE MODE · chat stays on this computer' : 'LIVE';
  $('#chat-mode').classList.toggle('practice', api.mode === 'practice');
  await api.init(() => renderAccount());
  renderAccount();
  $('#account-btn').addEventListener('click', openAccount);
  $('#chat-form').addEventListener('submit', sendChat);
  buildEmoteUI();
  $('#btn-askpat').addEventListener('click', () => {
    if (!api.me()?.profile?.accepted_rules_at) return openAccount();
    openAskPat($('#chat-input').value.trim());
  });
  $('#chat-toggle')?.addEventListener('click', () => document.body.classList.toggle('chat-collapsed'));
  window.addEventListener('booth:game', (e) => joinRoom(e.detail));
  renderComposer();
})();
