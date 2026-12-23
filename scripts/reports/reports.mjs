// A private page on this computer for collecting macro reports to check the honey estimate against.
// Usage: npm run reports, then open the address it prints. Reports go to pipeline/data/reports, which git ignores.
import http from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPORTS = process.env.REPORTS_DIR || path.join(HERE, '../../pipeline/data/reports');
const PORT = Number(process.env.PORT || 3100);
const PAGES = {
  '/': ['index.html', 'text/html'],
  '/page.js': ['page.js', 'text/javascript'],
  '/natro.js': ['natro.js', 'text/javascript']
};
const PICTURES = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
const MAX_BODY = 200 * 1024 * 1024;

// The site itself, for the hive scanner.
process.env.PORT = String(PORT + 1);
await import('../../server.mjs');

const readJson = (...parts) => {
  const file = path.join(REPORTS, ...parts);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
};
const list = () =>
  readdirSync(REPORTS)
    .filter((id) => existsSync(path.join(REPORTS, id, 'pictures.json')))
    .map((id) => ({
      id,
      message: readFileSync(path.join(REPORTS, id, 'message.txt'), 'utf8'),
      pictures: readJson(id, 'pictures.json')
    }))
    .sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));

// The text goes in message.txt, each picture in its own file, and what the page read from them in pictures.json.
function save({ message, pictures }) {
  const files = pictures.map(({ kind, width, height, reading, image }, i) => {
    const [, type, base64] = image.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);
    if (!/^[a-z]+$/.test(kind)) throw Error('Unknown picture type');
    return { file: `${i + 1}-${kind}.${type}`, kind, width, height, reading, bytes: Buffer.from(base64, 'base64') };
  });
  const day = new Date().toLocaleDateString('sv'); // YYYY-MM-DD
  let n = 1;
  while (existsSync(path.join(REPORTS, `${day}-${n}`))) n++;
  const dir = path.join(REPORTS, `${day}-${n}`);
  mkdirSync(dir, { recursive: true });
  for (const { file, bytes } of files) writeFileSync(path.join(dir, file), bytes);
  writeFileSync(path.join(dir, 'message.txt'), String(message));
  writeFileSync(
    path.join(dir, 'pictures.json'),
    JSON.stringify(
      files.map(({ bytes, ...rest }) => rest),
      null,
      2
    )
  );
}

async function body(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    if ((total += chunk.length) > MAX_BODY) throw Error('These pictures are too large to save together');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

mkdirSync(REPORTS, { recursive: true });
http
  .createServer(async (req, res) => {
    const send = (status, type, content) => res.writeHead(status, { 'Content-Type': type }).end(content);
    const url = req.url.split('?')[0];
    try {
      if (PAGES[url]) return send(200, PAGES[url][1] + '; charset=utf-8', readFileSync(path.join(HERE, PAGES[url][0])));
      if (url === '/reports') {
        if (req.method === 'POST') {
          // Other websites cannot send this type here without the browser asking first.
          if (req.headers['content-type'] !== 'application/json') return send(415, 'text/plain', 'Expected JSON');
          save(JSON.parse(await body(req)));
        }
        return send(200, 'application/json', JSON.stringify(list()));
      }
      const picture = url.match(/^\/reports\/([\w-]+)\/([\w-]+\.(png|jpeg|webp))$/);
      if (picture) return send(200, PICTURES[picture[3]], readFileSync(path.join(REPORTS, picture[1], picture[2])));
      const site = await fetch(`http://localhost:${PORT + 1}${req.url}`, {
        method: req.method,
        body: req.method === 'POST' ? await body(req) : undefined
      });
      send(site.status, site.headers.get('content-type') || 'text/plain', Buffer.from(await site.arrayBuffer()));
    } catch (err) {
      console.error(err);
      send(500, 'text/plain', err.message);
    }
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Reports page: http://localhost:${PORT}`));
