/**
 * Hive screenshot scanner: locates the hex grid in the browser and classifies slots via /api/classify.
 *
 *   1. Locates the 5-column staggered BSS honeycomb grid via multi-scale hex-ring matching.
 *   2. Fits an 8-DOF perspective homography (iterative lattice growing + full-hive verification).
 *   3. Extracts 50 rectified 64x64 cell crops (3-shift TTA) and sends them to POST /api/classify.
 */

const CANON_R = 50.0;
const CANON_PITCH = Math.sqrt(3) * CANON_R;
const CANON_PAD = 40.0;
const CANON_W = Math.round(8 * CANON_R + 2 * CANON_PAD); // 480
const CANON_H = Math.round(10.5 * CANON_PITCH + 2 * CANON_PAD); // 989

function canonCenter(c, r) {
  return [
    CANON_PAD + CANON_R + 1.5 * CANON_R * (c - 1),
    CANON_H - CANON_PAD - CANON_PITCH * (r - (c % 2 === 1 ? 0.5 : 0.0))
  ];
}

const CANON_CENTERS = [];
for (let r = 1; r <= 10; r++) {
  for (let c = 1; c <= 5; c++) {
    CANON_CENTERS.push({ c, r, pt: canonCenter(c, r) });
  }
}

const CANON_CORNERS = [
  [CANON_PAD, CANON_PAD],
  [CANON_W - CANON_PAD, CANON_PAD],
  [CANON_W - CANON_PAD, CANON_H - CANON_PAD],
  [CANON_PAD, CANON_H - CANON_PAD]
];

// --- Linear Algebra & 8-DOF Projective Homography ---

function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    }
    if (Math.abs(M[piv][col]) < 1e-12) return null;
    if (piv !== col) [M[col], M[piv]] = [M[piv], M[col]];
    const div = M[col][col];
    for (let k = col; k <= n; k++) M[col][k] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k];
    }
  }
  return M.map((row) => row[n]);
}

/** Fit 3x3 homography H mapping src[i] -> dst[i] via normalized least-squares DLT. */
function fitHomography(src, dst) {
  const n = src.length;
  if (n < 4) return null;
  // Normalize coordinates for numerical stability
  const norm = (pts) => {
    let mx = 0,
      my = 0;
    for (const [x, y] of pts) {
      mx += x;
      my += y;
    }
    mx /= n;
    my /= n;
    let d = 0;
    for (const [x, y] of pts) d += Math.hypot(x - mx, y - my);
    const s = d > 1e-6 ? (Math.SQRT2 * n) / d : 1;
    return { pts: pts.map(([x, y]) => [(x - mx) * s, (y - my) * s]), mx, my, s };
  };
  const ns = norm(src),
    nd = norm(dst);
  // Normal equations A^T A h = A^T b (8 unknowns, h_22 = 1)
  const ATA = Array.from({ length: 8 }, () => new Float64Array(8));
  const ATb = new Float64Array(8);
  const accum = (row, rhs) => {
    for (let i = 0; i < 8; i++) {
      ATb[i] += row[i] * rhs;
      for (let j = i; j < 8; j++) ATA[i][j] += row[i] * row[j];
    }
  };
  for (let i = 0; i < n; i++) {
    const [x, y] = ns.pts[i];
    const [u, v] = nd.pts[i];
    accum([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    accum([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  for (let i = 0; i < 8; i++) for (let j = 0; j < i; j++) ATA[i][j] = ATA[j][i];
  const h = solveLinear(
    ATA.map((r) => Array.from(r)),
    Array.from(ATb)
  );
  if (!h) return null;
  const Hn = [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1]
  ];
  // Denormalize: H = inv(Td) * Hn * Ts
  const Ts = [
    [ns.s, 0, -ns.s * ns.mx],
    [0, ns.s, -ns.s * ns.my],
    [0, 0, 1]
  ];
  const TdInv = [
    [1 / nd.s, 0, nd.mx],
    [0, 1 / nd.s, nd.my],
    [0, 0, 1]
  ];
  return matMul3(matMul3(TdInv, Hn), Ts);
}

function matMul3(A, B) {
  const C = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0]
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      C[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
    }
  }
  return C;
}

function applyH(H, x, y) {
  const w = H[2][0] * x + H[2][1] * y + H[2][2];
  if (Math.abs(w) < 1e-9) return [0, 0];
  return [(H[0][0] * x + H[0][1] * y + H[0][2]) / w, (H[1][0] * x + H[1][1] * y + H[1][2]) / w];
}

function fitHomographyRansac(src, dst, thresh) {
  const n = src.length;
  if (n < 4) return { H: null, inliers: [] };
  if (n === 4) {
    const H = fitHomography(src, dst);
    return { H, inliers: H ? [0, 1, 2, 3] : [] };
  }
  let bestInliers = [];
  let bestH = null;
  // Deterministic seeded PRNG for reproducible RANSAC
  let seed = 1337;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const trials = Math.min(180, n * 6);
  for (let t = 0; t < trials; t++) {
    const pick = new Set();
    while (pick.size < 4) pick.add(Math.floor(rand() * n));
    const idx = Array.from(pick);
    const H = fitHomography(
      idx.map((i) => src[i]),
      idx.map((i) => dst[i])
    );
    if (!H) continue;
    const inliers = [];
    for (let i = 0; i < n; i++) {
      const [px, py] = applyH(H, src[i][0], src[i][1]);
      if (Math.hypot(px - dst[i][0], py - dst[i][1]) <= thresh) inliers.push(i);
    }
    if (inliers.length > bestInliers.length) {
      bestInliers = inliers;
      bestH = H;
    }
  }
  if (bestInliers.length >= 6) {
    const ref = fitHomography(
      bestInliers.map((i) => src[i]),
      bestInliers.map((i) => dst[i])
    );
    if (ref) bestH = ref;
  }
  return { H: bestH, inliers: bestInliers };
}

// --- Stage 1: Fast Pure-JS Multi-Scale Honeycomb Rim Detector ---

function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 30; // OpenCV scale [0..180)
    if (h < 0) h += 180;
  }
  const s = max > 0 ? (d / max) * 255 : 0;
  return [h, s, max];
}

