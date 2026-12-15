import { afterAll, beforeEach, expect, mock, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Target = { target: string; buildSettings: { PRODUCT_TYPE: string; TARGET_BUILD_DIR: string; FULL_PRODUCT_NAME: string } }

const products = mkdtempSync(join(tmpdir(), 'nitro-ios-build-'))
afterAll(() => rmSync(products, { recursive: true, force: true }))

function target(name: string, productType: string, productName: string): Target {
  return { target: name, buildSettings: { PRODUCT_TYPE: productType, TARGET_BUILD_DIR: products, FULL_PRODUCT_NAME: productName } }
}

const app = 'com.apple.product-type.application'
let targets: Target[] = []
let commands: string[][] = []
beforeEach(() => {
  targets = [target('MyAppTests', 'com.apple.product-type.bundle.unit-test', 'MyAppTests.xctest'), target('MyApp', app, 'MyApp.app')]
  commands = []
})

// Stands in for xcodebuild and simctl, so the test needs neither Xcode nor a simulator.
mock.module('../src/run', () => ({
  run: async (command: string[]) => {
    commands.push(command)
    if (command.includes('-showBuildSettings')) return JSON.stringify(targets)
    if (command.join(' ').startsWith('xcrun simctl list')) return JSON.stringify({ devices: { ios: [{ name: 'iPhone 17', udid: 'booted', state: 'Booted' }] } })
    if (command.join(' ').startsWith('xcrun simctl bootstatus')) return ''
    throw new Error(`Unexpected command: ${command.join(' ')}`)
  },
}))

const { lastIOSBuild } = await import('../src/ios/build')

function lastBuild(scheme: string, appTarget: string | undefined) {
  return lastIOSBuild('/project', { project: 'App.xcodeproj', scheme: scheme, target: appTarget }, AbortSignal.timeout(5_000))
}

test('the last iOS build is the app the scheme builds, even when it is not named after the scheme', async () => {
  mkdirSync(join(products, 'MyApp.app'), { recursive: true })
  expect(await lastBuild('Example', undefined)).toEqual({ udid: 'booted', app: join(products, 'MyApp.app') })
})

test('ios.target picks the app when the scheme builds several', async () => {
  targets.push(target('Clip', app, 'Clip.app'))
  mkdirSync(join(products, 'Clip.app'), { recursive: true })
  expect(await lastBuild('Example', 'Clip')).toEqual({ udid: 'booted', app: join(products, 'Clip.app') })
})

test('a scheme that builds several apps asks for ios.target', async () => {
  targets.push(target('Clip', app, 'Clip.app'))
  await expect(lastBuild('Example', undefined)).rejects.toThrow('Set ios.target in app.json to select the application target to launch.')
})

test('a missing iOS build is reported without booting a simulator', async () => {
  targets = [target('Fresh', app, 'Fresh.app')]
  await expect(lastBuild('Example', undefined)).rejects.toThrow('No iOS build yet. Press i to build and open the app first.')
  expect(commands.some((command) => command.includes('simctl'))).toBe(false)
})

