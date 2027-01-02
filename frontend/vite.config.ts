import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Frontend is served from the same Vercel deployment as the API (see ../vercel.json),
// so API calls use relative '/api/...' URLs. In local dev, proxy them to the backend.
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'AppSupervisor',
        short_name: 'Supervisor',
        description: 'AI DevOps supervisor for your apps',
        theme_color: '#09090b',
        background_color: '#09090b',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
  server: {
    host: true,
    // Dev-only: accept the Arena preview host (*.e2b.app) as well as localhost.
    allowedHosts: true,
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
})
