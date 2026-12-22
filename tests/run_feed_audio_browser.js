// Node 22+; uses an isolated headless browser and a temporary localhost fixture server.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

async function run() {
  const root = path.resolve(__dirname, '..');
  const server = http.createServer((req, res) => {
    const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    const relative = path.relative(root, file);
    if (relative.startsWith('..') || path.isAbsolute(relative)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (error, bytes) => {
      if (error) { res.writeHead(404); res.end(); return; }
      res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8' })[path.extname(file)] || 'application/octet-stream');
      res.end(bytes);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const edge = process.argv.includes('--edge');
  const binary = process.env.IGT_TEST_BROWSER || (edge
    ? path.join(process.env['PROGRAMFILES(X86)'], 'Microsoft/Edge/Application/msedge.exe')
    : path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'));
  const tempRoot = fs.realpathSync(os.tmpdir());
  const profile = fs.mkdtempSync(path.join(tempRoot, 'instatweaks-audio-test-'));
  const browser = spawn(binary, [
    '--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--autoplay-policy=no-user-gesture-required', '--window-size=1100,850', 'about:blank'
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '', spawnError, ws, nextId = 0;
  const pending = new Map();
  browser.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-3000); });
  browser.on('error', error => { spawnError = error; });
  try {
    let port;
    for (let i = 0; i < 200; i++) {
      if (spawnError) throw spawnError;
      if (browser.exitCode !== null && browser.exitCode !== 0) throw Error(`Browser exited: ${browser.exitCode}\n${stderr}`);
      try {
        port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0];
        if (/^\d+$/.test(port)) break;
        port = null;
      } catch (error) { if (!['ENOENT', 'EBUSY', 'EPERM'].includes(error.code)) throw error; }
      await delay(100);
    }
    if (!port) throw Error('No headless CDP endpoint: ' + stderr);
    const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) })).json();
    ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => {
      const data = JSON.parse(event.data), item = pending.get(data.id);
      if (item) {
        pending.delete(data.id); clearTimeout(item.timer);
        if (data.error) item.reject(Error(JSON.stringify(data.error))); else item.resolve(data.result);
      }
    };
    const call = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method)); }, 5000);
      pending.set(id, { resolve, reject, timer }); ws.send(JSON.stringify({ id, method, params }));
    });
    const version = await call('Browser.getVersion');
    const i18n = process.argv.includes('--i18n');
    const unsend = process.argv.includes('--unsend');
    const profileDownload = process.argv.includes('--profile');
    const fixture = profileDownload ? 'test_profile_download.html'
      : i18n ? 'test_i18n.html' : unsend ? 'test_unsend.html' : 'test_feed_audio.html';
    const query = process.argv.includes('--music-start') ? '?music-start' : '';
    await call('Page.navigate', { url: origin + '/tests/' + fixture + query });
    let result;
    for (let i = 0; i < 400; i++) {
      const expression = profileDownload ? 'window.profileDownloadTestResult' : i18n ? 'window.i18nTestResult' : unsend
        ? `(() => { const el = document.querySelector('#results'); if (!el?.dataset.result) return null; const output = el.textContent.split('\\n'); return { passed: output.filter(line => line.startsWith('PASS')).length, failed: el.dataset.result === 'fail' ? 1 : 0, output }; })()`
        : 'window.feedAudioTestResult';
      const reply = await call('Runtime.evaluate', { expression, returnByValue: true });
      result = reply.result.value;
      if (result) break;
      await delay(100);
    }
    if (!result) throw Error('Browser fixture did not finish');
    console.log(JSON.stringify({ browser: version.product, ...result }, null, 2));
    if (result.failed) process.exitCode = 1;
    await call('Browser.close').catch(() => {});
  } finally {
    for (const item of pending.values()) clearTimeout(item.timer);
    if (ws) ws.close();
    if (browser.exitCode === null) {
      await Promise.race([new Promise(resolve => browser.once('exit', resolve)), delay(2000)]);
      if (browser.exitCode === null) browser.kill();
    }
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await delay(500);
    const resolved = path.resolve(profile);
    if (path.dirname(resolved) !== tempRoot || !path.basename(resolved).startsWith('instatweaks-audio-test-')) throw Error('Unsafe cleanup target');
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
