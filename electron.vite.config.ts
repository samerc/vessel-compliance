import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json'

export default defineConfig({
  main: {
    build: {
      // Bundle pure-JS deps (fuse.js, xml2js) so they work from hot-update cache (no node_modules there)
      externalizeDeps: { exclude: ['fuse.js', 'xml2js'] },
      rollupOptions: {
        input: {
          bootstrap: resolve(__dirname, 'src/main/bootstrap.ts'),
          index: resolve(__dirname, 'src/main/index.ts'),
          workerBoot: resolve(__dirname, 'src/main/workers/boot.ts'),
          parser: resolve(__dirname, 'src/main/workers/parser.ts'),
          sicOcr: resolve(__dirname, 'src/main/workers/sicOcr.ts'),
          pageReader: resolve(__dirname, 'src/main/workers/pageReader.ts'),
          wordReader: resolve(__dirname, 'src/main/workers/wordReader.ts'),
          sanctionsSearch: resolve(__dirname, 'src/main/workers/sanctionsSearch.ts')
        },
        external: ['mysql2', 'mysql2/promise', 'better-sqlite3']
      }
    }
  },
  preload: {},
  renderer: {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version)
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react()]
  }
})
