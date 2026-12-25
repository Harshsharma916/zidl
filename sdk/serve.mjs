// Minimal static server for the built SDK bundle, so `embed.js` can be embedded
// on any localhost page via <script src="http://localhost:<port>/embed.js">.
// Enables permissive CORS because the SDK fetches embed.css cross-origin.
//
// Usage: node sdk/serve.mjs [port] [dist-dir]   (or: npm run sdk:serve)
//   port      default 8899 (or $PORT)
//   dist-dir  default ./dist next to this file
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.argv[2] || process.env.PORT || 8899)
const DIST = process.argv[3] || join(HERE, 'dist')

const TYPES = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

createServer(async (req, res) => {
  // Allow the embed.css fetch (and anything else) from any host-page origin.
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }

  const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
  const rel = normalize(urlPath).replace(/^(\.\.[/\\])+/, '')
  const file = join(DIST, rel === '/' ? 'embed.js' : rel)
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('not found')
  }
}).listen(PORT, () => {
  console.log(`zidl embed served at http://localhost:${PORT}/embed.js`)
  console.log(`serving: ${DIST}`)
})
