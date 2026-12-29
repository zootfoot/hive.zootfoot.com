// Which bees have the yellow border every gifted bee has. The model often calls Buoyant and Tadpole gifted without it.
// The limit is low because combo frames and radiation hide most of some borders. In a steep view a gifted neighbor's
// border can be enough to pass, and then the model's answer stands.
function ringOffsets(inner, outer) {
  const S = 64;
  const apothem = (S / 2 / 1.06) * (Math.sqrt(3) / 2);
  const ring = [];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = Math.abs(x + 0.5 - S / 2);
      const dy = Math.abs(y + 0.5 - S / 2);
      const edge = Math.max(dy, (dx * Math.sqrt(3) + dy) / 2) / apothem;
      if (edge > inner && edge < outer) ring.push((y * S + x) * 3);
    }
  }
  return ring;
}

const RING = ringOffsets(0.6, 0.95);
const RIM = ringOffsets(0.72, 0.95);
const CELL_BYTES = 64 * 64 * 3;

function refLight(buf) {
  const light = [];
  for (let i = 0; i < 50; i++)
    for (const p of RING) light.push(Math.max(buf[i * CELL_BYTES + p], buf[i * CELL_BYTES + p + 1]));
  return light.sort((a, b) => a - b)[Math.floor(light.length * 0.95)];
}

// How much of each cell's rim is yellow, from 0 to 1.
function yellowRims(buf, minGreen, maxBlue) {
  // Compared with the brightest parts of this picture, so a dark screenshot works too.
  const bright = 0.6 * refLight(buf);
  return Array.from({ length: 50 }, (_, i) => {
    const base = i * CELL_BYTES;
    let yellow = 0;
    for (const p of RING) {
      const r = buf[base + p],
        g = buf[base + p + 1],
        b = buf[base + p + 2];
      const low = Math.min(r, g);
      if (low > bright && g > minGreen * r && b < maxBlue * low) yellow++;
    }
    return yellow / RING.length;
  });
}

export const goldBorders = (buf) => yellowRims(buf, 0.82, 0.45).map((share) => share >= 0.025);

// The lowest chance that a bee is gifted, from how much of the pure yellow border shows. The model sometimes misses it
// under a combo frame. Of 194 labeled ungifted bees that aren't Epic, one had over 1.2% (5.5%, in a steep view).
// Epic bees are yellow themselves, so for those it only says to check.
export function giftedFloor(buf, epic) {
  const gold = goldBorders(buf);
  return yellowRims(buf, 0.9, 0.3).map((share, i) => {
    if (epic[i]) return gold[i] ? 0.5 : 0;
    return share >= 0.06 ? 0.95 : share >= 0.03 ? 0.5 : 0;
  });
}

// Cells where a combo frame (dark outline + colored band) covers the hex rim and hides whether the bee is gifted.
export function framedBorders(buf) {
  const p95 = refLight(buf);
  if (p95 < 20) return Array(50).fill(false);
  return Array.from({ length: 50 }, (_, i) => {
    const base = i * CELL_BYTES;
    let dark = 0,
      colored = 0;
    for (const p of RIM) {
      const r = buf[base + p],
        g = buf[base + p + 1],
        b = buf[base + p + 2];
      const mx = Math.max(r, g, b),
        mn = Math.min(r, g, b);
      if (mx < 0.42 * p95) dark++;
      else if ((b > 0.7 * mx && mx - mn > 25) || (g > r + 20 && g > b + 15)) colored++;
    }
    return (dark >= 0.1 * RIM.length && colored >= 0.12 * RIM.length) || dark >= 0.18 * RIM.length;
  });
}
