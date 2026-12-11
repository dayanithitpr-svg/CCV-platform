const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Wallet, isAddress } = require('ethers');

const frontendRoot = path.resolve(__dirname, '..');
const backendRoot = path.resolve(frontendRoot, '../backend');
const blockchainRoot = path.resolve(frontendRoot, '../blockchain');
const backendScript = path.join(backendRoot, 'scripts/liveE2eServer.js');
const viteScript = path.join(frontendRoot, 'node_modules/vite/bin/vite.js');
const hardhatPackagePath = require.resolve('hardhat/package.json', { paths: [blockchainRoot] });
const hardhatPackage = require(hardhatPackagePath);
const hardhatExecutable = typeof hardhatPackage.bin === 'string'
  ? hardhatPackage.bin
  : hardhatPackage.bin?.hardhat;
if (typeof hardhatExecutable !== 'string') {
  throw new Error('The installed Hardhat package does not expose its CLI executable.');
}
const hardhatCli = path.resolve(path.dirname(hardhatPackagePath), hardhatExecutable);
const playwrightCli = require.resolve('@playwright/test/cli');
const frontendUrl = 'http://127.0.0.1:4174';

process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(frontendRoot, 'node_modules/.cache/ms-playwright');

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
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

async function getFreePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForLocalChain(node, rpcUrl) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (node.exitCode !== null) throw new Error('Local test chain exited before readiness.');
    try {
      const response = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      });
      const result = await response.json();
      if (response.ok && result.result === '0x13882') return;
      if (result.error) throw new Error('Unexpected local RPC response.');
    } catch (error) {
      if (error.message === 'Unexpected local RPC response.') throw error;
    }
    await delay(200);
  }
  throw new Error('Timed out waiting for the loopback test chain with chain ID 80002.');
}

