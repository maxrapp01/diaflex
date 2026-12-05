import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { diaflexAiBridgePlugin } from './viteBridgePlugin';

export default defineConfig({
  plugins: [react(), diaflexAiBridgePlugin()],
  build: {
    target: 'esnext',
  },
});
