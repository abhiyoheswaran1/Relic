import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The console is served by the local daemon in production and proxies the API
// to it in development. Loopback only, matching the daemon's bind address.
export default defineConfig({
  plugins: [react()],
  base: '/',
  server: {
    host: '127.0.0.1',
    port: 4320,
    proxy: {
      '/api': 'http://127.0.0.1:4319',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
