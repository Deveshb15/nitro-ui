import { afterAll, beforeAll, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Connected, Update } from '../src/protocol'

type ServerMessage = Connected | Update

const devServerPath = resolve(import.meta.dir, '../src/dev.ts')
const dependencySource = (value: string) => `export const value = ${JSON.stringify(value)}\nimport.meta.hot.accept()\n`
// The bundler only hashes and sends a font's bytes, so they don't need to form a valid font.
const fontData = Uint8Array.from({ length: 64 }, (_, index) => (index * 37 + 11) % 256)
const fontName = `nitro_font_${createHash('sha256').update('ttf').update(fontData).digest('hex')}`

let app: string
let dependency: string
let url: string
let server: Bun.Subprocess<'ignore', 'pipe', 'inherit'>

// The app resolves packages from the bundler's node_modules, so it lives next to this file.
beforeAll(async () => {
  app = await mkdtemp(join(import.meta.dir, 'dev-server-'))
  await mkdir(join(app, 'src'))
  const entry = join(app, 'src/index.ts')
  dependency = join(app, 'src/dependency.ts')
  await writeFile(join(app, 'src/font.ttf'), fontData)
  await writeFile(entry, [
    "import { Platform } from 'nitro-ui-core'",
    "import { value } from './dependency'",
    "import font from './font.ttf'",
    "globalThis.devServerTest = [value, Platform.select({ ios: 'ios-value', android: 'android-value' }), font]",
  ].join('\n'))
  await writeFile(dependency, dependencySource('before'))

  const probe = Bun.serve({ port: 0, fetch: () => new Response() })
  const port = probe.port
  await probe.stop()
  if (port === undefined) throw new Error('The port probe has no port.')
  url = `http://localhost:${port}`

  server = Bun.spawn([
    process.execPath, devServerPath, entry,
    '--ios-project', join(app, 'ios/App.xcodeproj'),
    '--ios-scheme', 'App',
    '--react-compiler', 'true',
    '--root', app,
    '--plugins', '[]',
  ], {
    cwd: app,
    env: { ...process.env, NITRO_DEV_SERVER_URL: url },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'inherit',
  })
  await printed(server.stdout, `NitroUI waiting on ${url}`)
}, 30000)

afterAll(async () => {
  server.kill('SIGTERM')
  await server.exited
  await rm(app, { recursive: true, force: true })
})

// Keeps reading so the server never blocks on a full pipe.
function printed(stream: ReadableStream<Uint8Array>, text: string) {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const decoder = new TextDecoder()
  let output = ''
  void (async () => {
    for await (const chunk of stream) {
      output += decoder.decode(chunk, { stream: true })
      if (output.includes(text)) resolve()
    }
    reject(new Error(`The dev server exited before printing "${text}":\n${output}`))
  })()
  return promise
}

function nextMessage<Type extends ServerMessage['type']>(socket: WebSocket, type: Type) {
  return new Promise<Extract<ServerMessage, { type: Type }>>((resolve) => {
    socket.addEventListener('message', function listener(event) {
      const message: ServerMessage = JSON.parse(String(event.data))
      if (message.type !== type) return
      socket.removeEventListener('message', listener)
      resolve(message as Extract<ServerMessage, { type: Type }>)
    })
  })
}

test('serves the dev client', async () => {
  const response = await fetch(`${url}/client.js`)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/javascript')
  expect(await response.text()).not.toBe('')
})

test('serves each platform its own app bundle', async () => {
  const ios = await fetch(`${url}/app.js?platform=ios`).then(response => response.text())
  expect(ios).toContain('ios-value')
  expect(ios).not.toContain('android-value')

  const android = await fetch(`${url}/app.js?platform=android`).then(response => response.text())
  expect(android).toContain('android-value')
  expect(android).not.toContain('ios-value')
}, 15000)

test('serves an imported font from /assets instead of putting its bytes in the bundle', async () => {
  const bundle = await fetch(`${url}/app.js?platform=ios`).then(response => response.text())
  expect(bundle).toContain(fontName)
  expect(bundle).not.toContain(Array.from(fontData).join(','))

  const response = await fetch(`${url}/assets/${fontName}`)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('font/ttf')
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(fontData)
}, 15000)

test('rejects an app bundle request without a platform', async () => {
  const response = await fetch(`${url}/app.js`)
  expect(response.status).toBe(400)
})

test('sends a patch after a file changes, then a syntax error', async () => {
  const socket = new WebSocket(`${url.replace('http:', 'ws:')}/hmr?platform=ios`)
  try {
    await nextMessage(socket, 'Connected')
    socket.send('ready:app')

    const patch = nextMessage(socket, 'Patch')
    await writeFile(dependency, dependencySource('after'))
    expect((await patch).code).toContain('after')

    const failure = nextMessage(socket, 'BuildError')
    await writeFile(dependency, 'export const value = \n')
    expect((await failure).title).toBe('Syntax Error')

    const response = await fetch(`${url}/app.js?platform=ios`)
    expect(response.status).toBe(500)
    expect(await response.json()).toMatchObject({ type: 'BuildError', title: 'Syntax Error' })
  } finally {
    socket.close()
  }
}, 15000)

test('reports an import that cannot be resolved, until it is removed', async () => {
  const socket = new WebSocket(`${url.replace('http:', 'ws:')}/hmr?platform=android`)
  try {
    await nextMessage(socket, 'Connected')
    socket.send('ready:app')

    const failure = nextMessage(socket, 'BuildError')
    await writeFile(dependency, "import { readFile } from 'node:fs'\nexport const value = readFile\n")
    expect((await failure).message).toContain("Could not resolve 'node:fs' in src/dependency.ts\n    at compile (nitro:///")

    const broken = await fetch(`${url}/app.js?platform=android`)
    expect(broken.status).toBe(500)
    expect(await broken.json()).toMatchObject({ type: 'BuildError', title: 'Build Error' })

    const reload = nextMessage(socket, 'FullReload')
    await writeFile(dependency, dependencySource('resolved'))
    await reload
    const fixed = await fetch(`${url}/app.js?platform=android`)
    expect(fixed.status).toBe(200)
    expect(await fixed.text()).toContain('resolved')
  } finally {
    socket.close()
  }
}, 15000)

test('still builds a require of a missing module inside a try block', async () => {
  await writeFile(dependency, "let fs\ntry { fs = require('node:fs') } catch {}\nexport const value = fs\n")
  // The previous build may still be current, so wait for the one with this change.
  let code = ''
  while (!code.includes('node:fs')) {
    await Bun.sleep(20)
    const response = await fetch(`${url}/app.js?platform=android`)
    expect(response.status).toBe(200)
    code = await response.text()
  }
}, 15000)

test('recommends react-native-quick-crypto for an import of crypto, with its source location', async () => {
  const socket = new WebSocket(`${url.replace('http:', 'ws:')}/hmr?platform=android`)
  try {
    await nextMessage(socket, 'Connected')
    socket.send('ready:app')
    const failure = nextMessage(socket, 'BuildError')
    await writeFile(dependency, "import { createHash } from 'crypto'\nexport const value = createHash\n")
    const [advice, location] = (await failure).message.split('\n')
    expect(advice).toContain('src/dependency.ts imports `crypto`, but NitroUI has no built-in crypto module. We recommend react-native-quick-crypto')
    expect(location).toStartWith('    at compile (nitro:///')
  } finally {
    socket.close()
  }
}, 15000)