function buildRimScoreMap(rgba, W, H) {
  const rim = new Float32Array(W * H);
  for (let i = 0, p = 0; i < W * H; i++, p += 4) {
    const [h, s, v] = rgbToHsv(rgba[p], rgba[p + 1], rgba[p + 2]);
    const hSc = Math.max(0, Math.min(1, 1 - Math.max(0, Math.abs(h - 19.5) - 5.5) / 5.5));
    const sSc = Math.max(0, Math.min(1, (s - 85) / 70));
    const vSc = Math.max(0, Math.min(1, (v - 50) / 55));
    let val = hSc * sSc * vSc;
    if (h > 25 && v > 225) val *= 0.35; // Downweight bright flat yellow walls & Epic faces
    rim[i] = val;
  }
  return rim;
}

/** Precompute sparse sampling offsets for a flat-top hex ring (+1 on rim, -1 on interior). */
function hexRingOffsets(radius, aspectX) {
  const ringPts = [];
  const innerPts = [];
  // 36 points along the 6 hex sides (6 per side) at r=0.95*R
  const verts = Array.from({ length: 6 }, (_, k) => {
    const a = (k * Math.PI) / 3;
    return [radius * 0.95 * aspectX * Math.cos(a), radius * 0.95 * Math.sin(a)];
  });
  for (let k = 0; k < 6; k++) {
    const [x0, y0] = verts[k],
      [x1, y1] = verts[(k + 1) % 6];
    for (let t = 0; t < 6; t++) {
      const f = (t + 0.5) / 6;
      ringPts.push([Math.round(x0 + (x1 - x0) * f), Math.round(y0 + (y1 - y0) * f)]);
    }
  }
  // 25 interior points inside r <= 0.52*R
  innerPts.push([0, 0]);
  for (const frac of [0.28, 0.5]) {
    const cnt = frac < 0.4 ? 8 : 16;
    for (let k = 0; k < cnt; k++) {
      const a = (k / cnt) * Math.PI * 2;
      innerPts.push([Math.round(radius * frac * aspectX * Math.cos(a)), Math.round(radius * frac * Math.sin(a))]);
    }
  }
  return { ringPts, innerPts };
}

