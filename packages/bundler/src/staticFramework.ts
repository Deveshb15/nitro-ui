import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { URL } from 'node:url'
import { build, type OutputChunk, type Plugin, type SourceMap } from 'rolldown'
import { buildOptions } from './buildOptions'
import type { BundleOptions } from './bundle'
import { plainExports } from './plainExports'

const frameworkPackages = /^(?:react|nitro-ui-(?:core|navigation|renderer|runtime))(?:\/|$)/

/** Resolve package imports through the app's dependency graph, including symlinked workspaces. */
function collectFrameworkRoots(roots: Set<string>): Plugin {
  return {
    name: 'nitro-ui-static-framework',
    resolveId: {
      filter: { id: frameworkPackages },
      async handler(source, importer, options) {
        const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
        if (resolved !== null) roots.add(resolved.id)
        return resolved
      },
    },
  }
}

function collectNativeChunks(chunks: Map<string, OutputChunk>, roots: Set<string>): Set<OutputChunk> {
  const native = new Set<OutputChunk>()
  function visit(chunk: OutputChunk): void {
    if (native.has(chunk)) return
    if (chunk.isEntry) throw new Error('The native framework imports the application entry.')
    native.add(chunk)
    for (const id of [...chunk.imports, ...chunk.dynamicImports]) {
      const dependency = chunks.get(id)
      if (dependency === undefined) throw new Error(`The native framework could not resolve chunk ${id}.`)
      visit(dependency)
    }
  }
  for (const chunk of chunks.values()) {
    if (chunk.isEntry) continue
    const hasFrameworkRoot = chunk.moduleIds.some((id) => roots.has(id))
    if (hasFrameworkRoot) visit(chunk)
  }
  return native
}

interface AppChunkMap {
  /** Zero-based line where the chunk starts in the assembled application script. */
  line: number
  map: SourceMap
}

function chunkFactories(chunks: Pick<OutputChunk, 'fileName' | 'code' | 'map'>[], prefix = '') {
  let code = prefix
  let line = prefix.split('\n').length - 1
  const maps: AppChunkMap[] = []
  for (const [index, chunk] of chunks.entries()) {
    const header = `${index === 0 ? '' : ',\n'}${JSON.stringify(`./${chunk.fileName}`)}: function(require, module, exports) {\n`
    code += header
    line += header.split('\n').length - 1
    if (chunk.map !== null) maps.push({ line: line, map: chunk.map })
    const body = `${chunk.code}\n}`
    code += body
    line += body.split('\n').length - 1
  }
  return { code: code, maps: maps }
}

export async function splitStaticFramework(entry: string, options: BundleOptions, sourceMaps = false) {
  const roots = new Set<string>()
  const input = buildOptions(entry, options)
  const collectRoots = collectFrameworkRoots(roots)
  const result = await build({
    ...input,
    plugins: [input.plugins, collectRoots],
    write: false,
    output: {
      format: 'cjs',
      sourcemap: sourceMaps ? 'hidden' : false,
      entryFileNames: 'app.js',
      chunkFileNames: '[name]-[hash].js',
      strictExecutionOrder: true,
      dynamicImportInCjs: false,
      codeSplitting: { groups: [{ name: 'framework', test: (id) => roots.has(id), includeDependenciesRecursively: true }] },
    },
  })

  const chunks = new Map<string, OutputChunk>()
  let entryChunk: OutputChunk | undefined
  for (const output of result.output) {
    if (output.type !== 'chunk') continue
    chunks.set(output.fileName, output)
    if (!output.isEntry) continue
    // The plain release bundle can't split code either, so refuse instead of starting the wrong entry.
    if (entryChunk !== undefined) {
      throw new Error(`The release bundle has more than one entry chunk: ${entryChunk.fileName} and ${output.fileName}. Check app.json's bundler.plugins for a plugin that emits a chunk.`)
    }
    entryChunk = output
  }
  if (entryChunk === undefined) throw new Error('The release bundle is missing its entry chunk.')

  const native = collectNativeChunks(chunks, roots)
  const allChunks = Array.from(chunks.values())
  const app = allChunks.filter((chunk) => !native.has(chunk))
  // Application bytecode reads framework exports wherever it renders a component or calls a hook.
  const nativeChunks = Array.from(native, (chunk) => ({ fileName: chunk.fileName, code: plainExports(chunk.fileName, chunk.code, chunk.exports), map: null }))
  const frameworkFactories = chunkFactories(nativeChunks).code
  const loaderURL = new URL('./runtime/staticFramework.js', import.meta.url)
  const loader = await readFile(loaderURL, 'utf8')
  const frameworkCode = `${loader}
const requireFramework = createChunkLoader({${frameworkFactories}})
function start(factories, entry) {
  const requireApp = createChunkLoader(factories, requireFramework)
  return requireApp(entry)
}`
  const hash = createHash('sha256')
  hash.update(frameworkCode)
  const fingerprint = hash.digest('hex')
  const id = JSON.stringify(fingerprint)
  const entryId = JSON.stringify(`./${entryChunk.fileName}`)
  const hasExports = entryChunk.exports.length > 0
  const assignExports = hasExports ? 'var NitroExample = ' : ''
  const returnExports = hasExports ? 'return ' : ''
  const appFactories = chunkFactories(app, `${assignExports}(function () {
  const framework = globalThis.__nitroUIFramework
  if (framework?.id !== ${id}) throw new Error('Rebuild the app and its bytecode with the same native framework.')
  ${returnExports}framework.start({`)
  return {
    appMaps: appFactories.maps,
    framework: `(function () {\n${frameworkCode}\nglobalThis.__nitroUIFramework = { id: ${id}, start: start }\n})()\n`,
    app: `${appFactories.code}}, ${entryId})
})()\n`,
  }
}
