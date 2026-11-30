// Tori's fixed cast, drawn in code so they look the SAME in every episode, whatever the AI writes.
// The AI writer only chooses who is on screen, where they stand and how they feel. Backgrounds are the AI's.
//
// Each character is drawn standing on the ground line (y = 640 on a 1280x720 frame) and centred on x.

const CAST = {
  ada: { name: 'Ada', kid: true, skin: '#8A5A3B', hair: '#22140C', top: '#FFC93C', trim: '#FF6B4A', bottom: '#FFC93C' },
  tunde: { name: 'Tunde', kid: true, skin: '#6B4226', hair: '#1A0F09', top: '#4C8DF6', trim: '#123E80', bottom: '#1E1B4B' },
  mama: { name: 'Mama', kid: false, skin: '#7A4B2E', hair: '#22140C', top: '#1FA463', trim: '#FFC93C', bottom: '#137A45', gele: '#FF6B4A' },
  baba: { name: 'Baba', kid: false, skin: '#5E3B26', hair: '#D9D6CF', top: '#DCEBFF', trim: '#4C8DF6', bottom: '#DCEBFF', cap: '#1E1B4B' },
};

const MOODS = ['happy', 'talking', 'thinking', 'surprised', 'sad'];

function eyes(mood, cx, cy, s) {
  const dx = 16 * s;
  const ink = '#1B110B';
  if (mood === 'happy') {
    return `<path d="M${cx - dx - 7 * s} ${cy + 2 * s}q${7 * s} -${9 * s} ${14 * s} 0M${cx + dx - 7 * s} ${cy + 2 * s}q${7 * s} -${9 * s} ${14 * s} 0" stroke="${ink}" stroke-width="${4 * s}" fill="none" stroke-linecap="round"/>`;
  }
  if (mood === 'surprised') {
    return `<circle cx="${cx - dx}" cy="${cy}" r="${7 * s}" fill="#fff"/><circle cx="${cx + dx}" cy="${cy}" r="${7 * s}" fill="#fff"/><circle cx="${cx - dx}" cy="${cy}" r="${4 * s}" fill="${ink}"/><circle cx="${cx + dx}" cy="${cy}" r="${4 * s}" fill="${ink}"/>`;
  }
  if (mood === 'thinking') {
    return `<circle cx="${cx - dx + 3 * s}" cy="${cy - 3 * s}" r="${4.5 * s}" fill="${ink}"/><circle cx="${cx + dx + 3 * s}" cy="${cy - 3 * s}" r="${4.5 * s}" fill="${ink}"/><path d="M${cx - dx - 8 * s} ${cy - 13 * s}l${14 * s} ${3 * s}" stroke="${ink}" stroke-width="${3.5 * s}" stroke-linecap="round"/>`;
  }
  if (mood === 'sad') {
    return `<circle cx="${cx - dx}" cy="${cy + 2 * s}" r="${4.5 * s}" fill="${ink}"/><circle cx="${cx + dx}" cy="${cy + 2 * s}" r="${4.5 * s}" fill="${ink}"/><path d="M${cx - dx - 8 * s} ${cy - 8 * s}l${12 * s} -${5 * s}M${cx + dx + 8 * s} ${cy - 8 * s}l-${12 * s} -${5 * s}" stroke="${ink}" stroke-width="${3.5 * s}" stroke-linecap="round"/>`;
  }
  return `<circle cx="${cx - dx}" cy="${cy}" r="${5 * s}" fill="${ink}"/><circle cx="${cx + dx}" cy="${cy}" r="${5 * s}" fill="${ink}"/><circle cx="${cx - dx + 1.5 * s}" cy="${cy - 1.5 * s}" r="${1.6 * s}" fill="#fff"/><circle cx="${cx + dx + 1.5 * s}" cy="${cy - 1.5 * s}" r="${1.6 * s}" fill="#fff"/>`;
}

function mouth(mood, cx, cy, s) {
  const ink = '#1B110B';
  if (mood === 'happy') return `<path d="M${cx - 13 * s} ${cy}q${13 * s} ${14 * s} ${26 * s} 0z" fill="#5A1A10"/>`;
  if (mood === 'talking') return `<ellipse cx="${cx}" cy="${cy + 3 * s}" rx="${9 * s}" ry="${7 * s}" fill="#5A1A10"/>`;
  if (mood === 'surprised') return `<ellipse cx="${cx}" cy="${cy + 4 * s}" rx="${6 * s}" ry="${8 * s}" fill="#5A1A10"/>`;
  if (mood === 'sad') return `<path d="M${cx - 11 * s} ${cy + 8 * s}q${11 * s} -${10 * s} ${22 * s} 0" stroke="${ink}" stroke-width="${3.5 * s}" fill="none" stroke-linecap="round"/>`;
  return `<path d="M${cx - 9 * s} ${cy + 4 * s}h${16 * s}" stroke="${ink}" stroke-width="${3.5 * s}" stroke-linecap="round"/>`;
}