function detectHexCandidatesMultiscale(canvas) {
  const W0 = canvas.width,
    H0 = canvas.height;
  const scale = Math.min(1.0, 480.0 / Math.max(W0, H0));
  const W = Math.max(32, Math.round(W0 * scale));
  const H = Math.max(32, Math.round(H0 * scale));
  const work = document.createElement('canvas');
  work.width = W;
  work.height = H;
  const ctx = work.getContext('2d');
  ctx.drawImage(canvas, 0, 0, W, H);
  const rgba = ctx.getImageData(0, 0, W, H).data;
  const rim = buildRimScoreMap(rgba, W, H);

  const minR = Math.max(8, Math.min(W, H) * 0.036);
  let maxR = Math.min(W / 5.6, H / 11.0);
  if (maxR < minR + 2) maxR = Math.min(W, H) * 0.14;
  const radii = Array.from({ length: 10 }, (_, i) => minR * Math.pow(maxR / minR, i / 9));

  const results = [];
  const step = 2;
  const gW = Math.floor(W / step),
    gH = Math.floor(H / step);

  for (const r of radii) {
    let bestAxSc = -1,
      bestAxPts = null;
    const padX = Math.ceil(r * 1.1),
      padY = Math.ceil(r * 1.0);
    for (const ax of [1.0, 0.85]) {
      const { ringPts, innerPts } = hexRingOffsets(r, ax);
      const invR = 1 / ringPts.length,
        invI = 1 / innerPts.length;
      const resp = new Float32Array(gW * gH);
      let maxV = 0;

      for (let gy = Math.ceil(padY / step); gy < Math.floor((H - padY) / step); gy++) {
        const y = gy * step;
        for (let gx = Math.ceil(padX / step); gx < Math.floor((W - padX) / step); gx++) {
          const x = gx * step;
          let sRing = 0,
            sIn = 0;
          for (let k = 0; k < ringPts.length; k++) sRing += rim[(y + ringPts[k][1]) * W + (x + ringPts[k][0])];
          for (let k = 0; k < innerPts.length; k++) sIn += rim[(y + innerPts[k][1]) * W + (x + innerPts[k][0])];
          const val = sRing * invR - sIn * invI;
          resp[gy * gW + gx] = val;
          if (val > maxV) maxV = val;
        }
      }
      if (maxV < 0.24) continue;
      const thresh = Math.max(0.2, maxV * 0.44);
      const nmsR = Math.max(3, Math.round((r * 0.7) / step));
      const peaks = [];
      for (let gy = 1; gy < gH - 1; gy++) {
        for (let gx = 1; gx < gW - 1; gx++) {
          const v = resp[gy * gW + gx];
          if (v <= thresh) continue;
          let isMax = true;
          for (let dy = -nmsR; dy <= nmsR && isMax; dy++) {
            const ny = gy + dy;
            if (ny < 0 || ny >= gH) continue;
            for (let dx = -nmsR; dx <= nmsR; dx++) {
              const nx = gx + dx;
              if (nx < 0 || nx >= gW) continue;
              if (resp[ny * gW + nx] > v) {
                isMax = false;
                break;
              }
            }
          }
          if (isMax) peaks.push([(gx * step) / scale, (gy * step) / scale, v]);
        }
      }
      if (peaks.length < 10) continue;
      peaks.sort((a, b) => b[2] - a[2]);
      const kept = peaks.slice(0, 90);
      const top32 = kept.slice(0, Math.min(32, kept.length));
      const sc = (top32.reduce((s, p) => s + p[2], 0) / top32.length) * Math.min(1, kept.length / 24);
      if (sc > bestAxSc) {
        bestAxSc = sc;
        bestAxPts = kept;
      }
    }
    if (bestAxPts) results.push({ sc: bestAxSc, pts: bestAxPts, rFull: r / scale });
  }

  results.sort((a, b) => b.sc - a.sc);
  const chosen = [];
  for (const item of results) {
    if (chosen.every((prev) => Math.abs(item.rFull - prev.rFull) / Math.max(1, prev.rFull) > 0.1)) {
      chosen.push(item);
    }
    if (chosen.length >= 5) break;
  }
  return { chosen, rim, W, H, scale };
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function pickHiveCluster(pts, rEst, W, H) {
  const n = pts.length;
  const expPitch = rEst * Math.sqrt(3);
  const nn = [];
  for (let i = 0; i < n; i++) {
    let best = 1e9;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
      if (d < best) best = d;
    }
    if (best > 0.65 * expPitch && best < 1.45 * expPitch) nn.push(best);
  }
  let pitch = nn.length >= 6 ? median(nn) : expPitch;
  const linkR = pitch * 1.45;
  const vis = new Uint8Array(n);
  let bestComp = null,
    bestScore = -1;
  for (let i = 0; i < n; i++) {
    if (vis[i]) continue;
    const comp = [],
      q = [i];
    vis[i] = 1;
    while (q.length) {
      const u = q.shift();
      comp.push(u);
      for (let v = 0; v < n; v++) {
        if (!vis[v] && Math.hypot(pts[u][0] - pts[v][0], pts[u][1] - pts[v][1]) <= linkR) {
          vis[v] = 1;
          q.push(v);
        }
      }
    }
    if (comp.length < 8) continue;
    let cx = 0,
      minX = 1e9,
      maxX = -1e9,
      sumV = 0;
    for (const idx of comp) {
      cx += pts[idx][0];
      sumV += pts[idx][2];
      if (pts[idx][0] < minX) minX = pts[idx][0];
      if (pts[idx][0] > maxX) maxX = pts[idx][0];
    }
    cx /= comp.length;
    const centerBonus = Math.max(0.3, 1 - (0.72 * Math.abs(cx - W * 0.5)) / (W * 0.5));
    const touchesSide = minX < W * 0.025 || maxX > W * 0.975;
    const sidePen = touchesSide && comp.length < 34 && W > H * 0.9 ? 0.52 : 1.0;
    const sc = sumV * centerBonus * sidePen;
    if (sc > bestScore) {
      bestScore = sc;
      bestComp = comp;
    }
  }
  if (!bestComp) return { cluster: pts, pitch };
  const cluster = bestComp.map((i) => pts[i]);
  const subNn = [];
  for (let i = 0; i < cluster.length; i++) {
    let best = 1e9;
    for (let j = 0; j < cluster.length; j++) {
      if (i !== j) best = Math.min(best, Math.hypot(cluster[i][0] - cluster[j][0], cluster[i][1] - cluster[j][1]));
    }
    if (best > 0.65 * expPitch && best < 1.45 * expPitch) subNn.push(best);
  }
  if (subNn.length >= 6) pitch = median(subNn);
  return { cluster, pitch };
}

