import { readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { readAppConfig } from './appConfig'
import { readEnvFiles } from 'nitro-ui-bundler/env'
import { writeEnvTypes } from './env'
import { writeAppPackage, type AppWidgets } from './appPackage'
import { directoryExists, isMissingFile, writeChanged } from './files'
import { prepareAppGroup, prepareURLScheme } from './iosWidgetsProject'
import { linkNativePackages } from './linkNativePackages'
import { discoverModules, generateModules, linkIOSModules, linkSwiftPackage, type NativeModule } from './nativeModules'
import { nativePackages } from './nativePackages'
import { packageDirectory } from './packageDirectory'
import { prepareAndroid } from './prepareAndroid'
import { upgradeStatus } from './upgrade'
import { findWidgetFiles, findWidgetNativeDependencies, readWidgetDeclarations, writeLinkedWidgetModules } from './widgets'
import { writeXcodeSettings } from './xcodeSettings'

const packagesSchema = z.object({ packages: z.record(z.string(), z.string()) })

/** Whether a package the iOS build linked before now lives in another directory. */
async function iosPackageMoved(metadataPath: string, packages: Record<string, string>): Promise<boolean> {
  let contents: string
  try {
    contents = await readFile(metadataPath, 'utf8')
  } catch (error) {
    if (isMissingFile(error)) return true
    throw error
  }
  let metadata: unknown
  try {
    metadata = JSON.parse(contents)
  } catch {
    return true
  }
  const parsed = packagesSchema.safeParse(metadata)
  if (parsed.success === false) return true
  const previous = parsed.data.packages
  return Object.entries(packages).some(([name, directory]) => previous[name] !== undefined && previous[name] !== directory)
}

/** Prepares the native projects. `envFile` is the file `--env-file` selected, or undefined for the app root's `.env` files. */
export async function prepare(root: string, clean: boolean, envFile: string | undefined): Promise<void> {
  const config = await readAppConfig(root)
  // A missing or malformed env file fails here, before any native build starts.
  if (envFile !== undefined) readEnvFiles(root, 'development', envFile)
  await writeEnvTypes(root)
  const frameworkDirectory = resolve(import.meta.dir, '..')
  const providerName = config.layoutEngine ?? 'nitro-ui-layout-starlight'
  const providerRoot = config.layoutEngine === undefined ? frameworkDirectory : root
  const provider = packageDirectory(providerName, providerRoot)
  const modules = await discoverModules(root, config.modules)
  await generateModules({ root: root, frameworkDirectory: frameworkDirectory, modules: modules, clean: clean })
  const ios = resolve(root, config.ios.project)
  // Xcode doesn't run on Windows, and the Swift package links include file links that need Developer Mode there.
  if (process.platform !== 'win32' && await directoryExists(ios)) {
    const iosModules: NativeModule[] = []
    for (const module of modules) {
      const header = join(module.directory, 'nitrogen/generated/apple/c++/include', module.name, `${module.name}Autolinking.hpp`)
      if (await Bun.file(header).exists()) iosModules.push(module)
    }
    const packages: Record<string, string> = {
      'nitro-core': packageDirectory('nitro-core', frameworkDirectory),
      'layout-provider': provider,
    }
    for (const item of nativePackages) packages[item.name] = packageDirectory(item.name, frameworkDirectory)
    for (const module of iosModules) packages[module.wrapper] = module.directory
    const packagesPath = join(root, '.nitro/ios-packages.json')
    // Bun moves every package into node_modules/.bun once the app has a workspace package, as nitro-ui module adds.
    // Clang's module cache then holds the same modules at their old paths, so rebuild the app from scratch.
    // Clear the build before recording the new directories, so an interrupted run still clears it on the next one.
    if (await iosPackageMoved(packagesPath, packages)) await rm(join(root, '.nitro/build'), { recursive: true, force: true })
    const serializedPackages = JSON.stringify({ packages: packages }, undefined, 2)
    await writeChanged(packagesPath, `${serializedPackages}\n`)
    const nativeDirectory = join(root, '.nitro/native')
    const moduleNames = iosModules.map((module) => module.wrapper)
    moduleNames.push('layout-provider')
    await linkNativePackages({ directory: nativeDirectory, frameworkDirectory: frameworkDirectory, moduleNames: moduleNames })
    const linkedProvider = join(nativeDirectory, 'layout-provider')
    await linkSwiftPackage(linkedProvider, provider, true)
    await linkIOSModules(root, iosModules)
    const widgetFiles = await findWidgetFiles(root, config.widgets)
    const declarations = await readWidgetDeclarations(widgetFiles)
    let widgets: AppWidgets | undefined
    if (declarations.length === 0) {
      widgets = undefined
    } else {
      if (iosModules.some((module) => module.name === 'NitroWidgets') === false) {
        throw new Error('The app has *.widget.tsx files but does not depend on nitro-ui-widgets. Run bun add nitro-ui-widgets.')
      }
      const dependencies = await findWidgetNativeDependencies({ root: root, frameworkDirectory: frameworkDirectory, files: widgetFiles, modules: iosModules, envFile: envFile })
      widgets = { declarations: declarations, dependencies: dependencies }
      await writeLinkedWidgetModules(root, dependencies)
    }
    await writeAppPackage(root, iosModules, widgets)
    await prepareAppGroup(root, config)
    await prepareURLScheme(root, config)
    await writeXcodeSettings(root, envFile)
  }
  const android = resolve(root, config.android.project)
  if (await directoryExists(android)) await prepareAndroid(root, frameworkDirectory, modules, provider, envFile, android, config.ota.enabled)
  const status = await upgradeStatus(root)
  const statusPath = join(root, '.nitro/upgrade.json')
  const contents = JSON.stringify(status, undefined, 2)
  await writeChanged(statusPath, `${contents}\n`)
  if (clean) {
    const buildDirectory = join(root, '.nitro/build')
    const androidBuild = join(root, '.nitro/android/runtime-build')
    const androidCxx = join(root, '.nitro/android/cxx')
    await rm(buildDirectory, { recursive: true, force: true })
    await rm(androidBuild, { recursive: true, force: true })
    await rm(androidCxx, { recursive: true, force: true })
  }
  console.log(`Prepared ${config.name}: resolved framework sources and ${modules.length} app modules.`)
  if (status.status === 'pending') console.log('Native project changes are pending. Run nitro-ui upgrade to read the migration guides.')
}
