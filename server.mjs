import { createHash } from 'node:crypto';
import http from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import handler from 'serve-handler';
import * as ort from 'onnxruntime-node';
import { framedBorders, giftedFloor, goldBorders } from './gifted-border.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SERVE_CFG = JSON.parse(readFileSync(path.join(ROOT, 'serve.json'), 'utf8'));
const MODEL_DIR = process.env.MODEL_DIR ? path.resolve(process.env.MODEL_DIR) : path.join(ROOT, 'models');
const MODEL_PATH = path.join(MODEL_DIR, 'hive_cnn.onnx');
const META_PATH = path.join(MODEL_DIR, 'hive_cnn_meta.json');
const BEES = JSON.parse(readFileSync(path.join(ROOT, 'public/data/bees.json'), 'utf8'));

const SHIFT_BYTES = 50 * 64 * 64 * 3; // 614,400 bytes per 50-cell RGB crop batch
const MAX_SHIFTS = 3;
const BEE_BYTES = SHIFT_BYTES * MAX_SHIFTS;
const MAX_BODY = BEE_BYTES + 50 * 112 * 112 * 3;

// Sliding-window rate limit per IP for /api/classify
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 20;
const rateBuckets = new Map();

function clientIp(req) {
  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf.trim()) return cf.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function allowRequest(ip) {
  const now = Date.now();
  if (rateBuckets.size > 5000) {
    for (const [k, times] of rateBuckets) {
      if (!times.length || now - times[times.length - 1] > RATE_WINDOW_MS) rateBuckets.delete(k);
    }
  }
  const times = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (times.length >= RATE_LIMIT) {
    rateBuckets.set(ip, times);
    return false;
  }
  times.push(now);
  rateBuckets.set(ip, times);
  return true;
}

// Auto-download private model files from a private GitHub Release when not present on disk.
// Set GITHUB_TOKEN (read-only Contents PAT) + MODEL_REPO (e.g. "owner/private-models") + optional MODEL_TAG (default "latest").
async function ensureModelFiles() {
  if (existsSync(MODEL_PATH) && existsSync(META_PATH)) return true;
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.MODEL_REPO;
  if (!token || !repo) return false;

  const tag = process.env.MODEL_TAG || 'latest';
  const relUrl =
    tag === 'latest'
      ? `https://api.github.com/repos/${repo}/releases/latest`
      : `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`;
  const apiHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'hive.zootfoot.com'
  };
  const relResp = await fetch(relUrl, { headers: apiHeaders });
  if (!relResp.ok) throw new Error(`GitHub release lookup failed (${relResp.status})`);
  const release = await relResp.json();
  mkdirSync(MODEL_DIR, { recursive: true });

  for (const name of ['hive_cnn.onnx', 'hive_cnn_meta.json']) {
    const dest = path.join(MODEL_DIR, name);
    if (existsSync(dest)) continue;
    const asset = (release.assets || []).find((a) => a.name === name);
    if (!asset) throw new Error(`Release asset ${name} not found in ${repo}@${tag}`);
    const dl = await fetch(asset.url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/octet-stream',
        'User-Agent': 'hive.zootfoot.com'
      }
    });
    if (!dl.ok) throw new Error(`Failed downloading ${name} (${dl.status})`);
    writeFileSync(dest, Buffer.from(await dl.arrayBuffer()));
    console.log(`Downloaded ${name} from ${repo}@${release.tag_name || tag}`);
  }
  return existsSync(MODEL_PATH) && existsSync(META_PATH);
}

let modelPromise = null;
function getModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const ok = await ensureModelFiles();
      if (!ok) {
        throw Object.assign(new Error('Scanner model not installed locally. Use Import JSON instead.'), {
          status: 503
        });
      }
      const { classes, fields, limits } = JSON.parse(readFileSync(META_PATH, 'utf8'));
      const session = await ort.InferenceSession.create(MODEL_PATH, {
        executionProviders: ['cpu'],
        intraOpNumThreads: 1,
        graphOptimizationLevel: 'all'
      });
      return { session, classes, fields, limits, emptyIdx: classes.indexOf('_EMPTY') };
    })().catch((err) => {
      modelPromise = null;
      throw err;
    });
  }
  return modelPromise;
}

// Serialize ONNX runs with a bounded queue to keep memory predictable on small Railway containers.
const MAX_QUEUE = 16;
let queueDepth = 0;
let queueTail = Promise.resolve();

function runQueued(fn) {
  if (queueDepth >= MAX_QUEUE) return Promise.reject(Object.assign(new Error('Server busy'), { status: 503 }));
  queueDepth++;
  const task = queueTail.then(fn, fn);
  queueTail = task.catch(() => {});
  return task.finally(() => {
    queueDepth--;
  });
}

