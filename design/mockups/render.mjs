import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const executable = process.env.MOCKUP_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = await mkdtemp(join(tmpdir(), 'istanbul-mockups-'));
const chrome = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run',
  '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
{ stdio: 'ignore', windowsHide: true });
let browserError;
chrome.on('error', error => { browserError = error; });

async function until(callback, label) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const result = await callback();
    if (result) return result;
    await delay(80);
  }
  throw new Error(`Timed out: ${label}`);
}

let socket;
try {
  const port = await until(async () => {
    if (browserError) throw browserError;
    try {
      return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0].trim();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }, 'Chrome debugging endpoint');
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(5000),
  })).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await Promise.race([once(socket, 'open'), delay(5000).then(() => { throw new Error('Chrome socket timeout'); })]);
  const pending = new Map();
  let id = 0;
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    pending.get(message.id)?.(message);
  });
  function send(method, params = {}) {
    const requestId = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error(`${method} timed out`));
      }, 15000);
      pending.set(requestId, ({ result, error }) => {
        clearTimeout(timer);
        pending.delete(requestId);
        if (error) reject(new Error(`${method}: ${error.message}`));
        else resolve(result);
      });
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  }
  await send('Page.enable');
  async function capture(direction, screen) {
    const summary = screen === 'summary';
    const [width, height] = summary ? [1696, 1036] : [390, 844];
    await send('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor: 1 });
    const url = new URL(`index.html?direction=${direction}&${summary ? 'summary' : `screen=${screen}`}`, import.meta.url);
    const navigation = await send('Page.navigate', { url: url.href });
    if (navigation.errorText) throw new Error(navigation.errorText);
    const expression = `(() => {
      if (location.href !== ${JSON.stringify(url.href)} || document.documentElement.dataset.ready !== 'true') return null;
      const phones = [...document.querySelectorAll('.phone')];
      const errors = phones.flatMap(phone => {
        const frame = phone.getBoundingClientRect();
        const clipped = [...phone.querySelectorAll('h1,h2,nav,.cta,.place-row,.departure,.legs li,figcaption')]
          .filter(node => {
            const box = node.getBoundingClientRect();
            return box.left < frame.left || box.right > frame.right ||
              box.top < frame.top || box.bottom > frame.bottom;
          }).map(node => node.textContent.trim());
        const maps = [...phone.querySelectorAll('canvas')];
        if (maps.some(map => map.width !== 2 * map.clientWidth || map.height !== 2 * map.clientHeight)) clipped.push('map');
        if (frame.width !== 390 || frame.height !== 844) clipped.push('phone size');
        return clipped;
      });
      return { count: phones.length, errors };
    })()`;
    const layout = await until(async () => {
      const checked = await send('Runtime.evaluate', { expression, returnByValue: true });
      return checked.result.value;
    }, url.search);
    if (layout.count !== (summary ? 4 : 1) || layout.errors.length) throw new Error(JSON.stringify(layout));
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const png = Buffer.from(data, 'base64');
    if (png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) throw new Error('Unexpected PNG size');
    const name = `${direction}-${screen}.png`;
    await writeFile(new URL(name, import.meta.url), png);
    console.log(`${name} ${width}×${height}`);
  }
  for (const direction of ['A', 'B', 'C']) {
    for (const screen of ['home', 'stop', 'route', 'dark', 'summary']) await capture(direction, screen);
  }
} finally {
  socket?.close();
  if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const exited = once(chrome, 'exit');
    chrome.kill();
    await Promise.race([exited, delay(5000)]);
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
