import { join, resolve } from 'node:path'
import { readAppConfig } from './appConfig'
import { packageDirectory } from './packageDirectory'

export async function start(root: string): Promise<void> {
  const config = await readAppConfig(root)
  const bundler = packageDirectory('nitro-ui-bundler', resolve(import.meta.dir, '..'))
  const server = Bun.spawn([
    process.execPath, join(bundler, 'src/dev.ts'), resolve(root, config.entry),
    '--ios-project', resolve(root, config.ios.project),
    '--ios-scheme', config.ios.scheme,
    ...(config.ios.target === undefined ? [] : ['--ios-target', config.ios.target]),
    '--react-compiler', String(config.reactCompiler),
    '--root', root,
    '--plugins', JSON.stringify(config.bundler.plugins),
  ], { cwd: root, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' })
  process.exitCode = await server.exited
}
