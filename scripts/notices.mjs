// Writes THIRD_PARTY_NOTICES.md from the packages the built panel really contains.
//   npm run notices
import { createRequire } from 'node:module'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Bundled through a stylesheet, where the bundler reports no module for them.
const FROM_CSS = ['@fontsource-variable/geist', '@fontsource-variable/geist-mono']

// Packages published without their license file: the text from their repository.
const UPSTREAM = [
  [/^@excalidraw\/excalidraw$/, 'excalidraw'],
  [/^@radix-ui\//, 'radix-ui'],
  [/^@ant-design\/icons-svg$/, 'ant-design-icons'],
  [/^react-remove-scroll-bar$/, 'react-remove-scroll-bar'],
  [/^is-mobile$/, 'is-mobile'],
]

// Compiled into Excalidraw's own files, so no package here names them.
const INSIDE_EXCALIDRAW = [
  ['fonteditor-core', 'https://github.com/kekee000/fonteditor-core'],
  ['harfbuzz', 'https://github.com/harfbuzz/harfbuzz'],
  ['harfbuzzjs', 'https://github.com/harfbuzz/harfbuzzjs'],
  ['woff2', 'https://github.com/google/woff2'],
  ['brotli', 'https://github.com/google/brotli'],
]

const CONFIGS = ['vite.config.ts', 'vite.excalidraw.config.ts', 'vite.agent.config.ts', 'vite.capture.config.ts']

/** The package.json that owns a bundled file. */
function owner(id) {
  const file = id.replace(/^\0+/, '').split('?')[0]
  if (!file.includes('/node_modules/')) return null
  for (let dir = dirname(file); dir.includes('/node_modules/'); dir = dirname(dir)) {
    const path = join(dir, 'package.json')
    if (!existsSync(path)) continue
    const pkg = JSON.parse(readFileSync(path, 'utf8'))
    if (pkg.name && pkg.version) return { dir, pkg }
  }
  return null
}

const found = new Map()
const add = (id) => {
  const hit = owner(id)
  if (hit) found.set(`${hit.pkg.name}@${hit.pkg.version}`, hit)
}
const collect = {
  name: 'collect-packages',
  generateBundle(_options, bundle) {
    for (const chunk of Object.values(bundle)) {
      for (const [id, m] of Object.entries(chunk.modules ?? {})) if (m.renderedLength > 0) add(id)
    }
    // Styles and fonts are pulled out of the chunks, so they count from the graph.
    for (const id of this.getModuleIds()) if (/\.(css|woff2?|ttf|svg)(\?|$)/.test(id)) add(id)
  },
}

for (const config of CONFIGS) {
  await build({
    root: join(root, 'sdk'),
    configFile: join(root, 'sdk', config),
    mode: 'cdn',
    logLevel: 'error',
    build: { write: false },
    plugins: [collect],
  })
}

const require = createRequire(import.meta.url)
for (const name of FROM_CSS) add(require.resolve(`${name}/package.json`))

const licenseOf = (pkg) =>
  (typeof pkg.license === 'string' ? pkg.license : pkg.license?.type) ?? pkg.licenses?.[0]?.type ?? 'see text'
const repoUrl = (repo) => {
  const path = repo.replace(/^(git\+|git:\/\/|github:|git@)/, '').replace(/^(https?:\/\/)?github\.com[:/]/, '').replace(/\.git$/, '')
  return /^https?:/.test(path) || !path ? path : `https://github.com/${path}`
}
const byText = new Map()
const rows = []
const missing = []
for (const [key, { dir, pkg }] of [...found].sort(([a], [b]) => a.localeCompare(b))) {
  const repo = (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url) ?? pkg.homepage ?? ''
  rows.push(`| ${pkg.name} | ${pkg.version} | ${licenseOf(pkg)} | ${repoUrl(repo)} |`)
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f))
  const upstream = UPSTREAM.find(([name]) => name.test(pkg.name))?.[1]
  if (!file && !upstream) {
    missing.push(`${key} (${licenseOf(pkg)})`)
    continue
  }
  const text = readFileSync(file ? join(dir, file) : join(root, 'scripts/licenses', `${upstream}.txt`), 'utf8').trim()
  byText.set(text, [...(byText.get(text) ?? []), key])
}

for (const [name, url] of INSIDE_EXCALIDRAW) {
  rows.push(`| ${name} | inside Excalidraw | MIT | ${url} |`)
  const text = readFileSync(join(root, 'scripts/licenses', `${name}.txt`), 'utf8').trim()
  byText.set(text, [...(byText.get(text) ?? []), name])
}

writeFileSync(
  join(root, 'THIRD_PARTY_NOTICES.md'),
  [
    '# Third-party notices',
    '',
    'The built panel contains the packages below. Made by `npm run notices`; do not edit by hand.',
    '',
    '| Package | Version | License | Source |',
    '|---|---|---|---|',
    ...rows,
    '',
    'Drawing text loads Excalidraw\'s fonts from esm.sh when they are used. They are not in the bundle.',
    '',
    '## License texts',
    '',
    ...[...byText].flatMap(([text, keys]) => [`### ${keys.join(', ')}`, '', '```text', text.replaceAll('```', "'''"), '```', '']),
  ].join('\n'),
)
console.log(`${rows.length} packages, ${byText.size} license texts`)
if (missing.length) {
  console.error(`No license text found, add it to scripts/licenses:\n  ${missing.join('\n  ')}`)
  process.exitCode = 1
}