function growLatticeHomography(cluster, pitch) {
  const n = cluster.length;
  const cxMed = median(cluster.map((p) => p[0])),
    cyMed = median(cluster.map((p) => p[1]));
  let seed = 0,
    bestSeed = -1e9;
  for (let i = 0; i < n; i++) {
    let deg = 0;
    for (let j = 0; j < n; j++) {
      if (i !== j && Math.hypot(cluster[i][0] - cluster[j][0], cluster[i][1] - cluster[j][1]) < 1.38 * pitch) deg++;
    }
    const sc =
      deg + cluster[i][2] * 3 - (0.35 * Math.hypot(cluster[i][0] - cxMed, cluster[i][1] - cyMed)) / Math.max(1, pitch);
    if (sc > bestSeed) {
      bestSeed = sc;
      seed = i;
    }
  }

  // Estimate local lattice vectors around seed
  const local = cluster.filter((p) => Math.hypot(p[0] - cluster[seed][0], p[1] - cluster[seed][1]) <= 2.7 * pitch);
  const vecs = [];
  for (let i = 0; i < local.length; i++) {
    for (let j = 0; j < local.length; j++) {
      if (i === j) continue;
      const dx = local[j][0] - local[i][0],
        dy = local[j][1] - local[i][1];
      const d = Math.hypot(dx, dy);
      if (d > 0.62 * pitch && d < 1.42 * pitch) vecs.push([dx, dy, (Math.atan2(dy, dx) * 180) / Math.PI]);
    }
  }
  const clusterVec = (deg, tol, fb) => {
    const sel = vecs.filter(([, , a]) => {
      let diff = ((((a - deg + 180) % 360) + 360) % 360) - 180;
      return Math.abs(diff) <= tol;
    });
    return sel.length >= 2 ? [median(sel.map((v) => v[0])), median(sel.map((v) => v[1]))] : fb;
  };
  const eDown = clusterVec(90, 26, [0, pitch]);
  const eRu = clusterVec(-30, 28, [0.866 * pitch, -0.5 * pitch]);
  const eRd = clusterVec(30, 28, [0.866 * pitch, 0.5 * pitch]);
  const steps = [
    [eDown, [0, 2]],
    [
      [-eDown[0], -eDown[1]],
      [0, -2]
    ],
    [eRd, [1, 1]],
    [
      [-eRd[0], -eRd[1]],
      [-1, -1]
    ],
    [eRu, [1, -1]],
    [
      [-eRu[0], -eRu[1]],
      [-1, 1]
    ]
  ];

  let assigned = new Map([[seed, [0, 0]]]);
  const usedCell = new Map([['0,0', seed]]);
  const q = [[seed, 0]];
  const tol = 0.34 * pitch;
  while (q.length) {
    const [u, depth] = q.shift();
    if (depth >= 3) continue;
    const [uc, uy] = assigned.get(u);
    for (const [[vx, vy], [dc, dy]] of steps) {
      const px = cluster[u][0] + vx,
        py = cluster[u][1] + vy;
      let jBest = -1,
        dBest = tol;
      for (let j = 0; j < n; j++) {
        if (assigned.has(j)) continue;
        const d = Math.hypot(cluster[j][0] - px, cluster[j][1] - py);
        if (d < dBest) {
          dBest = d;
          jBest = j;
        }
      }
      if (jBest >= 0) {
        const key = uc + dc + ',' + (uy + dy);
        if (!usedCell.has(key)) {
          usedCell.set(key, jBest);
          assigned.set(jBest, [uc + dc, uy + dy]);
          q.push([jBest, depth + 1]);
        }
      }
    }
  }
  if (assigned.size < 6) return null;

  const relToXY = (c, y2) => [1.5 * CANON_R * c, 0.5 * CANON_PITCH * y2];
  const orderIdx = Array.from({ length: n }, (_, i) => i).sort((a, b) => cluster[b][2] - cluster[a][2]);

  for (let it = 0; it < 4; it++) {
    const src = [],
      dst = [];
    for (const [idx, [c, y2]] of assigned.entries()) {
      src.push(relToXY(c, y2));
      dst.push([cluster[idx][0], cluster[idx][1]]);
    }
    const { H: Hrel } = fitHomographyRansac(src, dst, Math.max(4, 0.22 * pitch));
    if (!Hrel) break;
    const cs = Array.from(assigned.values()).map((v) => v[0]);
    const ys = Array.from(assigned.values()).map((v) => v[1]);
    const cLo = Math.min(...cs) - 2,
      cHi = Math.max(...cs) + 2;
    const yLo = Math.min(...ys) - 4,
      yHi = Math.max(...ys) + 4;
    const sites = [];
    for (let c = cLo; c <= cHi; c++) {
      for (let y2 = yLo; y2 <= yHi; y2++) {
        if ((c + y2) % 2 !== 0) continue;
        const [sx, sy] = relToXY(c, y2);
        sites.push({ key: [c, y2], id: c + ',' + y2, pt: applyH(Hrel, sx, sy) });
      }
    }
    const nextMap = new Map();
    const usedK = new Set();
    for (const idx of orderIdx) {
      let bestS = null,
        bestD = 0.34 * pitch;
      for (const s of sites) {
        const d = Math.hypot(s.pt[0] - cluster[idx][0], s.pt[1] - cluster[idx][1]);
        if (d < bestD) {
          bestD = d;
          bestS = s;
        }
      }
      if (bestS && !usedK.has(bestS.id)) {
        usedK.add(bestS.id);
        nextMap.set(idx, bestS.key);
      }
    }
    if (nextMap.size >= assigned.size) assigned = nextMap;
  }
  if (assigned.size < 8) return null;

  // Anchor relative lattice to canonical (c=1..5, r=1..10)
  const allCols = Array.from(assigned.values()).map((v) => v[0]);
  const minC = Math.min(...allCols),
    maxC = Math.max(...allCols);
  let bestC0 = minC,
    bestSc = -1;
  for (let c0 = minC; c0 <= Math.max(minC, maxC - 4); c0++) {
    let sc = 0;
    for (const [idx, [c]] of assigned.entries()) if (c >= c0 && c <= c0 + 4) sc += cluster[idx][2];
    if (sc > bestSc) {
      bestSc = sc;
      bestC0 = c0;
    }
  }
  let inCols = [];
  for (const [idx, [c, y2]] of assigned.entries()) {
    if (c >= bestC0 && c <= bestC0 + 4) inCols.push([idx, c - bestC0 + 1, y2]);
  }
  if (inCols.length < 8) return null;

  let oddY = inCols.filter((x) => x[1] % 2 === 1).map((x) => x[2]);
  let evenY = inCols.filter((x) => x[1] % 2 === 0).map((x) => x[2]);
  let y2BotOdd = oddY.length ? Math.max(...oddY) : Math.max(...evenY) + 1;
  if (evenY.length && Math.max(...evenY) > y2BotOdd) {
    const seenC = new Set(inCols.map((x) => x[1]));
    if (seenC.size <= 4) {
      const shift = !seenC.has(5) ? 1 : -1;
      inCols = inCols.map(([i, c, y]) => [i, c + shift, y]).filter((x) => x[1] >= 1 && x[1] <= 5);
      oddY = inCols.filter((x) => x[1] % 2 === 1).map((x) => x[2]);
      evenY = inCols.filter((x) => x[1] % 2 === 0).map((x) => x[2]);
      y2BotOdd = oddY.length ? Math.max(...oddY) : Math.max(...evenY) + 1;
    } else {
      y2BotOdd = Math.max(...evenY) + 1;
    }
  }

  let bestPairs = [];
  for (const anchor of [y2BotOdd, y2BotOdd - 2]) {
    const cand = [];
    for (const [idx, c, y2] of inCols) {
      const baseY = c % 2 === 1 ? anchor : anchor - 1;
      if ((baseY - y2) % 2 !== 0) continue;
      const r = 1 + (baseY - y2) / 2;
      if (r >= 1 && r <= 10) cand.push([idx, c, r]);
    }
    if (cand.length > bestPairs.length) bestPairs = cand;
  }
  if (bestPairs.length < 8) return null;

  const srcFinal = bestPairs.map(([, c, r]) => canonCenter(c, r));
  const dstFinal = bestPairs.map(([idx]) => [cluster[idx][0], cluster[idx][1]]);
  const { H, inliers } = fitHomographyRansac(srcFinal, dstFinal, Math.max(4, 0.22 * pitch));
  if (!H) return null;
  return { H, inliers: inliers.length, matched: bestPairs.length };
}

