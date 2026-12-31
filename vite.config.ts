import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/Boulder-Problem-3d/' : '/',
  server: {
    host: '127.0.0.1',
  },
  build: {
    target: 'es2022',
  },
}));
