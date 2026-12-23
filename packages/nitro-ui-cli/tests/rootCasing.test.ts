import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { diskCasing } from '../src/diskCasing'

const cli = join(import.meta.dir, '../src/cli.ts')
// A path with another casing only opens the same file on macOS and Windows.
const isCaseInsensitive = existsSync(import.meta.path.toUpperCase())

for (const parent of ['folder', 'links/symlink']) test.skipIf(isCaseInsensitive === false)(`bundles a shared package once when the root is typed with another casing in ${parent}`, async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'nitro-ui-root-casing-'))
  try {
    const workspace = join(directory, 'folder/workspace')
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

    await mkdir(join(directory, 'links'))
    await symlink(join(directory, 'folder'), join(directory, 'links/symlink'), 'junction')

    const typedRoot = join(directory, parent.toUpperCase(), 'WORKSPACE/app')
    const child = Bun.spawn([process.execPath, cli, 'bundle', '--platform', 'ios', '--root', typedRoot, '--output', '../../../out.js'], { cwd: workspace, stdout: 'pipe', stderr: 'pipe' })
    const errors = await new Response(child.stderr).text()
    expect(await child.exited, errors).toBe(0)
    // Next to the folder or the symlink, whichever the root was typed with.
    const code = await readFile(join(directory, dirname(parent), 'out.js'), 'utf8')
    expect(code.match(/globalThis\.sharedCopies =/g)).toHaveLength(1)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}, 30_000)

test.skipIf(isCaseInsensitive === false)('finds the casing below a folder that cannot be read', async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'nitro-ui-root-casing-'))
  try {
    await mkdir(join(directory, 'app'))
    await chmod(directory, 0o111)
    expect(diskCasing(join(directory, 'APP'))).toBe(join(directory, 'app'))
  } finally {
    await chmod(directory, 0o755)
    await rm(directory, { recursive: true, force: true })
  }
})
