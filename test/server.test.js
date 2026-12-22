import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);

test('the page loads scripts, data and styles from versioned URLs', async () => {
  const env = { ...process.env, PORT: '3987', MODEL_DIR: 'no-model', GITHUB_TOKEN: '', MODEL_REPO: '' };
  const server = spawn(process.execPath, ['server.mjs'], { cwd: fileURLToPath(root), env });
  try {
    await once(server.stdout, 'data');
    const page = await fetch('http://localhost:3987/');
    assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal(page.headers.get('cache-control'), 'no-cache');
    const html = await page.text();
    const base = html.match(/src="(\/v\/\w+\/)js\/main\.js"/)[1];
    assert.ok(html.includes(`href="${base}app.css"`));
    for (const file of ['js/main.js', 'js/account/account.js', 'data/scores.json']) {
      const res = await fetch('http://localhost:3987' + base + file);
      assert.equal(res.status, 200);
      assert.equal(await res.text(), readFileSync(new URL('public/' + file, root), 'utf8'), file);
    }
  } finally {
    server.kill();
  }
});
