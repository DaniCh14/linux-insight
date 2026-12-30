import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

// Bundle only the evaluation transports. Keep the normal entry and build untouched.
const [bundle] = await build({
  configFile: false,
  publicDir: false,
  plugins: [react(), tailwind()],
  resolve: {
    alias: [
      { find: /^\.\.\/api\/(metrics|history|services)$/, replacement: resolve('demo/data.ts') },
      { find: /^\.\.\/components\/(Diagnostics|AISettings)$/, replacement: resolve('demo/Offline.tsx') },
    ],
  },
  build: {
    write: false,
    lib: { entry: 'src/main.tsx', formats: ['iife'], name: 'InsightDemo' },
  },
  define: { 'process.env.NODE_ENV': '"production"' },
})
let script = bundle.output.find(file => file.type === 'chunk').code
for (const name of ['processor.svg', 'graphics.svg', 'ssd.webp', 'wifi.webp']) {
  const mime = name.endsWith('.svg') ? 'image/svg+xml' : 'image/webp'
  const bytes = await readFile('public/' + name)
  script = script.replaceAll('/' + name, 'data:' + mime + ';base64,' + bytes.toString('base64'))
}
const styles = bundle.output.find(file => file.fileName.endsWith('.css')).source
if (/127\.0\.0\.1:8000\/api|new WebSocket\(|\bfetch\(/.test(script)) {
  throw new Error('Unexpected transport in offline demo')
}
await mkdir('demo/dist', { recursive: true })
await writeFile('demo/dist/index.html', `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
<title>Linux Insight · Interactive demo</title>
<style>${styles}
body {margin:0}
.demo {background:#74e6c1;color:#102821;text-align:center;padding:6px;font:600 14px/1.5 system-ui}
</style></head><body>
<div class="demo">Interactive demo · Simulated data only · No system access</div>
<div id="root"></div><script>${script.replaceAll('</script', '<\\/script')}</script></body></html>`)