// How much more honeycomb there is on the rims of these cells than inside them.
function rimContrast(rim, W, H, scale, M, cells) {
  let sRing = 0,
    nRing = 0,
    sIn = 0,
    nIn = 0;
  const ringOff = Array.from({ length: 12 }, (_, k) => {
    const a = (k / 12) * Math.PI * 2;
    return [CANON_R * 0.9 * Math.cos(a), CANON_R * 0.9 * Math.sin(a)];
  });
  const inOff = [
    [0, 0],
    [18, 0],
    [-18, 0],
    [0, 18],
    [0, -18]
  ];
  const sampleRim = (cx, cy) => {
    const [ix, iy] = applyH(M, cx, cy);
    const wx = Math.round(ix * scale),
      wy = Math.round(iy * scale);
    return wx >= 0 && wx < W && wy >= 0 && wy < H ? rim[wy * W + wx] : 0;
  };
  for (const {
    pt: [cx, cy]
  } of cells) {
    for (const [ox, oy] of ringOff) {
      sRing += sampleRim(cx + ox, cy + oy);
      nRing++;
    }
    for (const [ox, oy] of inOff) {
      sIn += sampleRim(cx + ox, cy + oy);
      nIn++;
    }
  }
  return sRing / nRing - sIn / nIn;
}

