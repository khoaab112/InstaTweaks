const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { existsSync, readFileSync, realpathSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const sourceDir = realpathSync(path.resolve(__dirname, '..'));
const extensionsUrl = 'chrome://extensions/';
const usage = 'node scripts/reload_extension.js [--daily] [--if-running] [--refresh-instagram]';
const dailySetup = 'In your daily Chrome, enable remote debugging at chrome://inspect/#remote-debugging, then choose Allow if Chrome prompts you.';

function findChrome() {
  const installDirs = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'],
    process.env.LOCALAPPDATA];
  const chrome = installDirs.filter(Boolean)
    .map(dir => path.join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'))
    .find(existsSync);
  if (!chrome) throw new Error('Could not find Google Chrome in its Windows install folders.');
  return chrome;
}

function readEndpointFile(profileDir) {
  let contents;
  try {
    contents = readFileSync(path.join(profileDir, 'DevToolsActivePort'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const [port, browserPath] = contents.trim().split(/\r?\n/);
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535 ||
    !/^\/devtools\/browser\/[\w-]+$/.test(browserPath)) {
    throw new Error('Invalid Chrome DevToolsActivePort file.');
  }
  return `ws://127.0.0.1:${port}${browserPath}`;
}

async function readEndpoint(profileDir) {
  const endpoint = readEndpointFile(profileDir);
  if (!endpoint) return null;
  try {
    const response = await fetch(`http://${new URL(endpoint).host}/json/version`, {
      signal: AbortSignal.timeout(1000),
    });
    if (response.ok && (await response.json()).webSocketDebuggerUrl === endpoint) return endpoint;
  } catch (error) {
    if (!(error instanceof TypeError) && error.name !== 'TimeoutError') {
      throw error;
    }
  }
  return null;
}

async function openChrome(profileDir) {
  const browser = spawn(findChrome(), [
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ], { detached: true, stdio: 'ignore' });
  await new Promise((resolve, reject) => {
    browser.once('spawn', resolve);
    browser.once('error', reject);
  });
  browser.unref();
  for (let attempt = 0; attempt < 40; attempt++) {
    const endpoint = await readEndpoint(profileDir);
    if (endpoint) return endpoint;
    await delay(250);
  }
  throw new Error('Chrome did not start CDP. Close the InstaTweaks development Chrome window and retry.');
}

async function connect(endpoint, timeoutMs = 5000) {
  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error('Timed out connecting to Chrome CDP.'));
    }, timeoutMs);
    socket.addEventListener('open', () => {
      clearTimeout(timeout);
      resolve();
    }, { once: true });
    socket.addEventListener('error', () => {
      clearTimeout(timeout);
      reject(new Error('Could not connect to Chrome CDP.'));
    }, { once: true });
  });

  let nextId = 0;
  return {
    close: () => socket.close(),
    send(method, params = {}, sessionId) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        if (socket.readyState !== WebSocket.OPEN) {
          reject(new Error(`${method}: Chrome CDP connection is closed.`));
          return;
        }
        const cleanup = () => {
          clearTimeout(timeout);
          socket.removeEventListener('message', onMessage);
        };
        const onMessage = event => {
          const reply = JSON.parse(event.data);
          if (reply.id !== id) return;
          cleanup();
          if (reply.error) reject(new Error(`${method}: ${reply.error.message}`));
          else resolve(reply.result);
        };
        const timeout = setTimeout(() => {
          cleanup();
          reject(new Error(`${method}: timed out waiting for Chrome.`));
        }, 10000);
        socket.addEventListener('message', onMessage);
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      });
    },
  };
}

async function evaluate(cdp, sessionId, expression) {
  const { exceptionDetails, result } = await cdp.send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true,
  }, sessionId);
  if (exceptionDetails) {
    throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  }
  return result.value;
}

