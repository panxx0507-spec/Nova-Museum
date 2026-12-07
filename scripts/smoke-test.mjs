import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'nova-museum-smoke-'));
const port = await new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port: freePort } = probe.address();
    probe.close(error => error ? reject(error) : resolve(freePort));
  });
});
const base = `http://127.0.0.1:${port}`;
let child;
let logs = '';

function startServer() {
  child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.setEncoding('utf8').on('data', chunk => { logs += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { logs += chunk; });
}

async function waitForHealth() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited early.\n${logs}`);
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok && (await response.json()).ok) return;
    } catch { /* server is still starting */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for server.\n${logs}`);
}

async function requestJson(route, options) {
  const response = await fetch(`${base}${route}`, options);
  const value = await response.json();
  if (!response.ok) throw new Error(`${route} returned ${response.status}: ${JSON.stringify(value)}`);
  return value;
}

async function stopServer() {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGTERM');
  await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5000))]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

try {
  startServer();
  await waitForHealth();

  const home = await fetch(base);
  if (!home.ok || !(await home.text()).includes('星万象美术馆')) throw new Error('Homepage did not load correctly.');
  for (const route of ['/birth', '/garden', '/artifact', '/studio', '/wild']) {
    const response = await fetch(`${base}${route}`);
    if (!response.ok) throw new Error(`Independent room ${route} failed: ${response.status}`);
  }
  console.log('PASS homepage and all independent room routes');

  const fish = await requestJson('/api/fish', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '测试鱼接力（自动测试）', reason: '验证 SQLite 持久化；此记录仅在临时测试数据库。', head: '#ff0000', body: '#00aa88', tail: '#3355ff' })
  });
  if (fish.head !== '#ff0000' || fish.body !== '#00aa88' || fish.tail !== '#3355ff') throw new Error('Fish colors were not saved as submitted.');
  const image = 'data:image/png;base64,iVBORw0KGgo=';
  const submission = await requestJson('/api/submissions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '测试投稿（自动测试）', description: '验证投稿 API 和持久化；此记录仅在临时测试数据库。', image_data: image })
  });
  console.log('PASS test artwork submission and fish color relay');

  const fishId = fish.id;
  const submissionId = submission.id;
  await stopServer();
  startServer();
  await waitForHealth();
  const fishAfterRestart = await requestJson('/api/fish');
  const submissionsAfterRestart = await requestJson('/api/submissions');
  if (!fishAfterRestart.some(item => item.id === fishId && item.head === '#ff0000' && item.body === '#00aa88' && item.tail === '#3355ff')) throw new Error('Fish relay record did not persist after restart.');
  if (!submissionsAfterRestart.some(item => item.id === submissionId && item.title === '测试投稿（自动测试）')) throw new Error('Submission did not persist after restart.');
  console.log('PASS fish relay and artwork submission still present after server restart');
  console.log('PASS test data was isolated in a temporary directory and will be removed');
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
} finally {
  await stopServer();
  await rm(dataDir, { recursive: true, force: true });
}