/** Verify candidate homography by sampling canonical hex rings & interiors on rim map. */
function verifyHomographyScore(rim, W, H, scale, M) {
  const corners = CANON_CORNERS.map(([x, y]) => applyH(M, x, y).map((v) => v * scale));
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  if (
    cross(corners[0], corners[1], corners[2]) <= 0 ||
    cross(corners[1], corners[2], corners[3]) <= 0 ||
    cross(corners[2], corners[3], corners[0]) <= 0 ||
    cross(corners[3], corners[0], corners[1]) <= 0
  )
    return -1;

  const wTop = Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]);
  const wBot = Math.hypot(corners[2][0] - corners[3][0], corners[2][1] - corners[3][1]);
  const hLeft = Math.hypot(corners[3][0] - corners[0][0], corners[3][1] - corners[0][1]);
  const hRight = Math.hypot(corners[2][0] - corners[1][0], corners[2][1] - corners[1][1]);
  const wAvg = 0.5 * (wTop + wBot),
    hAvg = 0.5 * (hLeft + hRight);
  if (wAvg < 28 || hAvg < 56) return -1;
  const ar = hAvg / wAvg;
  if (ar < 1.15 || ar > 4.0) return -1;
  if (
    Math.max(wTop, wBot) / Math.max(1, Math.min(wTop, wBot)) > 2.2 ||
    Math.max(hLeft, hRight) / Math.max(1, Math.min(hLeft, hRight)) > 2.2
  )
    return -1;

  const score = rimContrast(rim, W, H, scale, M, CANON_CENTERS);
  let inBounds = 0;
  for (const [x, y] of corners) {
    if (x >= -0.08 * W && x <= 1.08 * W && y >= -0.15 * H && y <= 1.08 * H) inBounds += 0.25;
  }
  return score * (0.5 + 0.5 * inBounds);
}

