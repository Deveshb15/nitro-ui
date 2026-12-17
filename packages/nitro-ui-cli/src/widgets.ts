import { realpath } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { bundle } from 'nitro-ui-bundler'
import { bundleReleaseWithOptions } from 'nitro-ui-bundler/release'
import { parseAst } from 'rolldown/parseAst'
import { z } from 'zod'
import { readAppConfig } from './appConfig'
import { isMissingFile, writeChanged } from './files'
import type { NativeModule } from './nativeModules'
import { packageDirectory } from './packageDirectory'

// Widgets compile their JSX against nitro-ui-widgets, have no React to compile, and run the app's own bundler plugins.
async function widgetBundleOptions(root: string) {
  const config = await readAppConfig(root)
  return {
    target: 'widget',
    platform: 'ios',
    reactCompiler: false,
    jsxImportSource: 'nitro-ui-widgets',
    appPlugins: { root: root, entries: config.bundler.plugins },
  } as const
}

const familySchema = z.enum(['small', 'medium', 'large', 'extraLarge', 'accessoryCircular', 'accessoryRectangular', 'accessoryInline'])
const declarationSchema = z.object({
  kind: z.string().regex(/^[A-Za-z0-9._-]+$/).regex(/[A-Za-z0-9]/, 'Widget kind must contain a letter or digit.'),
  displayName: z.string(),
  description: z.string(),
  families: z.array(familySchema).min(1),
  background: z.string().optional(),
})

export type WidgetDeclaration = z.infer<typeof declarationSchema>
export type WidgetFamilyName = z.infer<typeof familySchema>

/** The app's `*.widget.tsx` files, sorted so generated code is stable. */
export async function findWidgetFiles(root: string, directory: string): Promise<string[]> {
  const glob = new Bun.Glob('**/*.widget.tsx')
  const files: string[] = []
  const widgetsDirectory = resolve(root, directory)
  try {
    for await (const path of glob.scan({ cwd: widgetsDirectory, absolute: true })) files.push(path)
  } catch (error) {
    if (isMissingFile(error)) return []
    throw error
  }
  return files.sort()
}

// Widget metadata is read from the syntax tree, so prepare never runs widget code, which may
// import Nitro modules that only load inside a runtime.
const literalSchema = z.object({ type: z.literal('Literal'), value: z.unknown() })
const arraySchema = z.object({ type: z.literal('ArrayExpression'), elements: z.array(z.unknown()) })
const wrapperSchema = z.object({ type: z.enum(['TSAsExpression', 'TSSatisfiesExpression', 'ParenthesizedExpression']), expression: z.unknown() })
const keySchema = z.union([
  z.object({ type: z.literal('Identifier'), name: z.string() }),
  z.object({ type: z.literal('Literal'), value: z.string() }),
])
const propertySchema = z.object({ type: z.literal('Property'), computed: z.literal(false), key: keySchema, value: z.unknown() })
const exportDefaultSchema = z.object({
  type: z.literal('ExportDefaultDeclaration'),
  declaration: z.unknown(),
})
const defineWidgetCallSchema = z.object({
  type: z.literal('CallExpression'),
  callee: z.object({ type: z.literal('Identifier'), name: z.literal('defineWidget') }),
  arguments: z.tuple([z.unknown()]),
})
const objectExpressionSchema = z.object({
  type: z.literal('ObjectExpression'),
  properties: z.array(z.unknown()),
})
const spreadElementSchema = z.object({ type: z.literal('SpreadElement') })
const computedPropertySchema = z.object({ type: z.literal('Property'), computed: z.literal(true) })
const programSchema = z.object({ body: z.array(z.unknown()) })
const metadataKeys = new Set(['kind', 'displayName', 'description', 'families', 'background'])

function unwrap(node: unknown): unknown {
  const wrapper = wrapperSchema.safeParse(node)
  if (wrapper.success) return unwrap(wrapper.data.expression)
  return node
}

function literalValue(node: unknown): unknown {
  const value = unwrap(node)
  const literal = literalSchema.safeParse(value)
  if (literal.success) return literal.data.value
  const array = arraySchema.safeParse(value)
  if (array.success) {
    const items: unknown[] = []
    for (const element of array.data.elements) {
      const item = literalValue(element)
      if (item === undefined) return undefined
      items.push(item)
    }
    return items
  }
  return undefined
}

