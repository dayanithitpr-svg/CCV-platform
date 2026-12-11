import { defineConfig, mergeConfig } from 'vite';
import baseConfig from './vite.config.js';

const target = process.env.BLOCKCERT_LIVE_E2E_API_TARGET;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(target || '')) {
  throw new Error('Live E2E API proxy must target a loopback HTTP port.');
}

export default mergeConfig(baseConfig, defineConfig({
  server: {
    host: '127.0.0.1',
    port: 4174,
    strictPort: true,
    proxy: {
      '/api': { target, changeOrigin: true },
      '/uploads': { target, changeOrigin: true },
    },
  },
}));