function detectHomographyJS(canvas) {
  const W0 = canvas.width,
    H0 = canvas.height;
  const { chosen, rim, W, H, scale } = detectHexCandidatesMultiscale(canvas);
  let bestM = null,
    bestScore = -1,
    bestInfo = { fallback: true, inliers: 0 };

  for (const item of chosen) {
    if (item.pts.length < 8) continue;
    const { cluster, pitch } = pickHiveCluster(item.pts, item.rFull, W0, H0);
    const fit = growLatticeHomography(cluster, pitch);
    if (!fit) continue;
    for (const dr of [0, -1, 1]) {
      const Tshift = [
        [1, 0, 0],
        [0, 1, dr * CANON_PITCH],
        [0, 0, 1]
      ];
      const Mcand = matMul3(fit.H, Tshift);
      const vscore = verifyHomographyScore(rim, W, H, scale, Mcand);
      const combined = vscore * (0.7 + 0.3 * Math.min(1, fit.inliers / 35));
      if (combined > bestScore) {
        bestScore = combined;
        bestM = Mcand;
        bestInfo = {
          fallback: false,
          inliers: fit.inliers,
          matched: fit.matched,
          vscore: Number(vscore.toFixed(3)),
          dr
        };
      }
    }
  }

  if (!bestM) {
    const fb = [
      [W0 * 0.04, H0 * 0.04],
      [W0 * 0.96, H0 * 0.04],
      [W0 * 0.96, H0 * 0.96],
      [W0 * 0.04, H0 * 0.96]
    ];
    bestM = fitHomography(CANON_CORNERS, fb);
    return { M: bestM, corners: fb, gridInfo: bestInfo };
  }
  // Hives fill from the bottom, so a bottom row without honeycomb means a part-filled top row was left out.
  const row = (n) => rimContrast(rim, W, H, scale, bestM, CANON_CENTERS.slice(n * 5, n * 5 + 5));
  if (row(0) < 0.58 * row(1)) {
    bestM = matMul3(bestM, [
      [1, 0, 0],
      [0, 1, -CANON_PITCH],
      [0, 0, 1]
    ]);
  }
  // A steep view can hide the lowest row from the initial lattice fit.
  const lower = matMul3(bestM, [
    [1, 0, 0],
    [0, 1, CANON_PITCH],
    [0, 0, 1]
  ]);
  const below = rimContrast(rim, W, H, scale, lower, CANON_CENTERS.slice(0, 5));
  if (below > Math.max(0.25, row(9) + 0.15, 0.58 * row(0))) bestM = lower;
  const corners = CANON_CORNERS.map(([x, y]) => applyH(bestM, x, y));
  return { M: bestM, corners, gridInfo: bestInfo };
}

// --- Stage 2: Extract rectified bee and detail crops ---

function extract50CropsRGB(rgba, W, H, M, shiftX = 0, shiftY = 0, detail = false) {
  const S = detail ? 112 : 64;
  const half = CANON_R * 1.06;
  const step = detail ? 1 : (2 * half) / S;
  const crops = new Uint8Array(50 * S * S * 3);

  for (let idx = 0; idx < 50; idx++) {
    const [cx, cy] = CANON_CENTERS[idx].pt;
    const baseOff = idx * S * S * 3;
    const xStart = cx - (detail ? 64 : half) + shiftX * step;
    const yStart = cy - (detail ? 40 : half) + shiftY * step;
    for (let py = 0; py < S; py++) {
      const canY = yStart + (py + 0.5) * step;
      for (let px = 0; px < S; px++) {
        const canX = xStart + (px + 0.5) * step;
        const [sx, sy] = applyH(M, canX, canY);
        const x0 = Math.max(0, Math.min(W - 1, Math.floor(sx)));
        const y0 = Math.max(0, Math.min(H - 1, Math.floor(sy)));
        const x1 = Math.min(W - 1, x0 + 1);
        const y1 = Math.min(H - 1, y0 + 1);
        const fx = Math.max(0, Math.min(1, sx - x0));
        const fy = Math.max(0, Math.min(1, sy - y0));
        const i00 = (y0 * W + x0) * 4,
          i10 = (y0 * W + x1) * 4;
        const i01 = (y1 * W + x0) * 4,
          i11 = (y1 * W + x1) * 4;
        const out = baseOff + (py * S + px) * 3;
        for (let ch = 0; ch < 3; ch++) {
          const top = rgba[i00 + ch] * (1 - fx) + rgba[i10 + ch] * fx;
          const bot = rgba[i01 + ch] * (1 - fx) + rgba[i11 + ch] * fx;
          crops[out + ch] = Math.round(top * (1 - fy) + bot * fy);
        }
      }
    }
  }
  return crops;
}

// --- Stage 3: Server-side ONNX Classification ---

/**
 * Detect hive layout from an HTMLImageElement or data URL.
 * Grid geometry runs locally; bee classification runs on POST /api/classify.
 */
