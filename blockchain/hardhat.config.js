import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { defineConfig } from "hardhat/config";
import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatEthersChaiMatchers from "@nomicfoundation/hardhat-ethers-chai-matchers";
import hardhatMocha from "@nomicfoundation/hardhat-mocha";

if (process.env.NODE_ENV !== "test") {
  dotenv.config({
    path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env"),
  });
}

const PRIVATE_KEY = process.env.BLOCKCHAIN_PRIVATE_KEY;
const POLYGON_RPC_URL = process.env.POLYGON_RPC_URL;
const LOCAL_E2E_CHAIN = process.env.NODE_ENV === "test" && process.env.BLOCKCERT_TEST_CHAIN_ID === "80002";
const LOCAL_CHAIN_ID = LOCAL_E2E_CHAIN ? 80002 : 31337;
const LOCAL_RPC_PORT = LOCAL_E2E_CHAIN ? Number(process.env.BLOCKCERT_TEST_RPC_PORT || 8545) : 8545;
const BUILD_OUTPUT_ROOT = process.env.BLOCKCERT_HARDHAT_BUILD_PATH
  ? path.resolve(process.env.BLOCKCERT_HARDHAT_BUILD_PATH)
  : null;
const configuredNetworks = {
  hardhat: { type: "edr-simulated", chainId: LOCAL_CHAIN_ID },
  localhost: {
    type: "http",
    url: `http://127.0.0.1:${LOCAL_RPC_PORT}`,
    chainId: LOCAL_CHAIN_ID,
    accounts: "remote",
  },
};

if (POLYGON_RPC_URL && PRIVATE_KEY && /^0x[a-fA-F0-9]{64}$/.test(PRIVATE_KEY)) {
  configuredNetworks.amoy = {
    type: "http",
    url: POLYGON_RPC_URL,
    accounts: [PRIVATE_KEY],
    chainId: 80002,
  };
}

export default defineConfig({
  plugins: [hardhatEthers, hardhatEthersChaiMatchers, hardhatMocha],
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: configuredNetworks,
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: BUILD_OUTPUT_ROOT ? path.join(BUILD_OUTPUT_ROOT, "cache") : "./cache",
    artifacts: BUILD_OUTPUT_ROOT ? path.join(BUILD_OUTPUT_ROOT, "artifacts") : "./artifacts",
  },
});