async function readDeclaration(file: string): Promise<WidgetDeclaration> {
  const source = await Bun.file(file).text()
  const program = programSchema.parse(parseAst(source, { lang: 'tsx' }, file))
  let options: z.infer<typeof objectExpressionSchema> | undefined
  for (const statement of program.body) {
    const exported = exportDefaultSchema.safeParse(statement)
    if (exported.success === false) continue
    const call = defineWidgetCallSchema.safeParse(unwrap(exported.data.declaration))
    if (call.success === false) continue
    const parsedOptions = objectExpressionSchema.safeParse(unwrap(call.data.arguments[0]))
    if (parsedOptions.success) {
      options = parsedOptions.data
      break
    }
  }
  if (options === undefined) {
    throw new Error(`${file} must use \`export default defineWidget({ ... })\`.`)
  }
  const metadata: Record<string, unknown> = {}
  for (const node of options.properties) {
    if (spreadElementSchema.safeParse(node).success) {
      throw new Error(`${file}: write widget metadata properties directly instead of using object spread, so nitro-ui prepare can read them without running the widget.`)
    }
    if (computedPropertySchema.safeParse(node).success) {
      throw new Error(`${file}: write widget metadata property names as static keys, so nitro-ui prepare can read them without running the widget.`)
    }
    const property = propertySchema.safeParse(node)
    if (property.success === false) continue
    let key: string
    if (property.data.key.type === 'Identifier') {
      key = property.data.key.name
    } else {
      key = property.data.key.value
    }
    if (metadataKeys.has(key) === false) continue
    const value = literalValue(property.data.value)
    if (value === undefined) throw new Error(`${file}: write \`${key}\` as a literal, so nitro-ui prepare can read it without running the widget.`)
    metadata[key] = value
  }
  const parsed = declarationSchema.safeParse(metadata)
  if (parsed.success === false) throw new Error(`${file}: ${parsed.error.message}`)
  return parsed.data
}

/** Reads each widget's `defineWidget` metadata, which WidgetKit needs at build time. */
export async function readWidgetDeclarations(files: string[]): Promise<WidgetDeclaration[]> {
  const declarations: WidgetDeclaration[] = []
  const kinds = new Set<string>()
  const typeNames = new Set<string>()
  for (const file of files) {
    const declaration = await readDeclaration(file)
    if (kinds.has(declaration.kind)) throw new Error(`Two widgets use the kind "${declaration.kind}". Each kind must be unique.`)
    kinds.add(declaration.kind)
    const typeName = swiftTypeName(declaration.kind)
    if (typeNames.has(typeName)) {
      throw new Error(`Widget kind "${declaration.kind}" conflicts with another widget's generated Swift type "${typeName}".`)
    }
    typeNames.add(typeName)
    declarations.push(declaration)
  }
  return declarations
}

/** Writes the widget bundle's entry, which registers every widget with the native host. */
async function writeWidgetsEntry(root: string, files: string[]): Promise<string> {
  const imports = files.map((file, index) => `import widget${index} from ${JSON.stringify(file)}`)
  const list = files.map((_, index) => `widget${index}`).join(', ')
  const source = `// Generated by nitro-ui. Do not edit.
import { registerWidgets } from 'nitro-ui-widgets/register'
${imports.join('\n')}

registerWidgets([${list}])
`
  const entry = join(root, '.nitro/widgets/index.ts')
  await writeChanged(entry, source)
  return entry
}

/** Framework packages the widget extension links only when the widget bundle reaches them. */
export const optionalWidgetFrameworkModules = [
  { packageName: 'nitro-networking', name: 'NitroUINetworking', namespace: 'networking' },
  { packageName: 'nitro-ui-swiftui', name: 'NitroUISwiftUI', namespace: 'swiftui' },
] as const

export type OptionalWidgetFrameworkModule = (typeof optionalWidgetFrameworkModules)[number]

/** The native code the widget extension links: the app modules and framework packages the widget bundle imports. */
export interface WidgetNativeDependencies {
  modules: NativeModule[]
  frameworkModules: OptionalWidgetFrameworkModule[]
}

async function canonicalPath(path: string): Promise<string | undefined> {
  try {
    return await realpath(path)
  } catch (error) {
    if (isMissingFile(error)) return undefined
    throw error
  }
}

/**
 * Bundles the widgets without writing the result, and reads which Nitro module packages the
 * module graph reaches. Modules the widgets never import stay out of the extension, so the
 * linker can drop their code instead of keeping it alive through registration.
 */
export async function findWidgetNativeDependencies(options: {
  root: string
  frameworkDirectory: string
  files: string[]
  modules: NativeModule[]
}): Promise<WidgetNativeDependencies> {
  const entry = await writeWidgetsEntry(options.root, options.files)
  const output = await bundle(entry, undefined, await widgetBundleOptions(options.root))
  const moduleIds = output.output.flatMap((item) => {
    if (item.type === 'chunk') return item.moduleIds
    return []
  })
  const paths: string[] = []
  for (const id of moduleIds) {
    if (id.startsWith('\0')) continue
    const path = await canonicalPath(id)
    if (path !== undefined) paths.push(path)
  }
  function reaches(directory: string): boolean {
    let prefix: string
    if (directory.endsWith(sep)) {
      prefix = directory
    } else {
      prefix = `${directory}${sep}`
    }
    return paths.some((path) => path.startsWith(prefix))
  }
  const frameworkModules: OptionalWidgetFrameworkModule[] = []
  for (const module of optionalWidgetFrameworkModules) {
    const directory = await canonicalPath(packageDirectory(module.packageName, options.frameworkDirectory))
    if (directory !== undefined && reaches(directory)) frameworkModules.push(module)
  }
  const reachedModules: NativeModule[] = []
  for (const module of options.modules) {
    const directory = await canonicalPath(module.directory)
    if (directory !== undefined && reaches(directory)) reachedModules.push(module)
  }
  return {
    modules: reachedModules,
    frameworkModules: frameworkModules,
  }
}

