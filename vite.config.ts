import { sharedLibrary } from './scripts/sharedLibrary.mjs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { diaflexAiBridgePlugin } from './viteBridgePlugin';

export default defineConfig({
  plugins: [react(), sharedLibrary(), diaflexAiBridgePlugin()],
  server: {
    watch: { ignored: ['**/.diaflex-data/**', '**/.diaflex-bridge/**'] },
    // Keep Vite's default exclusions and serve personal content only via the bridge.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.diaflex-data/**', '**/.diaflex-bridge/**'] },
  },
  build: {
    target: 'esnext',
  },
});
