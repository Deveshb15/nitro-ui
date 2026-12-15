import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildAndroidApp } from '../src/buildAndroid'

type Element = { outputFile: string; filters: { type: string; identifier: string }[] }

const roots: string[] = []
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

/** Locates the last debug build of an app whose build recorded these APKs. */
function lastBuild(elements: Element[]) {
  const root = mkdtempSync(join(tmpdir(), 'nitro-android-build-'))
  roots.push(root)
  writeFileSync(join(root, 'app.json'), JSON.stringify({ name: 'MyApp' }))
  const apks = join(root, '.nitro/android/apks')
  mkdirSync(apks, { recursive: true })
  writeFileSync(join(apks, 'debug.json'), JSON.stringify({ applicationId: 'com.example.app', elements: elements }))
  return buildAndroidApp({ root: root, release: false, device: undefined, abi: 'arm64-v8a', variant: undefined, build: false })
}

const universal: Element = { outputFile: 'app-universal-debug.apk', filters: [] }
const arm64: Element = { outputFile: 'app-arm64-v8a-debug.apk', filters: [{ type: 'ABI', identifier: 'arm64-v8a' }] }
const x86: Element = { outputFile: 'app-x86_64-debug.apk', filters: [{ type: 'ABI', identifier: 'x86_64' }] }

test('ABI splits with a universal APK pick the split for the device ABI', async () => {
  const app = await lastBuild([universal, arm64, x86])
  expect(app).toEqual({ apk: 'app-arm64-v8a-debug.apk', applicationId: 'com.example.app' })
})

test('ABI splits without a universal APK pick the split for the device ABI', async () => {
  const app = await lastBuild([arm64, x86])
  expect(app.apk).toBe('app-arm64-v8a-debug.apk')
})

test('a universal APK alone is used for any ABI', async () => {
  const app = await lastBuild([universal])
  expect(app.apk).toBe('app-universal-debug.apk')
})
