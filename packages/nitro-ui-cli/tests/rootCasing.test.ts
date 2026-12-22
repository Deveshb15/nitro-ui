import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const cli = join(import.meta.dir, '../src/cli.ts')
// A path with another casing only opens the same file on macOS and Windows.
const isCaseInsensitive = existsSync(import.meta.path.toUpperCase())

test.skipIf(isCaseInsensitive === false)('bundles a shared package once when the root is typed with another casing', async () => {
  const workspace = await mkdtemp(join(await realpath(tmpdir()), 'nitro-ui-root-casing-'))
  try {
    const app = join(workspace, 'app')
    const files = {
      'node_modules/shared/package.json': '{ "name": "shared", "version": "1.0.0", "main": "index.js" }',
      'node_modules/shared/index.js': 'globalThis.sharedCopies = (globalThis.sharedCopies ?? 0) + 1\nexport const shared = {}\n',
      'lib/package.json': '{ "name": "lib", "version": "1.0.0", "main": "index.js" }',
      'lib/index.js': "export { shared as fromLib } from 'shared'\n",
      'app/package.json': '{ "name": "app", "version": "1.0.0" }',
      'app/app.json': '{ "name": "App" }',
      'app/src/index.tsx': "import { shared } from 'shared'\nimport { fromLib } from 'lib'\nglobalThis.app = [shared, fromLib]\n",
    }
    for (const [name, contents] of Object.entries(files)) {
      const file = join(workspace, name)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, contents)
    }
    // A junction, so Windows needs no permission for it. An absolute link leaves the typed casing, as a workspace link does there.
    await symlink(join(workspace, 'lib'), join(workspace, 'node_modules/lib'), 'junction')

    const typedRoot = join(dirname(workspace), basename(workspace).toUpperCase(), 'app')
    const output = join(app, 'out.js')
    const child = Bun.spawn([process.execPath, cli, 'bundle', '--platform', 'ios', '--root', typedRoot, '--output', output], { cwd: app, stdout: 'pipe', stderr: 'pipe' })
    const errors = await new Response(child.stderr).text()
    expect(await child.exited, errors).toBe(0)
    const code = await readFile(output, 'utf8')
    expect(code.match(/globalThis\.sharedCopies =/g)).toHaveLength(1)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
}, 30_000)