/** Bundles the widgets for the extension: plain JavaScript in Debug, Hermes bytecode in Release. */
export async function bundleWidgets(options: { root: string; xcode: boolean; release: boolean; output: string | undefined }): Promise<void> {
  const { root } = options
  const config = await readAppConfig(root)
  const files = await findWidgetFiles(root, config.widgets)
  if (files.length === 0) throw new Error(`No *.widget.tsx files in ${join(root, config.widgets)}.`)
  const entry = await writeWidgetsEntry(root, files)
  let release: boolean
  let destination: string
  if (options.xcode) {
    const directory = process.env.TARGET_BUILD_DIR
    const resources = process.env.UNLOCALIZED_RESOURCES_FOLDER_PATH
    if (directory === undefined || resources === undefined) throw new Error('The --xcode option requires an Xcode build environment.')
    release = process.env.CONFIGURATION !== 'Debug'
    destination = join(directory, resources, release ? 'widgets.hbc' : 'widgets.js')
  } else {
    if (options.output === undefined) throw new Error('Specify --output or --xcode.')
    release = options.release
    destination = resolve(root, options.output)
  }
  if (release) {
    await bundleReleaseWithOptions(entry, destination, await widgetBundleOptions(root))
  } else {
    await bundle(entry, destination, await widgetBundleOptions(root))
  }
}

const swiftFamilies: Record<WidgetFamilyName, string> = {
  small: '.systemSmall',
  medium: '.systemMedium',
  large: '.systemLarge',
  extraLarge: '.systemExtraLarge',
  accessoryCircular: '.accessoryCircular',
  accessoryRectangular: '.accessoryRectangular',
  accessoryInline: '.accessoryInline',
}

function swiftStringLiteral(value: string): string {
  let result = '"'
  for (const char of value) {
    const code = char.codePointAt(0)
    if (char === '\\') result += '\\\\'
    else if (char === '"') result += '\\"'
    else if (char === '\n') result += '\\n'
    else if (char === '\r') result += '\\r'
    else if (char === '\t') result += '\\t'
    else if (char === '\0') result += '\\0'
    else if (code !== undefined && code < 0x20) result += `\\u{${code.toString(16)}}`
    else result += char
  }
  return `${result}"`
}

function swiftTypeName(kind: string): string {
  const words = kind.split(/[^A-Za-z0-9]+/).filter((word) => word.length > 0)
  const name = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('')
  if (/^[A-Za-z]/.test(name)) return `${name}Widget`
  return `Widget${name}`
}

/** Swift that declares each widget to WidgetKit, for the generated NitroUIAppWidgets target. */
export function widgetsSwiftSource(declarations: WidgetDeclaration[], modules: { target: string; property: string }[]): string {
  const structs = declarations.map((declaration) => {
    const families = declaration.families.map((family) => swiftFamilies[family]).join(', ')
    let background: string
    if (declaration.background === undefined) {
      background = ''
    } else {
      background = `,\n      background: ${swiftStringLiteral(declaration.background)}`
    }
    return `public struct ${swiftTypeName(declaration.kind)}: Widget {
  public init() {}

  public var body: some WidgetConfiguration {
    NitroWidgetConfiguration.make(
      kind: ${swiftStringLiteral(declaration.kind)},
      displayName: ${swiftStringLiteral(declaration.displayName)},
      description: ${swiftStringLiteral(declaration.description)},
      families: [${families}]${background},
      modules: NitroUIAppWidgets.modules
    )
  }
}`
  })
  const list = declarations.map((declaration) => `    ${swiftTypeName(declaration.kind)}()`)
  const imports = modules.map((module) => `internal import ${module.target}`)
  const properties = modules.map((module) => `.${module.property}`)
  return `// Generated by nitro-ui prepare. Do not edit.
public import SwiftUI
internal import WidgetKit
internal import NitroWidgetsExtension
${imports.join('\n')}

/// The app's widgets. Return them from the widget extension's \`WidgetBundle\`.
public enum NitroUIAppWidgets {
  @MainActor @WidgetBundleBuilder
  public static var widgets: some Widget {
${list.join('\n')}
  }

  /// The native modules the widgets import.
  static var modules: [RuntimeModule] {
    return [${properties.join(', ')}]
  }
}

${structs.join('\n\n')}
`
}
