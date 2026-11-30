import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    // three.js is a lazily loaded chunk of about 700 kB
    chunkSizeWarningLimit: 900,
  },
})
