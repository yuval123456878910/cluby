import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// "npm run dev:local" also starts a throwaway database that applies the real migrations.
const localDatabase: Plugin = {
  name: 'local-database',
  apply: 'serve',
  async configureServer() {
    const { startLocalServer } = await import('./supabase/tests/local-server.ts')
    await startLocalServer(54329)
  },
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'localdb' && localDatabase],
}))
