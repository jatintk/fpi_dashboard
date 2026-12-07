import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// base './' so the built site can be hosted from any sub-path / static host.
export default defineConfig({ plugins: [react()], base: './' })
