// Chat rules the computer can check on its own, shared by the browser and the callout server.
// The full community guidelines are in community.html. These checks catch the obvious cases;
// people still review reports, and paid callouts get a second, smarter check before Pat reads them.

export const LIMITS = {
  chatMax: 300, // characters per chat message
  calloutMax: 160, // characters Pat will read
  nameMin: 3,
  nameMax: 20,
  slowModeMs: 2000, // one chat message every 2 seconds
  calloutCooldownMs: 120000, // one callout per viewer every 2 minutes
};

// Words and phrases that are never allowed. Kept short on purpose: matched loosely
// (spacing, punctuation and look-alike characters are ignored), so they catch common dodges.
// Slurs are stored as fragments joined at load time so this file doesn't read as a list of slurs.
const HATE = ['nig' + 'ger', 'nig' + 'ga', 'fag' + 'got', 'fa' + 'g', 'k' + 'ike', 'sp' + 'ic', 'ch' + 'ink', 'tr' + 'anny', 'ret' + 'ard', 'wet' + 'back', 'go' + 'ok', 'cr' + 'acker', 'coo' + 'n', 'beane' + 'r', 'dy' + 'ke'];
const SEXUAL = ['porn', 'nudes', 'onlyfans', 'blowjob', 'rape', 'cum', 'pussy', 'dick pic', 'horny', 'hentai'];
const THREATS = [
  /\bk+\s*y+\s*s+\b/i, // "kys"
  /\bkill\s+(your|ur)\s*self\b/i,
  /\b(i('| a)?m|i will|i'll|gonna|going to)\s+(kill|shoot|stab|hurt|find)\s+(you|u|him|her|them)\b/i,
  /\bhope\s+(you|u|he|she|they)\s+(die|dies|gets? hurt)\b/i,
  /\bswat(ting)?\b/i,
];
// Personal information (ours or anyone's): phone numbers, emails, street addresses, social security numbers.
const PERSONAL = [
  /\b\d{3}[\s.-]?\d{3}[\s.-]?\d{4}\b/, // phone
  /[\w.+-]+@[\w-]+\.[\w.]+/, // email
  /\b\d{1,5}\s+\w+(\s\w+)?\s+(st|street|ave|avenue|rd|road|blvd|lane|ln|dr|drive|ct|court)\b/i, // street address
  /\b\d{3}-\d{2}-\d{4}\b/, // SSN
];
const LINKS = /(https?:\/\/|www\.|\b[\w-]+\.(com|net|org|io|gg|ly|tv|xyz|live|co)\b)/i;
// Names nobody can take: the booth, staff, or the real broadcasters. Whole name parts only, so
// "Patriots_Fan" is fine but "Pat_99" isn't.
const RESERVED_PARTS = ['pat', 'john', 'booth', 'admin', 'mod', 'mods', 'moderator', 'staff', 'official', 'support'];
const RESERVED_ANYWHERE = ['summerall', 'madden', 'thebooth', 'moderator', 'admin'];
function reservedName(n) {
  const parts = n.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[_\d]+/).filter(Boolean);
  const flat = n.toLowerCase().replace(/[^a-z]/g, '');
  return parts.some((p) => RESERVED_PARTS.includes(p)) || RESERVED_ANYWHERE.some((w) => flat.includes(w));
}

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i' };
/** Lower-case, undo look-alike characters, and drop everything that isn't a letter. */
export function squash(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[0134578@$!|]/g, (c) => LEET[c])
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1{2,}/g, '$1$1');
}
const words = (text) => String(text).toLowerCase().replace(/[0134578@$!|]/g, (c) => LEET[c]).split(/[^a-z]+/).filter(Boolean);

function hasTerm(text, list) {
  const w = words(text);
  const s = squash(text);
  // Short terms must be whole words (so "spice" or "cocoon" are fine); longer ones also match squashed text.
  return list.some((t) => (t.length <= 5 ? w.includes(t.replace(/\s/g, '')) : s.includes(squash(t))));
}

/**
 * Check one message against the rules.
 * @returns {{ok: true} | {ok: false, rule: string, reason: string}}
 */
export function checkMessage(text, { kind = 'chat' } = {}) {
  const t = String(text ?? '').trim();
  const max = kind === 'callout' ? LIMITS.calloutMax : LIMITS.chatMax;
  if (!t) return no('empty', 'Say something first.');
  if (t.length > max) return no('length', `Keep it under ${max} characters.`);
  if (hasTerm(t, HATE)) return no('hate', 'Hateful language is not allowed here.');
  if (THREATS.some((r) => r.test(t))) return no('threat', 'Threats and telling people to hurt themselves are not allowed.');
  if (hasTerm(t, SEXUAL)) return no('sexual', 'Keep it clean. Sexual content is not allowed.');
  if (PERSONAL.some((r) => r.test(t))) return no('personal', "Don't post phone numbers, emails, addresses or other personal info.");
  if (LINKS.test(t)) return no('link', 'Links are not allowed in chat.');
  const letters = t.replace(/[^a-z]/gi, '');
  if (letters.length >= 12 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.8) return no('caps', 'Easy on the caps lock.');
  if (/(.)\1{9,}/.test(t) || /(\b\w+\b)(\W+\1\b){5,}/i.test(t)) return no('spam', 'That looks like spam.');
  return { ok: true };
}

/** Check a display name. */
export function checkName(name) {
  const n = String(name ?? '').trim();
  if (n.length < LIMITS.nameMin || n.length > LIMITS.nameMax) return no('length', `Names are ${LIMITS.nameMin} to ${LIMITS.nameMax} characters.`);
  if (!/^[A-Za-z0-9_]+$/.test(n)) return no('chars', 'Use letters, numbers and underscores only.');
  if (reservedName(n)) return no('reserved', "That name is reserved (no booth, staff or broadcaster names).");
  const r = checkMessage(n.replace(/_/g, ' '));
  if (!r.ok) return no('name', 'Pick a different name.');
  return { ok: true };
}

/** Repeat and flood guard for one viewer, kept in memory. */
export function createSlowMode() {
  let last = -Infinity;
  let lastText = '';
  return (text, now = Date.now()) => {
    if (now - last < LIMITS.slowModeMs) return no('slow', 'Slow mode is on. Wait a second.');
    if (squash(text) && squash(text) === squash(lastText)) return no('repeat', "You just said that.");
    last = now;
    lastText = text;
    return { ok: true };
  };
}

function no(rule, reason) {
  return { ok: false, rule, reason };
}
