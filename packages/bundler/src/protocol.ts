import type { BindingClientHmrUpdate } from 'rolldown/experimental'

type HmrUpdate = BindingClientHmrUpdate['update']

// Messages the dev server sends to the client.
export type Connected = { type: 'Connected'; clientId: string }
export type DevMenuCommand = { type: 'ToggleDevMenu' }
export type BuildError = { type: 'BuildError'; title: string; message: string }
// The server keeps patch source maps to symbolicate stack traces.
export type Patch = Omit<Extract<HmrUpdate, { type: 'Patch' }>, 'sourcemap' | 'sourcemapFilename'>
export type Update = Patch | Extract<HmrUpdate, { type: 'FullReload' }> | BuildError

// Console output the client sends to the dev server.
export type ConsoleLog = { level: 'log' | 'info' | 'debug' | 'warn' | 'error'; message: string }