export async function detectHiveInBrowser(imageSource, options = {}) {
  const { corners = null, classifyUrl = '/api/classify', onProgress = null } = options;

  const img =
    typeof imageSource === 'string'
      ? await new Promise((res, rej) => {
          const im = new Image();
          im.onload = () => res(im);
          im.onerror = rej;
          im.src = imageSource;
        })
      : imageSource;

  const canvas = document.createElement('canvas');
  const width = img.naturalWidth || img.width,
    height = img.naturalHeight || img.height;
  // Shrink big photos first: skipping most of their pixels turns the lines of a monitor into noise.
  const k = Math.min(1, 1600 / Math.max(width, height));
  canvas.width = Math.round(width * k);
  canvas.height = Math.round(height * k);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const fullRgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  if (onProgress) onProgress('Finding your hive…');
  let M, outCorners, gridInfo;
  if (corners && corners.length === 4) {
    outCorners = corners.map(([x, y]) => [x * k, y * k]);
    M = fitHomography(CANON_CORNERS, outCorners);
    gridInfo = { manual_corners: true, fallback: false };
  } else {
    const det = detectHomographyJS(canvas);
    M = det.M;
    outCorners = det.corners;
    gridInfo = det.gridInfo;
  }

  if (onProgress) onProgress('Reading your bees…');
  const centerCrops = extract50CropsRGB(fullRgba, canvas.width, canvas.height, M, 0, 0);

  // 3-crop lightweight TTA (center + ±2px horizontal shift) packed into one binary payload
  const shifts = [
    [0, 0],
    [-2, 0],
    [2, 0]
  ];
  const shiftBytes = centerCrops.length;
  // The level sits left of the face and gear often hangs into the row below.
  const detail = extract50CropsRGB(fullRgba, canvas.width, canvas.height, M, 0, 0, true);
  const payload = new Uint8Array(shiftBytes * shifts.length + detail.length);
  payload.set(detail, shiftBytes * shifts.length);
  payload.set(centerCrops, 0);
  for (let s = 1; s < shifts.length; s++) {
    const [dx, dy] = shifts[s];
    payload.set(extract50CropsRGB(fullRgba, canvas.width, canvas.height, M, dx, dy), s * shiftBytes);
  }

  const resp = await fetch(classifyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: payload
  });
  if (!resp.ok) {
    let msg = 'Scanner request failed (' + resp.status + ')';
    try {
      const err = await resp.json();
      if (err?.error) msg = err.error;
    } catch {}
    throw new Error(msg);
  }
  const { preds } = await resp.json();

  const rawPreds = [];
  for (let i = 0; i < 50; i++) {
    const c = (i % 5) + 1,
      r = Math.floor(i / 5) + 1;
    const item = preds[i];
    rawPreds.push({
      c,
      r,
      bee: item.bee,
      confidence: item.confidence,
      gifted: item.giftedProb >= 0.5,
      empty: item.empty,
      mutation: item.mutation ?? null,
      level: item.level ?? null,
      beequip: item.beequip ?? null,
      radioactive: item.radioactive ?? false,
      unsure: item.unsure ?? [],
      fieldConfidence: item.fieldConfidence ?? {
        bee: item.confidence,
        gifted: Math.max(item.giftedProb, 1 - item.giftedProb),
        level: 0,
        mutation: 0,
        beequip: 0,
        radioactive: 0
      },
      top3: item.top3
    });
  }

  let lastFilled = 49;
  while (lastFilled >= 0 && rawPreds[lastFilled].empty) lastFilled--;
  const filledCount = Math.max(1, lastFilled + 1);

  const layout = [],
    lowConf = [],
    centers = [];
  for (let i = 0; i < filledCount; i++) {
    const item = rawPreds[i];
    const conf = Number((item.confidence * (item.empty ? 0.5 : 1.0)).toFixed(4));
    layout.push({
      c: item.c,
      r: item.r,
      bee: item.bee,
      gifted: item.gifted,
      mutation: item.mutation,
      level: item.level,
      beequip: item.beequip,
      radioactive: item.radioactive,
      unsure: item.unsure,
      fieldConfidence: item.fieldConfidence,
      confidence: conf,
      top3: item.top3
    });
    if (conf < 0.72) lowConf.push(i);
    const [cx, cy] = CANON_CENTERS[i].pt;
    const [ix, iy] = applyH(M, cx, cy);
    centers.push([Number((ix / k).toFixed(1)), Number((iy / k).toFixed(1))]);
  }
  const meanConf = layout.reduce((s, x) => s + x.confidence, 0) / layout.length;

  return {
    layout,
    size: layout.length,
    empty_slots: 50 - layout.length,
    corners: outCorners.map(([x, y]) => [Number((x / k).toFixed(1)), Number((y / k).toFixed(1))]),
    centers,
    image_size: [width, height],
    mean_confidence: Number(meanConf.toFixed(4)),
    low_confidence: lowConf,
    grid_info: gridInfo,
    runtime: 'server-onnx'
  };
}
