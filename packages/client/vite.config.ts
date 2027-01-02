import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  plugins: [solid(), tailwindcss()],
  test: {
    environment: 'node',
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/matchmake': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/metrics': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/assets-hd': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'three-vendor',
              test: /node_modules[\\/]three[\\/]/,
            },
            {
              name: 'postfx-vendor',
              test: /node_modules[\\/](postprocessing|n8ao)[\\/]/,
            },
          ],
        },
      },
    },
  },
});
