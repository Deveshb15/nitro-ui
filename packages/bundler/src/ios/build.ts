import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { run } from '../run'

type Device = { name: string; udid: string; state: string }
export type IOSProject = {
  project: string
  scheme: string
  /** The application target to launch, when the scheme builds several. */
  target: string | undefined
}
export type IOSBuild = { udid: string; app: string }

function isDevice(value: unknown): value is Device {
  return value != null && typeof value === 'object' &&
    'name' in value && typeof value.name === 'string' &&
    'udid' in value && typeof value.udid === 'string' &&
    'state' in value && typeof value.state === 'string'
}

function derivedDataPath(root: string) {
  return join(root, '.nitro', 'ios')
}

function xcodebuild({ project, scheme }: IOSProject, root: string, destination: string) {
  return [
    'xcrun', 'xcodebuild', '-quiet', '-project', project, '-scheme', scheme,
    '-configuration', 'Debug', '-destination', destination,
    '-derivedDataPath', derivedDataPath(root),
  ]
}

/**
 * Asks Xcode where the scheme's application target puts its app, which need not be named after the scheme.
 * The path is the same for every simulator, so no simulator has to be booted.
 */
async function appPath(root: string, ios: IOSProject, signal: AbortSignal) {
  const destination = 'generic/platform=iOS Simulator'
  const response: unknown = JSON.parse(await run([...xcodebuild(ios, root, destination), '-showBuildSettings', '-json'], { signal }))
  const apps = (Array.isArray(response) ? response : []).flatMap((item: unknown) => {
    if (item == null || typeof item !== 'object' || !('target' in item) || !('buildSettings' in item)) return []
    const { target, buildSettings } = item
    if (buildSettings == null || typeof buildSettings !== 'object' ||
        !('PRODUCT_TYPE' in buildSettings) || buildSettings.PRODUCT_TYPE !== 'com.apple.product-type.application' ||
        !('TARGET_BUILD_DIR' in buildSettings) || typeof buildSettings.TARGET_BUILD_DIR !== 'string' ||
        !('FULL_PRODUCT_NAME' in buildSettings) || typeof buildSettings.FULL_PRODUCT_NAME !== 'string') return []
    if (ios.target !== undefined && target !== ios.target) return []
    return [join(buildSettings.TARGET_BUILD_DIR, buildSettings.FULL_PRODUCT_NAME)]
  })
  const [app] = apps
  if (apps.length !== 1 || app === undefined) throw new Error('Set ios.target in app.json to select the application target to launch.')
  return app
}

/** Returns the booted iPhone simulator, or boots the first available one. */
async function bootIPhone(signal: AbortSignal) {
  const response: unknown = JSON.parse(await run(['xcrun', 'simctl', 'list', 'devices', 'available', '--json'], { signal }))
  if (response == null || typeof response !== 'object' || !('devices' in response) ||
      response.devices == null || typeof response.devices !== 'object' || Array.isArray(response.devices)) {
    throw new Error('Could not read available iOS simulators.')
  }
  const iphones = Object.values(response.devices).flatMap((devices) =>
    Array.isArray(devices) ? devices.filter(isDevice) : [],
  ).filter((device) => device.name.startsWith('iPhone'))
  const device = iphones.find((device) => device.state === 'Booted') ?? iphones[0]
  if (device == null) throw new Error('Install an iPhone simulator in Xcode first.')

  if (device.state !== 'Booted') {
    // A cold boot can take a while, and nothing else shows until it finishes.
    console.log(`Booting ${device.name}…`)
    await run(['xcrun', 'simctl', 'boot', device.udid], { signal })
  }
  await run(['xcrun', 'simctl', 'bootstatus', device.udid, '-b'], { signal })
  return device
}

/** Builds the Debug app for a booted iPhone simulator. */
export async function buildIOS(root: string, ios: IOSProject, signal: AbortSignal): Promise<IOSBuild> {
  const device = await bootIPhone(signal)
  console.log(`Building for ${device.name}…`)
  await run([...xcodebuild(ios, root, `id=${device.udid}`), 'build'], { signal })
  return { udid: device.udid, app: await appPath(root, ios, signal) }
}

/** Returns the last Debug build for a booted iPhone simulator without building. */
export async function lastIOSBuild(root: string, ios: IOSProject, signal: AbortSignal): Promise<IOSBuild> {
  const app = await appPath(root, ios, signal)
  if (existsSync(app) === false) throw new Error('No iOS build yet. Press i to build and open the app first.')
  const device = await bootIPhone(signal)
  return { udid: device.udid, app }
}
