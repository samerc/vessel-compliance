import { resolve } from 'path'
import { defineConfig } from 'vite'

// The API server (src/main/api) as one plain Node file. Kept out of out/: it is not part of the
// app and must not go into hot-updates.
export default defineConfig({
  build: {
    ssr: resolve(__dirname, 'src/main/api/server.ts'),
    outDir: 'out-api',
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: { output: { format: 'cjs', entryFileNames: 'server.cjs' } }
  }
})