async function reloadExtension(cdp, sessionId) {
  for (let attempt = 0; attempt < 20; attempt++) {
    if (await evaluate(cdp, sessionId,
      'location.href === "chrome://extensions/" && !!globalThis.chrome?.developerPrivate')) {
      // Invoke the same reload API as chrome://extensions to preserve extension storage.
      return evaluate(cdp, sessionId, `(async () => {
        const api = chrome.developerPrivate;
        const extensions = await api.getExtensionsInfo({ includeDisabled: true, includeTerminated: true });
        const normalizePath = value => value.toLowerCase().replaceAll('/', String.fromCharCode(92));
        const source = normalizePath(${JSON.stringify(sourceDir)});
        const extension = extensions.find(item => item.path && normalizePath(item.path) === source);
        if (!extension) return null;
        const profile = await api.getProfileConfiguration();
        if (!profile.inDeveloperMode) throw new Error('Enable Developer mode in chrome://extensions/ and retry.');
        const failure = await api.reload(extension.id, { failQuietly: true, populateErrorForUnpacked: true });
        if (failure) throw new Error(failure.error || 'Chrome rejected the extension reload.');
        const current = await api.getExtensionInfo(extension.id);
        return { id: current.id, version: current.version, state: current.state };
      })()`);
    }
    await delay(150);
  }
  throw new Error('The Chrome extensions page did not become ready.');
}

async function refreshInstagram(cdp, targetId) {
  const { targetInfo } = await cdp.send('Target.getTargetInfo', { targetId });
  const { browserContextId } = targetInfo;
  if (!browserContextId) {
    throw new Error('Could not identify the extension profile for Instagram tab refresh.');
  }
  const { targetInfos } = await cdp.send('Target.getTargets');
  const tabs = targetInfos.filter(target =>
    target.type === 'page' && target.browserContextId === browserContextId && URL.canParse(target.url) &&
    new URL(target.url).origin === 'https://www.instagram.com');
  for (const { targetId } of tabs) {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    try {
      await cdp.send('Page.reload', {}, sessionId);
    } finally {
      await cdp.send('Target.detachFromTarget', { sessionId });
    }
  }
  console.log(`Instagram tabs sent a refresh request: ${tabs.length}.`);
}

async function main() {
  const options = process.argv.slice(2);
  if (options.includes('--help')) {
    console.log(usage);
    return;
  }
  if (options.some(option => !['--daily', '--if-running', '--refresh-instagram'].includes(option))) {
    throw new Error(usage);
  }
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA || !globalThis.WebSocket) {
    throw new Error('This script requires Windows and Node.js 22 or newer.');
  }

  const daily = options.includes('--daily');
  const ifRunning = options.includes('--if-running');
  let cdp;
  if (daily) {
    const chromeDataDir = path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'User Data');
    // Chrome's approval-only mode uses the WebSocket directly.
    const endpoint = readEndpointFile(chromeDataDir);
    if (!endpoint) {
      if (!ifRunning) throw new Error(`Daily Chrome has no CDP endpoint. ${dailySetup}`);
      console.log(`Skipped reload: Daily Chrome has no CDP endpoint. ${dailySetup}`);
      return;
    }
    console.log('Connecting to daily Chrome. Choose Allow if Chrome prompts you.');
    try {
      cdp = await connect(endpoint, 60000);
    } catch (error) {
      throw new Error(`${error.message} ${dailySetup}`);
    }
  } else {
    const repoId = createHash('sha256').update(sourceDir.toLowerCase()).digest('hex').slice(0, 12);
    const profileDir = path.join(process.env.LOCALAPPDATA, 'InstaTweaks', 'ChromeDev', repoId);
    const endpoint = await readEndpoint(profileDir);
    if (!endpoint && ifRunning) {
      console.log('Skipped reload: InstaTweaks development Chrome is not running.');
      return;
    }
    cdp = await connect(endpoint ?? await openChrome(profileDir));
  }
  let pageToClose;
  try {
    const { targetId } = await cdp.send('Target.createTarget', { url: extensionsUrl, background: true });
    pageToClose = targetId;
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const result = await reloadExtension(cdp, sessionId);
    if (!result) {
      if (!daily && !ifRunning) {
        await cdp.send('Target.activateTarget', { targetId });
        pageToClose = undefined;
      }
      const profile = daily ? 'the daily Chrome profile' : 'development Chrome';
      throw new Error(`In ${profile}, enable Developer mode at ${extensionsUrl}, choose Load unpacked, and select "${sourceDir}". Then run the command again.`);
    }
    if (result.state !== 'ENABLED') {
      throw new Error(`Chrome reports ${result.id} as ${result.state}. Enable InstaTweaks in ${extensionsUrl} and retry.`);
    }
    console.log(`Reloaded InstaTweaks ${result.version} (${result.id}).`);
    if (options.includes('--refresh-instagram')) await refreshInstagram(cdp, targetId);
  } finally {
    try {
      if (pageToClose) await cdp.send('Target.closeTarget', { targetId: pageToClose });
    } finally {
      cdp.close();
    }
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