function runContractDeployment(rpcUrl, rpcPort, issuerPrivateKey, hardhatBuildPath) {
  const child = spawn(process.execPath, [
    hardhatCli,
    'run',
    'scripts/deployE2eContracts.js',
    '--network',
    'localhost',
  ], {
    cwd: blockchainRoot,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      BLOCKCERT_TEST_CHAIN_ID: '80002',
      BLOCKCERT_TEST_RPC_PORT: String(rpcPort),
      BLOCKCERT_TEST_ISSUER_PRIVATE_KEY: issuerPrivateKey,
      BLOCKCERT_HARDHAT_BUILD_PATH: hardhatBuildPath,
      POLYGON_RPC_URL: rpcUrl,
      CHAIN_ID: '80002',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  return new Promise((resolve, reject) => {
    let stdout = '';
    let settled = false;
    const timeout = setTimeout(() => {
      settled = true;
      child.kill();
      reject(new Error('Local test contracts did not finish deploying.'));
    }, 120_000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (code !== 0) {
        reject(new Error('Local test contract deployment failed.'));
        return;
      }
      const marker = stdout.split(/\r?\n/).find((line) => line.startsWith('BLOCKCERT_E2E_CONTRACTS='));
      if (!marker) {
        reject(new Error('Local test contract deployment returned no addresses.'));
        return;
      }
      try {
        const contracts = JSON.parse(marker.slice('BLOCKCERT_E2E_CONTRACTS='.length));
        if (!isAddress(contracts.batchAddress) || !isAddress(contracts.credentialAddress)) {
          throw new Error('Invalid local contract addresses.');
        }
        resolve(contracts);
      } catch {
        reject(new Error('Local test contract deployment returned invalid addresses.'));
      }
    });
  });
}

function waitForBackend(backend) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error('Timed out starting the isolated MongoDB backend.')), 120_000);
    backend.stdout.setEncoding('utf8');
    backend.stdout.on('data', (chunk) => {
      output += chunk;
      const match = output.match(/(?:^|\n)READY (\d+)(?:\n|$)/);
      if (match) {
        clearTimeout(timeout);
        resolve(Number(match[1]));
      }
    });
    backend.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    backend.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Isolated backend exited before readiness (${code}).`));
    });
  });
}

async function waitForFrontend(frontend) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (frontend.exitCode !== null) throw new Error('Vite exited before the live E2E page became ready.');
    try {
      const response = await fetch(frontendUrl);
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await delay(200);
  }
  throw new Error('Timed out waiting for the live E2E Vite server.');
}

function createServiceFreeEnvironment(overrides = {}, allowedSecrets = []) {
  const env = { ...process.env, ...overrides };
  const allowed = new Set(allowedSecrets);
  for (const key of [
    'BLOCKCHAIN_PRIVATE_KEY',
    'BLOCKCERT_TEST_ISSUER_PRIVATE_KEY',
    'PINATA_JWT',
    'IPFS_JWT',
    'PINATA_API_KEY',
    'PINATA_SECRET_KEY',
    'IPFS_ENCRYPTION_KEY',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_USER',
    'SMTP_PASSWORD',
  ]) {
    if (!allowed.has(key)) delete env[key];
  }
  return env;
}

async function main() {
  let node;
  let backend;
  let frontend;
  let playwright;
  let backendPort;
  let hardhatBuildPath;
  let exitCode = 1;

  try {
    const rpcPort = await getFreePort();
    const rpcUrl = `http://127.0.0.1:${rpcPort}`;
    const liveE2eRunId = crypto.randomBytes(6).toString('hex').toUpperCase();
    hardhatBuildPath = path.join(blockchainRoot, 'node_modules', '.cache', `blockcert-hardhat-${liveE2eRunId}`);
    const issuerPrivateKey = Wallet.createRandom().privateKey;
    const testServiceEnv = {
      NODE_ENV: 'test',
      BLOCKCERT_TEST_CHAIN_ID: '80002',
      BLOCKCERT_TEST_RPC_PORT: String(rpcPort),
      POLYGON_RPC_URL: rpcUrl,
      CHAIN_ID: '80002',
      BLOCKCERT_HARDHAT_BUILD_PATH: hardhatBuildPath,
    };

    node = spawn(process.execPath, [
      hardhatCli,
      'node',
      '--chain-id',
      '80002',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(rpcPort),
    ], {
      cwd: blockchainRoot,
      env: createServiceFreeEnvironment(testServiceEnv),
      // Hardhat node prints development accounts and private keys at startup.
      stdio: 'ignore',
      windowsHide: true,
    });
    await waitForLocalChain(node, rpcUrl);
    const contracts = await runContractDeployment(rpcUrl, rpcPort, issuerPrivateKey, hardhatBuildPath);

    const runEnv = createServiceFreeEnvironment({
      NODE_ENV: 'test',
      BLOCKCERT_TEST_CHAIN_ID: '80002',
      BLOCKCERT_TEST_RPC_PORT: String(rpcPort),
      BLOCKCERT_LIVE_E2E_RUN_ID: liveE2eRunId,
      POLYGON_RPC_URL: rpcUrl,
      CHAIN_ID: '80002',
      BLOCKCHAIN_PRIVATE_KEY: issuerPrivateKey,
      CONTRACT_ADDRESS: contracts.batchAddress,
      CREDENTIAL_CONTRACT_ADDRESS: contracts.credentialAddress,
      FRONTEND_URL: frontendUrl,
      CORS_ORIGIN: frontendUrl,
    }, ['BLOCKCHAIN_PRIVATE_KEY']);

    backend = spawn(process.execPath, [backendScript], {
      cwd: backendRoot,
      env: runEnv,
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
      windowsHide: true,
    });
    backendPort = await waitForBackend(backend);
    const apiTarget = `http://127.0.0.1:${backendPort}`;
    const readiness = await fetch(`${apiTarget}/api/health/ready`);
    const liveness = await fetch(`${apiTarget}/api/health/live`);
    if (!readiness.ok || !liveness.ok) throw new Error('Isolated backend health checks failed.');

    frontend = spawn(process.execPath, [viteScript, '--config', 'vite.live.config.js'], {
      cwd: frontendRoot,
      env: createServiceFreeEnvironment({
        NODE_ENV: 'test',
        BLOCKCERT_LIVE_E2E_RUN_ID: liveE2eRunId,
        BLOCKCERT_LIVE_E2E_API_TARGET: apiTarget,
      }),
      stdio: 'inherit',
      windowsHide: true,
    });
    await waitForFrontend(frontend);

    playwright = spawn(process.execPath, [playwrightCli, 'test', '--config=playwright.live.config.js'], {
      cwd: frontendRoot,
      env: createServiceFreeEnvironment({
        NODE_ENV: 'test',
        BLOCKCERT_LIVE_E2E_RUN_ID: liveE2eRunId,
      }),
      stdio: 'inherit',
      windowsHide: true,
    });
    const result = await waitForExit(playwright);
    exitCode = result.code === null ? 1 : result.code;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
  } finally {
    await stopChild(playwright);
    await stopChild(frontend);
    if (backend && backend.exitCode === null && backend.connected) {
      backend.send({ type: 'shutdown' });
      await Promise.race([waitForExit(backend).catch(() => {}), delay(15_000)]);
    }
    await stopChild(backend);
    await stopChild(node);
    if (hardhatBuildPath) {
      const cacheRoot = path.resolve(blockchainRoot, 'node_modules', '.cache');
      const buildPath = path.resolve(hardhatBuildPath);
      const relativeBuildPath = path.relative(cacheRoot, buildPath);
      if (relativeBuildPath && !relativeBuildPath.startsWith(`..${path.sep}`) && !path.isAbsolute(relativeBuildPath)) {
        await fs.rm(buildPath, { recursive: true, force: true });
      }
    }
  }

  process.exitCode = exitCode;
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
