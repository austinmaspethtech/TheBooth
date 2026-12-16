// The Stands' own emotes: little 80s-broadcast pictures you can drop in chat by typing :code:,
// or pick from the 📺 menu. The same set powers the quick reactions that float up the stands.
// All drawn here as tiny SVGs (no image files, no outside art).

const svg = (body, vb = '0 0 32 32') => `<svg viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;

export const EMOTES = {
  rabbitears: {
    name: 'Rabbit Ears',
    tip: 'Adjust the antenna!',
    art: svg('<path d="M16 12 L7 2 M16 12 L25 2" stroke="#ccc" stroke-width="2" stroke-linecap="round"/><circle cx="7" cy="2.5" r="1.8" fill="#eee"/><circle cx="25" cy="2.5" r="1.8" fill="#eee"/><rect x="3" y="11" width="26" height="19" rx="3" fill="#7a4b26"/><rect x="6" y="14" width="15" height="13" rx="2" fill="#9cff9c"/><path d="M7 17h13M7 20h13M7 23h13" stroke="#5aa55a" stroke-width="1"/><circle cx="25" cy="17" r="1.6" fill="#222"/><circle cx="25" cy="22" r="1.6" fill="#222"/>'),
  },
  telestrator: {
    name: 'The Telestrator',
    tip: 'John draws it up',
    art: svg('<rect width="32" height="32" rx="4" fill="#24561c"/><path d="M4 24 C 9 10, 17 10, 20 18 S 27 22, 28 8" fill="none" stroke="#ffe600" stroke-width="3" stroke-linecap="round"/><path d="M28 8 l-4 1 M28 8 l1 4" stroke="#ffe600" stroke-width="3" stroke-linecap="round"/><circle cx="9" cy="22" r="5" fill="none" stroke="#ffe600" stroke-width="2"/>'),
  },
  staytuned: {
    name: 'Stay Tuned',
    tip: "We'll be right back",
    art: svg('<rect x="0" y="4" width="4.6" height="18" fill="#c0c0c0"/><rect x="4.6" y="4" width="4.6" height="18" fill="#c0c000"/><rect x="9.2" y="4" width="4.6" height="18" fill="#00c0c0"/><rect x="13.8" y="4" width="4.6" height="18" fill="#00c000"/><rect x="18.4" y="4" width="4.6" height="18" fill="#c000c0"/><rect x="23" y="4" width="4.6" height="18" fill="#c00000"/><rect x="27.6" y="4" width="4.4" height="18" fill="#0000c0"/><rect x="0" y="22" width="32" height="6" fill="#14205a"/><text x="16" y="27" text-anchor="middle" font-family="Arial Black,Arial" font-size="5.5" fill="#fff">STAY TUNED</text>'),
  },
  mudchalk: {
    name: 'Mud & Chalk',
    tip: "X's and O's",
    art: svg('<rect width="32" height="32" rx="4" fill="#5b3a22"/><path d="M0 22 q8 -3 16 0 t16 0 V32 H0Z" fill="#3d2a1a"/><g stroke="#f3e6c8" stroke-width="2.4" stroke-linecap="round"><path d="M5 6 l6 6 M11 6 l-6 6"/><path d="M21 19 l6 6 M27 19 l-6 6"/></g><circle cx="23" cy="9" r="3.6" fill="none" stroke="#f3e6c8" stroke-width="2.4"/><circle cx="9" cy="23" r="3.6" fill="none" stroke="#f3e6c8" stroke-width="2.4"/>'),
  },
  rewind: {
    name: 'Booth Rewind',
    tip: 'Run it back on the VCR',
    art: svg('<rect x="1" y="6" width="30" height="20" rx="2" fill="#1d1d20"/><rect x="5" y="10" width="22" height="9" rx="1" fill="#000"/><circle cx="11" cy="14.5" r="3" fill="none" stroke="#aaa" stroke-width="1.5"/><circle cx="21" cy="14.5" r="3" fill="none" stroke="#aaa" stroke-width="1.5"/><path d="M14 23 l-4 -2.4 4 -2.4z M19 23 l-4 -2.4 4 -2.4z" fill="#3dff6a"/>'),
  },
  leatherhelmet: {
    name: 'Leather Helmet',
    tip: 'Old school',
    art: svg('<path d="M5 19 C 5 7, 27 5, 27 17 L27 22 C 22 23, 20 26, 16 26 L 9 26 C 6 26, 5 23, 5 19Z" fill="#8a5428"/><path d="M16 6 C 15 12, 15 18, 16 26" stroke="#5b3a1a" stroke-width="2" fill="none"/><path d="M8 11 C 12 9, 20 8, 25 12" stroke="#5b3a1a" stroke-width="1.4" fill="none" stroke-dasharray="2 1.5"/><ellipse cx="22" cy="19" rx="3" ry="3.5" fill="#3d2410"/>'),
  },
  doubleheader: {
    name: 'Sunday Doubleheader',
    tip: 'One o\'clock and four o\'clock',
    art: svg('<rect x="1" y="7" width="14" height="13" rx="2" fill="#7a4b26"/><rect x="3" y="9" width="10" height="8" fill="#8fd3ff"/><rect x="17" y="7" width="14" height="13" rx="2" fill="#7a4b26"/><rect x="19" y="9" width="10" height="8" fill="#ffc25a"/><text x="8" y="28" text-anchor="middle" font-family="VT323,monospace" font-size="8" fill="#f4c542">1PM</text><text x="24" y="28" text-anchor="middle" font-family="VT323,monospace" font-size="8" fill="#f4c542">4PM</text>'),
  },
  boom: {
    name: 'BOOM',
    tip: 'Boom!',
    art: svg('<path d="M16 1 l3 8 8-4 -3 8 8 3 -8 3 3 8 -8-4 -3 8 -3-8 -8 4 3-8 -8-3 8-3 -3-8 8 4z" fill="#ffe600" stroke="#c0281d" stroke-width="1.2"/><text x="16" y="19.5" text-anchor="middle" font-family="Arial Black,Arial" font-size="7" fill="#c0281d">BOOM</text>'),
  },
  turducken: {
    name: 'Turducken',
    tip: 'A turkey, a duck and a chicken walk into a booth',
    art: svg('<ellipse cx="16" cy="20" rx="13" ry="9" fill="#b5651d"/><ellipse cx="16" cy="20" rx="9" ry="6" fill="#d98c3a"/><ellipse cx="16" cy="20" rx="5" ry="3.4" fill="#f2c27b"/><path d="M5 15 l-3 -5 M27 15 l3 -5" stroke="#f3e6c8" stroke-width="2.4" stroke-linecap="round"/><circle cx="2" cy="9.5" r="1.8" fill="#f3e6c8"/><circle cx="30" cy="9.5" r="1.8" fill="#f3e6c8"/>'),
  },
  goosebumps: {
    name: 'Goosebumps',
    tip: 'Gives you goosebumps',
    art: svg('<circle cx="16" cy="16" r="14" fill="#ffcc80"/><circle cx="11" cy="13" r="2" fill="#2a1a10"/><circle cx="21" cy="13" r="2" fill="#2a1a10"/><ellipse cx="16" cy="22" rx="4" ry="3" fill="#2a1a10"/><g fill="#e8742c"><circle cx="7" cy="19" r="1"/><circle cx="9" cy="23" r="1"/><circle cx="25" cy="19" r="1"/><circle cx="23" cy="23" r="1"/><circle cx="16" cy="6" r="1"/><circle cx="12" cy="7" r="1"/><circle cx="20" cy="7" r="1"/></g>'),
  },
};

// The quick reactions under the chat box (one tap, floats up the stands for everyone).
export const REACTIONS = ['boom', 'rabbitears', 'telestrator', 'goosebumps', 'turducken', 'staytuned'];

const CODE = /:([a-z]+):/g;
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One emote as HTML. */
export function emoteHTML(code, cls = 'emote') {
  const e = EMOTES[code];
  if (!e) return '';
  return `<span class="${cls}" title="${esc(e.name)}: ${esc(e.tip)}" role="img" aria-label="${esc(e.name)}">${e.art}</span>`;
}

/** Escape chat text, then turn :codes: into emotes. Unknown codes stay as typed. */
export function renderText(text) {
  return esc(text).replace(CODE, (m, code) => (EMOTES[code] ? emoteHTML(code) : m));
}

/** True when a message is only emotes (shown bigger, like on Twitch). */
export function onlyEmotes(text) {
  const t = String(text).trim();
  return !!t && t.replace(CODE, (m, c) => (EMOTES[c] ? '' : m)).trim() === '' && (t.match(CODE) || []).length <= 3;
}