function cropsToNCHW(buf, offset, S = 64) {
  const plane = S * S;
  const out = new Float32Array(50 * 3 * plane);
  for (let i = 0; i < 50; i++) {
    const srcBase = offset + i * plane * 3;
    const dstBase = i * 3 * plane;
    for (let p = 0; p < plane; p++) {
      const s = srcBase + p * 3;
      out[dstBase + p] = buf[s] / 255.0;
      out[dstBase + plane + p] = buf[s + 1] / 255.0;
      out[dstBase + 2 * plane + p] = buf[s + 2] / 255.0;
    }
  }
  return out;
}

function softmaxRow(arr, off, len) {
  let max = -Infinity;
  for (let i = 0; i < len; i++) if (arr[off + i] > max) max = arr[off + i];
  let sum = 0;
  const exps = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    exps[i] = Math.exp(arr[off + i] - max);
    sum += exps[i];
  }
  for (let i = 0; i < len; i++) exps[i] /= sum;
  return exps;
}

async function classifyBuffer(buf) {
  const hasDetail = buf.length === MAX_BODY;
  const shifts = hasDetail ? MAX_SHIFTS : buf.length / SHIFT_BYTES;
  const { session, classes, fields, limits, emptyIdx } = await getModel();
  const numClasses = classes.length;
  const avgProbs = new Float32Array(50 * numClasses);
  const averages = Object.entries(fields ?? {}).map(([name, values]) => ({
    name,
    values,
    probs: new Float32Array(50 * values.length)
  }));
  const avgGifted = new Float32Array(50);

  const inputs = {};
  if (session.inputNames.includes('detail')) {
    const data = hasDetail ? cropsToNCHW(buf, BEE_BYTES, 112) : new Float32Array(50 * 3 * 112 * 112);
    inputs.detail = new ort.Tensor('float32', data, [50, 3, 112, 112]);
  }
  for (let s = 0; s < shifts; s++) {
    const tensor = new ort.Tensor('float32', cropsToNCHW(buf, s * SHIFT_BYTES), [50, 3, 64, 64]);
    const outputs = await session.run({ input: tensor, ...inputs });
    if (averages.length) {
      const logits = outputs.fields_details.data;
      let offset = 0;
      for (let i = 0; i < 50; i++) {
        for (const { values, probs } of averages) {
          const row = softmaxRow(logits, offset, values.length);
          offset += values.length;
          for (let k = 0; k < row.length; k++) probs[i * row.length + k] += row[k] / shifts;
        }
      }
    }
    const sp = outputs.species_logits.data;
    const gf = outputs.gifted_logit.data;
    for (let i = 0; i < 50; i++) {
      const probs = softmaxRow(sp, i * numClasses, numClasses);
      for (let k = 0; k < numClasses; k++) avgProbs[i * numClasses + k] += probs[k] / shifts;
      avgGifted[i] += 1 / (1 + Math.exp(-gf[i])) / shifts;
    }
  }

  const framed = framedBorders(buf);
  goldBorders(buf).forEach((gold, i) => {
    if (!gold) avgGifted[i] = framed[i] ? Math.min(Math.max(avgGifted[i], 0.35), 0.65) : Math.min(avgGifted[i], 0.1);
  });

  const rankings = Array.from({ length: 50 }, (_, i) =>
    Array.from(avgProbs.subarray(i * numClasses, (i + 1) * numClasses), (p, k) => [k, p])
      .filter(([k]) => k !== emptyIdx)
      .sort((a, b) => b[1] - a[1])
  );
  const epic = rankings.map(([[k]]) => BEES[classes[k]]?.rarity === 'Epic');
  giftedFloor(buf, epic).forEach((floor, i) => {
    avgGifted[i] = Math.max(avgGifted[i], floor);
  });

  const preds = [];
  for (let i = 0; i < 50; i++) {
    const emptyP = avgProbs[i * numClasses + emptyIdx];
    const ranked = rankings[i];
    const bestIdx = ranked[0][0],
      bestP = ranked[0][1];
    const details = {};
    if (averages.length) {
      details.unsure = [];
      details.fieldConfidence = { bee: bestP, gifted: Math.max(avgGifted[i], 1 - avgGifted[i]) };
      if (bestP < 0.72) details.unsure.push('bee');
      if (details.fieldConfidence.gifted < 0.72) details.unsure.push('gifted');
      for (const { name, values, probs } of averages) {
        const row = probs.subarray(i * values.length, (i + 1) * values.length);
        const confidence = Math.max(...row);
        const value = values[row.indexOf(confidence)];
        details.fieldConfidence[name] = confidence;
        if ((!hasDetail && inputs.detail) || confidence < limits[name] || (name === 'level' && !value)) {
          details.unsure.push(name);
          details[name] = name === 'radioactive' ? false : null;
        } else details[name] = value;
      }
    }
    preds.push({
      ...details,
      bee: classes[bestIdx],
      confidence: Number(bestP.toFixed(4)),
      empty: emptyP > 0.62 && emptyP > bestP,
      giftedProb: Number(avgGifted[i].toFixed(4)),
      top3: ranked.slice(0, 3).map(([k, p]) => ({ bee: classes[k], prob: Number(p.toFixed(3)) }))
    });
  }
  return preds;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(payload)
  });
  res.end(payload);
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks, total)));
    req.on('error', reject);
  });
}

