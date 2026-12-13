// Messages between the harness host and the app, sent as JSON text over the `/harness` WebSocket.

/** An error with its stack, which the host maps back to source files. */
export type SerializedError = { message: string; stack: string }

export type TestStatus = 'passed' | 'failed' | 'skipped' | 'todo'

/** Starts one test file in a fresh runtime. */
export type RunMessage = {
  type: 'run'
  file: string
  /** Runs only tests whose full name matches this regular expression source. */
  testNamePattern: string | null
  /** Default timeout in milliseconds for each test and hook. */
  testTimeout: number
}

/** Asks the app to reload its runtime before the next file. */
export type ReloadMessage = { type: 'reload' }

export type HostMessage = RunMessage | ReloadMessage

/** Sent once the runtime has connected and can run a file. */
export type HelloMessage = { type: 'hello'; platform: string }

/** Lists every test in the file once it has loaded, so the host can report tests a crash kept from running. */
export type CollectedMessage = { type: 'collected'; paths: string[][] }

/** A test started. The host waits up to its timeout before treating the app as stuck. */
export type TestStartMessage = { type: 'test-start'; path: string[]; timeout: number }

/** A hook or test body started with its own timeout, so the host restarts its wait. */
export type StepMessage = { type: 'step'; timeout: number }

export type TestResultMessage = {
  type: 'test-result'
  path: string[]
  status: TestStatus
  duration: number
  errors: SerializedError[]
}

export type ConsoleMessage = { type: 'console'; level: 'log' | 'info' | 'debug' | 'warn' | 'error'; message: string }

/** Ends a file. `errors` holds failures outside tests, such as import errors and `afterAll` hooks. */
export type FileDoneMessage = { type: 'file-done'; errors: SerializedError[] }

export type AppMessage = HelloMessage | CollectedMessage | TestStartMessage | StepMessage | TestResultMessage | ConsoleMessage | FileDoneMessage
