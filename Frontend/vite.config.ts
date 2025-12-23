import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  
  server: {
    port: 3001,  // Your frontend
    open: true,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',  // Your Python Tornado backend
        changeOrigin: true,
        secure: false,
      },
      '/static': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  
  build: {
    outDir: 'build',  // Same as CRA
    sourcemap: true,
  },
})