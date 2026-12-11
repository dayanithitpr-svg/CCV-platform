const path = require('node:path');
const { spawn } = require('node:child_process');

process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname, '../node_modules/.cache/ms-playwright');

const frontendRoot = path.resolve(__dirname, '..');
const testArgs = process.argv.slice(2);
const baseUrl = 'http://127.0.0.1:4173';

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForVite(server) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error('Vite exited before the E2E server became ready.');
    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await delay(200);
  }
  throw new Error('Timed out waiting for the isolated Vite E2E server.');
}

function waitForExit(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await Promise.race([waitForExit(child).catch(() => {}), delay(5000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

async function main() {
  const vite = spawn(process.execPath, [
    path.join(frontendRoot, 'node_modules/vite/bin/vite.js'),
    '--host', '127.0.0.1', '--port', '4173', '--strictPort',
  ], { cwd: frontendRoot, stdio: 'inherit', windowsHide: true });

  let testRunner;
  try {
    await waitForVite(vite);
    const cliPath = require.resolve('@playwright/test/cli');
    testRunner = spawn(process.execPath, [cliPath, ...(testArgs.length ? testArgs : ['test'])], {
      cwd: frontendRoot,
      stdio: 'inherit',
      windowsHide: true,
    });
    const result = await waitForExit(testRunner);
    process.exitCode = result.code === null ? 1 : result.code;
  } finally {
    await stopChild(testRunner);
    await stopChild(vite);
  }
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