// One character as an SVG <g>. x = centre, scale 1 = normal size.
function drawCharacter(id, { x = 640, mood = 'talking', speaking = false, scale = 1 } = {}) {
  const c = CAST[id];
  if (!c) return '';
  if (!MOODS.includes(mood)) mood = 'talking';
  const s = (c.kid ? 0.85 : 1.08) * scale;
  const ground = 640;
  const headR = 46 * s;
  const bodyH = 150 * s;
  const legH = 60 * s;
  const headCy = ground - legH - bodyH - headR + 10 * s;
  const bodyTop = headCy + headR - 6 * s;
  let out = `<g>`;
  // soft ground shadow
  out += `<ellipse cx="${x}" cy="${ground + 4}" rx="${70 * s}" ry="${10 * s}" fill="#000" opacity="0.12"/>`;
  // legs
  out += `<rect x="${x - 26 * s}" y="${ground - legH - 4}" width="${18 * s}" height="${legH + 4}" rx="${8 * s}" fill="${c.skin}"/>`;
  out += `<rect x="${x + 8 * s}" y="${ground - legH - 4}" width="${18 * s}" height="${legH + 4}" rx="${8 * s}" fill="${c.skin}"/>`;
  out += `<rect x="${x - 32 * s}" y="${ground - 10 * s}" width="${28 * s}" height="${12 * s}" rx="${6 * s}" fill="#1E1B4B"/>`;
  out += `<rect x="${x + 4 * s}" y="${ground - 10 * s}" width="${28 * s}" height="${12 * s}" rx="${6 * s}" fill="#1E1B4B"/>`;
  // arms (one raised when speaking)
  const armY = bodyTop + 22 * s;
  out += `<rect x="${x - 66 * s}" y="${armY - 8 * s}" width="${22 * s}" height="${100 * s}" rx="${11 * s}" fill="${c.skin}" transform="rotate(${speaking ? 24 : 10} ${x - 55 * s} ${armY})"/>`;
  out += `<rect x="${x + 44 * s}" y="${armY - 8 * s}" width="${22 * s}" height="${100 * s}" rx="${11 * s}" fill="${c.skin}" transform="rotate(${speaking ? -150 : -10} ${x + 55 * s} ${armY})"/>`;
  // body
  if (c.kid && id === 'ada') {
    out += `<path d="M${x - 50 * s} ${bodyTop}h${100 * s}l${26 * s} ${bodyH}h-${152 * s}z" fill="${c.top}"/>`;
    out += `<path d="M${x - 24 * s} ${bodyTop}q${24 * s} ${26 * s} ${48 * s} 0" stroke="${c.trim}" stroke-width="${8 * s}" fill="none"/>`;
    out += `<rect x="${x - 70 * s}" y="${bodyTop + bodyH - 18 * s}" width="${140 * s}" height="${12 * s}" fill="${c.trim}"/>`;
  } else if (c.kid) {
    out += `<rect x="${x - 56 * s}" y="${bodyTop}" width="${112 * s}" height="${bodyH * 0.62}" rx="${22 * s}" fill="${c.top}"/>`;
    out += `<rect x="${x - 52 * s}" y="${bodyTop + bodyH * 0.55}" width="${104 * s}" height="${bodyH * 0.45}" rx="${12 * s}" fill="${c.bottom}"/>`;
    out += `<circle cx="${x}" cy="${bodyTop + 30 * s}" r="${9 * s}" fill="${c.trim}"/>`;
  } else if (id === 'mama') {
    out += `<path d="M${x - 58 * s} ${bodyTop}h${116 * s}l${10 * s} ${bodyH * 0.5}h-${136 * s}z" fill="${c.top}"/>`;
    out += `<path d="M${x - 64 * s} ${bodyTop + bodyH * 0.48}h${128 * s}l${14 * s} ${bodyH * 0.52 + 4}h-${156 * s}z" fill="${c.bottom}"/>`;
    for (let i = 0; i < 4; i++) out += `<circle cx="${x - 45 * s + i * 30 * s}" cy="${bodyTop + bodyH * 0.78}" r="${8 * s}" fill="${c.trim}"/>`;
  } else {
    out += `<path d="M${x - 70 * s} ${bodyTop}h${140 * s}l${20 * s} ${bodyH + 4}h-${180 * s}z" fill="${c.top}"/>`;
    out += `<path d="M${x - 20 * s} ${bodyTop + 10 * s}v${60 * s}M${x + 20 * s} ${bodyTop + 10 * s}v${60 * s}" stroke="${c.trim}" stroke-width="${5 * s}"/>`;
  }
  // neck + head
  out += `<rect x="${x - 12 * s}" y="${headCy + headR - 12 * s}" width="${24 * s}" height="${22 * s}" fill="${c.skin}"/>`;
  out += `<circle cx="${x}" cy="${headCy}" r="${headR}" fill="${c.skin}"/>`;
  // ears
  out += `<circle cx="${x - headR}" cy="${headCy + 4 * s}" r="${9 * s}" fill="${c.skin}"/><circle cx="${x + headR}" cy="${headCy + 4 * s}" r="${9 * s}" fill="${c.skin}"/>`;
  // hair / headwear
  if (id === 'ada') {
    out += `<path d="M${x - headR} ${headCy - 4 * s}a${headR} ${headR} 0 0 1 ${headR * 2} 0q-${headR} -${26 * s} -${headR * 2} 0z" fill="${c.hair}"/>`;
    out += `<circle cx="${x - headR + 4 * s}" cy="${headCy - headR + 6 * s}" r="${18 * s}" fill="${c.hair}"/><circle cx="${x + headR - 4 * s}" cy="${headCy - headR + 6 * s}" r="${18 * s}" fill="${c.hair}"/>`;
    out += `<rect x="${x - headR - 6 * s}" y="${headCy - headR + 14 * s}" width="${16 * s}" height="${7 * s}" rx="${3 * s}" fill="${c.trim}"/><rect x="${x + headR - 10 * s}" y="${headCy - headR + 14 * s}" width="${16 * s}" height="${7 * s}" rx="${3 * s}" fill="${c.trim}"/>`;
  } else if (id === 'tunde') {
    out += `<path d="M${x - headR + 2 * s} ${headCy - 6 * s}a${headR - 2 * s} ${headR - 2 * s} 0 0 1 ${(headR - 2 * s) * 2} 0q-${headR} -${14 * s} -${(headR - 2 * s) * 2} 0z" fill="${c.hair}"/>`;
  } else if (id === 'mama') {
    out += `<path d="M${x - headR - 14 * s} ${headCy - 8 * s}q${headR + 14 * s} -${headR * 2.1} ${(headR + 14 * s) * 2} 0q-${headR + 14 * s} -${18 * s} -${(headR + 14 * s) * 2} 0z" fill="${c.gele}"/>`;
    out += `<path d="M${x + headR - 6 * s} ${headCy - headR - 4 * s}l${30 * s} -${22 * s}l-${4 * s} ${30 * s}z" fill="${c.gele}"/>`;
  } else if (id === 'baba') {
    out += `<path d="M${x - headR + 4 * s} ${headCy - 18 * s}h${(headR - 4 * s) * 2}l-${8 * s} -${34 * s}h-${(headR - 12 * s) * 2}z" fill="${c.cap}"/>`;
    out += `<path d="M${x - 28 * s} ${headCy + 22 * s}q${28 * s} ${44 * s} ${56 * s} 0q-${28 * s} ${14 * s} -${56 * s} 0z" fill="${c.hair}"/>`;
  }
  out += eyes(mood, x, headCy - 2 * s, s);
  out += mouth(mood, x, headCy + 20 * s, s);
  // cheeks
  out += `<circle cx="${x - 28 * s}" cy="${headCy + 14 * s}" r="${7 * s}" fill="#FF6B4A" opacity="0.25"/><circle cx="${x + 28 * s}" cy="${headCy + 14 * s}" r="${7 * s}" fill="#FF6B4A" opacity="0.25"/>`;
  if (mood === 'thinking') out += `<g fill="#fff" stroke="#1E1B4B" stroke-width="3"><circle cx="${x + 70 * s}" cy="${headCy - 60 * s}" r="${8 * s}"/><circle cx="${x + 92 * s}" cy="${headCy - 88 * s}" r="${13 * s}"/></g>`;
  out += `</g>`;
  return out;
}

module.exports = { CAST, MOODS, drawCharacter };
