// Chalkboard: draws each play as X's and O's on the field in the booth window.
// Built only from what the play-by-play says (run direction, pass depth/side, sack, pick, kick).
// Returns the spot John would circle on the telestrator.
const NS = 'http://www.w3.org/2000/svg';
const LOS = 300; // line of scrimmage (y) in the window drawing
const HOLE_X = { 'left end': 455, 'left tackle': 515, 'left guard': 558, 'up the middle': 600, 'right guard': 642, 'right tackle': 685, 'right end': 745 };

function el(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

export function drawPlay(g, play, p) {
  if (!g) return null;
  g.innerHTML = '';
  const shotgun = p.shotgun;
  const qb = { x: 600, y: shotgun ? 368 : 336 };
  const rb = { x: shotgun ? 645 : 600, y: shotgun ? 370 : 392 };
  const O = (x, y, cls = '') => g.appendChild(el('text', { x, y, class: `o ${cls}` }, 'O'));
  const X = (x, y, cls = '') => g.appendChild(el('text', { x, y, class: `x ${cls}` }, 'X'));
  const arrow = (d, cls = '') => g.appendChild(el('path', { d, class: `chalk ${cls}`, 'marker-end': 'url(#arrowhead)' }));
  const dash = (d, cls = '') => g.appendChild(el('path', { d, class: `chalk ball ${cls}` }));
  const label = (x, y, t) => g.appendChild(el('text', { x, y, class: 'chalk-label' }, t));

  // Offense: five linemen, tight end, QB, back, two wideouts.
  [520, 560, 600, 640, 680].forEach((x) => O(x, LOS + 14, 'line'));
  O(722, LOS + 16);
  O(qb.x, qb.y, 'qb');
  O(rb.x, rb.y);
  O(420, LOS + 12); O(790, LOS + 12);
  // Defense: four down linemen, three backers, two corners, two safeties.
  [535, 580, 625, 670].forEach((x) => X(x, LOS - 12, 'line'));
  [545, 600, 655].forEach((x) => X(x, LOS - 48));
  X(425, LOS - 40); X(785, LOS - 40);
  X(540, 238); X(665, 238);

  let focus = { x: 600, y: LOS };
  const far = (yds) => Math.max(222, LOS - 20 - Math.min(60, Math.abs(yds || 0)) * 1.4);

  switch (p.kind) {
    case 'rush': case 'kneel': {
      const hx = HOLE_X[p.hole] ?? 600;
      const from = p.scramble || p.kind === 'kneel' ? qb : rb;
      const endY = p.kind === 'kneel' ? from.y + 12 : (p.yards || 0) <= 0 ? LOS + 4 : far(p.yards);
      arrow(`M${from.x} ${from.y - 8} Q ${(from.x + hx) / 2} ${LOS + 30} ${hx} ${LOS - 4} L ${hx + (hx - 600) * 0.2} ${endY}`);
      if (p.kind === 'rush') {
        // the block John will talk about
        const bx = Math.round((hx - 520) / 40) * 40 + 520;
        arrow(`M${Math.min(680, Math.max(520, bx))} ${LOS + 2} l ${hx < 600 ? -14 : 14} -22`, 'block');
        focus = { x: Math.min(690, Math.max(510, bx)), y: LOS };
      }
      if ((p.yards || 0) <= 0 && p.kind === 'rush') label(hx + 18, LOS - 4, 'STUFFED');
      break;
    }
    case 'pass': case 'int': {
      const side = p.side === 'left' ? -1 : p.side === 'right' ? 1 : 0;
      const wr = side < 0 ? { x: 420, y: LOS + 12 } : side > 0 ? { x: 790, y: LOS + 12 } : { x: 722, y: LOS + 16 };
      const depthY = p.depth === 'deep' ? 228 : LOS - 40;
      const breakX = side === 0 ? 600 : wr.x - side * 70;
      const catchPt = { x: breakX, y: depthY };
      arrow(`M${wr.x} ${wr.y - 14} L ${wr.x} ${depthY + 18} L ${catchPt.x} ${catchPt.y}`);
      arrow(`M${qb.x} ${qb.y - 10} l 0 14`, 'drop');
      dash(`M${qb.x} ${qb.y - 14} Q ${(qb.x + catchPt.x) / 2} ${Math.min(qb.y, catchPt.y) - 60} ${catchPt.x} ${catchPt.y}`);
      if (p.kind === 'int') { X(catchPt.x, catchPt.y + 10, 'hot'); arrow(`M${catchPt.x} ${catchPt.y + 16} l ${-side * 40 || 40} 70`, 'hot'); label(catchPt.x + 16, catchPt.y - 6, 'PICKED'); }
      else if (!p.complete) label(catchPt.x + 14, catchPt.y - 6, 'INCOMPLETE');
      focus = p.complete ? catchPt : { x: 600, y: LOS + 14 };
      break;
    }
    case 'sack': {
      arrow(`M670 ${LOS - 20} C 720 ${LOS + 10}, 690 ${qb.y}, ${qb.x + 14} ${qb.y - 6}`, 'hot');
      label(qb.x + 26, qb.y + 22, 'SACK');
      focus = { x: 680, y: LOS + 10 };
      break;
    }
    case 'punt': case 'kickoff': case 'fg': case 'xp': {
      g.innerHTML = '';
      const start = p.kind === 'kickoff' ? { x: 600, y: 400 } : { x: 600, y: 380 };
      O(start.x, start.y);
      dash(`M${start.x} ${start.y - 10} Q 640 120 ${p.kind === 'fg' || p.kind === 'xp' ? 600 : 760} ${p.kind === 'fg' || p.kind === 'xp' ? 214 : 232}`);
      label(612, start.y + 4, p.kind === 'fg' ? (p.good ? 'IT\'S GOOD' : 'NO GOOD') : p.kind.toUpperCase());
      focus = start;
      break;
    }
    default:
      break;
  }
  if (p.td) label(600, 226, 'TOUCHDOWN');
  return focus;
}
