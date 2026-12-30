import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lastIOSBuild } from '../src/ios/build'

test('Reopening iOS before the first build explains how to run in a simulator and on an iPhone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nitro-ios-build-'))
  try {
    const build = lastIOSBuild(root, { project: 'ios/App.xcodeproj', scheme: 'App' }, new AbortController().signal)
    await expect(build).rejects.toThrow(/Press i \(without shift\)[^]*iPhone[^]*ios\/App\.xcodeproj/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
