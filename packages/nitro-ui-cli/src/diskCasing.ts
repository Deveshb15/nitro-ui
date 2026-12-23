import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/**
 * Returns the path with the casing its folders have on disk. Symlinks stay in the path as typed, because
 * relative options such as `--output ../dist` start from it. The bundler replaces them with their target.
 */
export function diskCasing(path: string): string {
  const parent = dirname(path)
  if (parent === path) return path.replace(/^[a-z]:/, (drive) => drive.toUpperCase())
  let name = basename(path)
  try {
    // `realpathSync` without `.native` returns the casing as typed.
    if (lstatSync(path).isSymbolicLink() === false) name = basename(realpathSync.native(path))
  } catch {
    // The path doesn't exist or can't be read, so its casing is unknown.
  }
  return join(diskCasing(parent), name)
}
