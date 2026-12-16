// Built-in writer for "Ask Pat" callouts: Pat reads a viewer's chat message on the air and gives it
// one short, dry line, the way he'd read a note slipped into the booth. Used when the Claude
// callout server isn't connected. Pat stays Pat: few words, warm, never mean, never hype.

const READS = [
  (n, m) => `A note here from ${n}, watching along. ${m}`,
  (n, m) => `We hear from ${n} tonight. ${m}`,
  (n, m) => `Slipped into the booth, from ${n}. ${m}`,
  (n, m) => `${n} writes in. ${m}`,
];

const REACTIONS = [
  [/\b(birthday|bday)\b/i, ['Happy birthday. From both of us up here.', 'Happy birthday to you.']],
  [/\b(anniversary|married|wedding|engaged)\b/i, ['Congratulations. That beats anything on the field today.']],
  [/\b(hi|hello|hey|shout ?out|what'?s up|greetings)\b/i, ['Hello back. Glad you are with us.', 'Good to have you with us.']],
  [/\b(mom|dad|grandma|grandpa|papa|nana|family|kids?)\b/i, ['Tell them we said hello.', 'Hello to the whole family.']],
  [/\b(ref|refs|referee|officials?|flag|holding|penalty)\b/i, ['The officials may see it differently.', 'The stripes are listening. Maybe.']],
  [/\b(turkey|turducken|hot ?dogs?|pizza|wings|chili|nachos|burgers?|bbq|beer|snacks?|food|drumstick)\b/i, ['John is going to want some of that.', "Don't tell John. He'll be over."]],
  [/\b(will|gonna|going to|predict|calling it|bet)\b/i, ["We'll hold you to it.", 'We will see. Long way to go.']],
  [/\?\s*$/, ['Fair question. We will keep an eye on it.', 'Good question. John?']],
  [/\b(let'?s go|go\s+\w+|win|wins|undefeated|champs?|dynasty|best)\b/i, ['The crowd here agrees with you.', 'Plenty of folks here feel the same.']],
  [/\b(madden|john)\b/i, ['John says thank you. He is blushing.']],
  [/\b(summerall|pat)\b/i, ['Kind of you. Thank you.']],
];
const DEFAULTS = ['Well said.', "Can't argue with that.", 'Noted. Back to the game.', 'Thank you for that.'];

const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
function hash(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
}

/** Turn "Big_Dave_75" into "Big Dave", which is how Pat would say it. */
export function spokenName(name) {
  const n = String(name).replace(/_/g, ' ').replace(/\d+/g, '').replace(/\s+/g, ' ').trim();
  return n || 'a viewer';
}

/** Make the viewer's text safe to read aloud: trim, single line, end with punctuation. */
export function spokenText(text) {
  let t = String(text).replace(/\s+/g, ' ').trim();
  if (!/[.!?]$/.test(t)) t += '.';
  return t;
}

/**
 * Pat's lines for one approved callout.
 * @returns {Array<{who:'PAT', text:string}>}
 */
export function patCallout({ name, text, id = '' }) {
  const seed = hash(`${id}${name}${text}`);
  const n = spokenName(name);
  const m = spokenText(text);
  const reaction = (REACTIONS.find(([re]) => re.test(text)) || [null, DEFAULTS])[1];
  return [
    { who: 'PAT', text: pick(READS, seed)(n, m) },
    { who: 'PAT', text: pick(reaction, seed >> 3) },
  ];
}
