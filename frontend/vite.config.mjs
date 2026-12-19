import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const api = {
  '/api': {
    target: process.env.FESTIOPS_API_URL || 'http://127.0.0.1:8000',
    rewrite: (path) => path.replace(/^\/api/, ''),
  },
};

export default defineConfig({ plugins: [tailwindcss()], server: { proxy: api }, preview: { proxy: api } });
