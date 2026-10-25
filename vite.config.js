import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    // three.js alone is ~525 kB minified; there is nothing to split below that.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      // three.js changes far less often than the game: its own chunk stays cached between releases.
      output: { manualChunks: { three: ['three'] } },
    },
  },
});
