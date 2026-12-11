import { defineConfig } from 'vite';

// Lets colleagues reach the game through an ngrok tunnel: Vite rejects unknown Host headers.
const allowedHosts = ['.ngrok-free.app'];

export default defineConfig({
  // Relative paths: the build runs from any folder, such as a GitHub Pages project site (/<repo>/).
  base: './',
  server: { allowedHosts },
  preview: { allowedHosts },
  build: {
    // three.js alone is ~525 kB minified; there is nothing to split below that.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      // three.js changes far less often than the game: its own chunk stays cached between releases.
      output: { manualChunks: { three: ['three'] } },
    },
  },
});
