import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Injects a deterministic bundle-hash cache version into dist/sw.js after build
 * so returning PWA/TWA users immediately receive updated bundles.
 */
function pwaVersionPlugin(): Plugin {
  return {
    name: 'pwa-version-injector',
    writeBundle(options, bundle) {
      if (!options.dir) return;
      const swPath = path.resolve(options.dir, 'sw.js');
      if (!fs.existsSync(swPath)) return;

      const hashes = Object.keys(bundle).sort().join('');
      let hash = 0;
      for (let i = 0; i < hashes.length; i++) {
        hash = (hash << 5) - hash + hashes.charCodeAt(i);
        hash |= 0;
      }
      const version = 'v' + Math.abs(hash).toString(16);

      const swContent = fs
        .readFileSync(swPath, 'utf-8')
        .replace(/const CACHE_NAME = 'studyspace-[^']+';/, `const CACHE_NAME = 'studyspace-${version}';`);
      fs.writeFileSync(swPath, swContent);
      console.log(`\n[PWA] Automatically injected cache version ${version} into sw.js`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pwaVersionPlugin()],
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    sourcemap: false,
    chunkSizeWarningLimit: 350,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('/react-dom/') || id.includes('/react-router') || id.includes('/react/')) {
            return 'react-vendor';
          }
          if (id.includes('/@supabase/')) {
            return 'supabase-vendor';
          }
          if (id.includes('/lucide-react/')) {
            return 'icons-vendor';
          }
          if (id.includes('/date-fns/')) {
            return 'date-vendor';
          }
        },
      },
    },
  },
});
