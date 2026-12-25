#!/usr/bin/env node
// Run this inside the repo you want Claude Code to edit:
//   cd /path/to/your/repo && npx zidl-bridge

import { createServer } from 'node:http'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHandler, readRepoFile } from './bridge.js'

const PORT = Number(process.env.ZIDL_BRIDGE_PORT ?? 4319)

function gitRoot() {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

function claudeInfo() {
  try {
    const version = execFileSync('claude', ['--version'], { encoding: 'utf8' }).trim()
    return { installed: true, version: version.split(' ')[0] }
  } catch {
    return { installed: false }
  }
}

const root = gitRoot()
if (!root) {
  console.error('zidl-bridge: not a git repository.')
  console.error('Run it from inside the repo you want Claude Code to edit.')
  process.exit(1)
}

const token = randomBytes(16).toString('hex')
const claude = claudeInfo()

const handler = createHandler({
  root,
  token,
  claude,
  git: (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
  // Absolute, already confined by safeRepoPath before it gets here.
  readFile: readRepoFile,
  saveImages: (images) => {
    const dir = mkdtempSync(join(tmpdir(), 'zidl-'))
    const paths = images.map((img, i) => {
      const path = join(dir, `${i + 1}.${img.mediaType === 'image/png' ? 'png' : 'jpg'}`)
      writeFileSync(path, Buffer.from(img.data, 'base64'))
      return path
    })
    return { dir, paths }
  },
  removeDir: (dir) => rmSync(dir, { recursive: true, force: true }),
  runClaude: (args) => spawn('claude', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }),
})

createServer(handler).listen(PORT, '127.0.0.1', () => {
  console.log('')
  console.log('  Zidl bridge is running.')
  console.log('')
  console.log(`  Repo    ${root}`)
  console.log(
    claude.installed
      ? `  Claude  found, ${claude.version}`
      : '  Claude  NOT FOUND on PATH — install it from https://claude.com/claude-code',
  )
  console.log(`  Port    ${PORT} (127.0.0.1 only)`)
  console.log('')
  console.log('  Paste this token into Zidl:')
  console.log('')
  console.log(`      ${token}`)
  console.log('')
  console.log('  It changes every time the bridge starts. Ctrl-C to stop.')
  console.log('')
})
