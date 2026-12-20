import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    target: 'esnext',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('react-dom') || id.includes('/react/')) return 'react-vendor';
          if (id.includes('@google/genai')) return 'gemini-sdk';
          if (id.includes('jszip')) return 'export-hwpx';
          if (id.includes('xlsx')) return 'excel-xlsx';
          if (id.includes('zod') || id.includes('papaparse') || id.includes('idb')) return 'data-utils';
          if (id.includes('lucide-react')) return 'icons';
        },
      },
    },
  },
});
