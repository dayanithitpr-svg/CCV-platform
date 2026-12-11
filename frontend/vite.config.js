import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { buildContentSecurityPolicy } from './src/security/contentSecurityPolicy.js';

function productionCspPlugin() {
  let isProductionBuild = false;
  let contentSecurityPolicy = '';

  return {
    name: 'blockcert-production-csp',
    configResolved(config) {
      isProductionBuild = config.command === 'build';
      if (!isProductionBuild) return;
      const buildEnvironment = loadEnv(config.mode, config.root, 'VITE_');
      contentSecurityPolicy = buildContentSecurityPolicy(buildEnvironment.VITE_API_BASE_URL);
    },
    transformIndexHtml(html) {
      if (!isProductionBuild) return html;
      const cspTag = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy}">`;
      return html.replace(/<head([^>]*)>/i, (head) => `${head}\n    ${cspTag}`);
    },
  };
}

export default defineConfig({
  plugins: [react(), productionCspPlugin()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
});
