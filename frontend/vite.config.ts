import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The app always talks to its own origin: in development this proxy forwards
// the backend routes to the local NestJS server, and in production nginx does
// the same job (frontend/nginx.conf). Keeping one same-origin path in both
// environments is why no API URL has to be baked into the bundle.
const backend = 'http://localhost:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/devices': { target: backend, changeOrigin: true },
      '/sonoff': { target: backend, changeOrigin: true },
      '/socket.io': { target: backend, changeOrigin: true, ws: true },
    },
  },
});