// Cloudflare tells browsers to keep scripts and styles for hours, so an update could mix old and new files.
// The page loads them from /v/<version>/ instead, which changes whenever one of them does.
const PUBLIC = path.join(ROOT, 'public');
const FILES = ['js', 'data']
  .flatMap((dir) => readdirSync(path.join(PUBLIC, dir), { recursive: true }).map((f) => path.posix.join(dir, f)))
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => /\.(js|json)$/.test(f))
  .sort()
  .reverse(); // scripts first
const VERSION = (() => {
  const hash = createHash('sha256');
  for (const f of [...FILES, 'app.css'])
    if (existsSync(path.join(PUBLIC, f))) hash.update(f).update(readFileSync(path.join(PUBLIC, f)));
  return hash.digest('hex').slice(0, 12);
})();
// Without these the browser only finds each script after loading the one that imports it, and the data after all of them.
const PRELOADS = FILES.map((f) =>
  f.endsWith('.js')
    ? `<link rel="modulepreload" href="/v/${VERSION}/${f}">`
    : `<link rel="preload" as="fetch" fetchpriority="low" crossorigin href="/v/${VERSION}/${f}">`
).join('');
// The files behind this version never change. In development they do, because the version is set when the server starts.
const VERSIONED_CFG = {
  ...SERVE_CFG,
  headers: [
    ...SERVE_CFG.headers,
    { source: '**', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }
  ]
};
const PAGE_HEADERS = Object.fromEntries(
  SERVE_CFG.headers
    .filter((h) => h.source === '**' || h.source === '**/*.html')
    .flatMap((h) => h.headers.map(({ key, value }) => [key, value]))
);

function sendHomePage(req, res) {
  const html = readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')
    .replace(/(src|href)="(js\/|app\.css)/g, `$1="/v/${VERSION}/$2`)
    .replace('</head>', PRELOADS + '</head>');
  res.writeHead(200, {
    ...PAGE_HEADERS,
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html)
  });
  res.end(req.method === 'HEAD' ? undefined : html);
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/api/classify') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    if (!allowRequest(clientIp(req))) return sendJson(res, 429, { error: 'Too many scans; wait a moment.' });
    try {
      const buf = await readBody(req, MAX_BODY);
      if (
        buf.length !== MAX_BODY &&
        (buf.length < SHIFT_BYTES || buf.length % SHIFT_BYTES !== 0 || buf.length > BEE_BYTES)
      ) {
        return sendJson(res, 400, { error: 'Invalid crop payload size' });
      }
      const preds = await runQueued(() => classifyBuffer(buf));
      return sendJson(res, 200, { preds });
    } catch (err) {
      const status = err?.status || 500;
      if (status >= 500) console.error('classify error:', err);
      return sendJson(res, status, { error: status === 500 ? 'Classification failed' : err.message });
    }
  }
  if (urlPath === '/') return sendHomePage(req, res);
  // During a deploy a page can ask for another version's files. Those must not be kept.
  const current = req.url.startsWith(`/v/${VERSION}/`) && process.env.NODE_ENV === 'production';
  req.url = req.url.replace(/^\/v\/\w+\//, '/');
  return handler(req, res, current ? VERSIONED_CFG : SERVE_CFG);
});

// A proxy keeps idle connections open for a while (Traefik, which Coolify uses, for 90 seconds). If Node closed them
// first, a request sent at that moment would fail.
server.keepAliveTimeout = 95_000;
server.headersTimeout = 100_000;

// On a redeploy, finish the requests that are running before stopping.
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref(); // Docker kills the process after 10
  });

const PORT = parseInt(process.env.PORT || '3000', 10);
server.listen(PORT, '::', () => {
  console.log(`hive.zootfoot.com listening on [::]:${PORT}`);
  // Warm up (or auto-download from private GitHub Release) in the background.
  getModel().catch((err) => {
    if (err?.status === 503)
      console.log('Scanner model not present locally; /api/classify disabled (Import JSON still works).');
    else console.error('ONNX preload error:', err);
  });
});
