import { sharedLibrary } from './scripts/sharedLibrary.mjs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { diaflexAiBridgePlugin } from './viteBridgePlugin';

export default defineConfig({
  plugins: [react(), sharedLibrary(), diaflexAiBridgePlugin()],
  build: {
    target: 'esnext',
  },
});
