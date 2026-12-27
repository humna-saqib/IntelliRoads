import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Libraries change less often than our code, so they stay cached across updates.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|@remix-run|scheduler|clsx)\//.test(id) || id.includes('vite/preload-helper')) return 'react';
          if (/node_modules\/(recharts|recharts-scale|react-smooth|react-transition-group|victory-vendor|d3-[a-z]+|internmap|decimal\.js-light|lodash|eventemitter3|fast-equals|tiny-invariant|react-is|prop-types|dom-helpers|@babel\/runtime)\//.test(id)) return 'charts';
        },
      },
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': 'http://localhost:8000',
      '/ws': { target: 'ws://localhost:8000', ws: true }
    }
  }
})
