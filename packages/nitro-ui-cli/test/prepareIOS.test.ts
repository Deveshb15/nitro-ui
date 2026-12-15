import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { packageDirectory } from '../src/packageDirectory'
import { prepare } from '../src/prepare'

const root = mkdtempSync(join(tmpdir(), 'nitro-prepare-ios-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const build = join(root, '.nitro/build')
const sentinel = join(build, 'sentinel')
const record = join(root, '.nitro/ios-packages.json')

function writeBuild() {
  mkdirSync(build, { recursive: true })
  writeFileSync(sentinel, '')
}

// prepare skips the iOS project on Windows.
test.skipIf(process.platform === 'win32')('prepare clears the iOS build only after a linked package moves', async () => {
  writeFileSync(join(root, 'app.json'), JSON.stringify({ name: 'MyApp' }))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'my-app', private: true }))
  mkdirSync(join(root, 'ios/NitroUI.xcodeproj'), { recursive: true })
  writeFileSync(join(root, 'ios/NitroUI.xcodeproj/project.pbxproj'), '')
  writeBuild()
  const moved = '/old/node_modules/nitro-core'
  writeFileSync(record, JSON.stringify({ packages: { 'nitro-core': moved } }))

  await prepare(root, false, undefined)
  expect(existsSync(sentinel)).toBe(false)
  const contents: { packages: Record<string, string> } = JSON.parse(readFileSync(record, 'utf8'))
  expect(contents.packages['nitro-core']).toBe(packageDirectory('nitro-core', resolve(import.meta.dir, '..')))

  writeBuild()
  await prepare(root, false, undefined)
  expect(existsSync(sentinel)).toBe(true)
})
