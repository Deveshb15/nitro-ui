import type { HookFunction, SuiteNode, TestNode } from './collect'
import { resetAssertionCount, verifyAssertionCount } from './expect'
import type { SerializedError, TestStatus } from './protocol'

export type ExecuteOptions = {
  testNamePattern: RegExp | undefined
  testTimeout: number
  onTestStart(path: string[], timeout: number): Promise<void>
  /** Runs before each hook or test body, each of which has its own timeout. */
  onStep(timeout: number): Promise<void>
  onTestResult(path: string[], status: TestStatus, duration: number, errors: SerializedError[]): Promise<void>
  /** Runs after each test's own `afterEach` hooks, for harness cleanup such as unmounting. */
  afterEachTest(): Promise<void>
  /** Returns errors thrown outside the test's own call stack since the last call, such as from timers. */
  takeUncaughtErrors(): SerializedError[]
}

type Planned = { test: TestNode; path: string[]; status: 'run' | 'skipped' | 'todo' }

/** Converts a thrown value to text the host can show and symbolicate. */
export function serializeError(error: unknown): SerializedError {
  if (error instanceof Error) {
    const header = `${error.name}: ${error.message}`
    const stack = error.stack ?? header
    return { message: error.message, stack: stack.startsWith(header) ? stack : `${header}\n${stack}` }
  }
  const message = `Thrown value: ${String(error)}`
  return { message: message, stack: message }
}

function hasOnly(suite: SuiteNode): boolean {
  return suite.children.some((child) => child.mode === 'only' || (child.kind === 'suite' && hasOnly(child)))
}

// Decides each test's status before running, so groups with nothing to run skip their hooks.
function plan(suite: SuiteNode, path: string[], focused: boolean, skipped: boolean, options: { only: boolean; pattern: RegExp | undefined }): Map<TestNode, Planned> {
  const planned = new Map<TestNode, Planned>()
  for (const child of suite.children) {
    const childPath = [...path, child.name]
    const childFocused = focused || child.mode === 'only'
    const childSkipped = skipped || child.mode === 'skip'
    if (child.kind === 'suite') {
      for (const [test, entry] of plan(child, childPath, childFocused, childSkipped, options)) planned.set(test, entry)
      continue
    }
    let status: Planned['status']
    if (child.mode === 'todo') status = 'todo'
    else if (childSkipped || (options.only && childFocused === false)) status = 'skipped'
    else if (options.pattern !== undefined && options.pattern.test(childPath.join(' ')) === false) status = 'skipped'
    else status = 'run'
    planned.set(child, { test: child, path: childPath, status: status })
  }
  return planned
}

function withTimeout(fn: HookFunction, timeout: number, label: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeout} ms.`)), timeout)
    Promise.resolve().then(fn).then(() => {
      clearTimeout(timer)
      resolve()
    }, (error: unknown) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

/**
 * Runs a file's collected tests in order and reports each result.
 * @returns Errors outside tests, from `afterAll` hooks.
 */
export async function execute(root: SuiteNode, options: ExecuteOptions): Promise<SerializedError[]> {
  const planned = plan(root, [], false, false, { only: hasOnly(root), pattern: options.testNamePattern })
  const fileErrors: SerializedError[] = []

  function runnable(suite: SuiteNode): boolean {
    return suite.children.some((child) => child.kind === 'suite' ? runnable(child) : planned.get(child)?.status === 'run')
  }

  async function step(fn: HookFunction, timeout: number, label: string) {
    await options.onStep(timeout)
    await withTimeout(fn, timeout, label)
  }

  async function report(entry: Planned, status: TestStatus, errors: SerializedError[], duration = 0) {
    await options.onTestResult(entry.path, status, duration, errors)
  }

  async function reportAll(suite: SuiteNode, status: (entry: Planned) => TestStatus, errors: SerializedError[]) {
    for (const child of suite.children) {
      if (child.kind === 'suite') await reportAll(child, status, errors)
      else {
        const entry = planned.get(child)
        if (entry !== undefined) await report(entry, status(entry), entry.status === 'run' ? errors : [])
      }
    }
  }

  async function runTest(entry: Planned, fn: HookFunction, chain: SuiteNode[]) {
    const timeout = entry.test.timeout ?? options.testTimeout
    await options.onTestStart(entry.path, timeout)
    const errors: SerializedError[] = []
    const start = performance.now()
    resetAssertionCount()
    let setUp = true
    for (const suite of chain) {
      for (const hook of suite.beforeEach) {
        if (setUp === false) break
        try {
          await step(hook, timeout, 'beforeEach hook')
        } catch (error) {
          errors.push(serializeError(error))
          setUp = false
        }
      }
    }
    if (setUp) {
      try {
        await step(fn, timeout, 'Test')
        const assertionError = verifyAssertionCount()
        if (assertionError !== undefined) errors.push(serializeError(assertionError))
      } catch (error) {
        errors.push(serializeError(error))
      }
    }
    for (const suite of [...chain].reverse()) {
      for (const hook of [...suite.afterEach].reverse()) {
        try {
          await step(hook, timeout, 'afterEach hook')
        } catch (error) {
          errors.push(serializeError(error))
        }
      }
    }
    try {
      await options.afterEachTest()
    } catch (error) {
      errors.push(serializeError(error))
    }
    errors.push(...options.takeUncaughtErrors())
    await report(entry, errors.length === 0 ? 'passed' : 'failed', errors, performance.now() - start)
  }

  async function runSuite(suite: SuiteNode, chain: SuiteNode[]) {
    const nextChain = [...chain, suite]
    if (runnable(suite) === false) {
      await reportAll(suite, (entry) => entry.status === 'todo' ? 'todo' : 'skipped', [])
      return
    }
    for (const hook of suite.beforeAll) {
      try {
        await step(hook, options.testTimeout, 'beforeAll hook')
      } catch (error) {
        // Jest fails every test in the group when its setup fails.
        await reportAll(suite, (entry) => entry.status === 'run' ? 'failed' : entry.status === 'todo' ? 'todo' : 'skipped', [serializeError(error)])
        await runAfterAll(suite)
        return
      }
    }
    for (const child of suite.children) {
      if (child.kind === 'suite') {
        await runSuite(child, nextChain)
        continue
      }
      const entry = planned.get(child)
      if (entry === undefined) continue
      if (entry.status === 'run' && child.fn !== undefined) await runTest(entry, child.fn, nextChain)
      else await report(entry, entry.status === 'todo' ? 'todo' : 'skipped', [])
    }
    await runAfterAll(suite)
  }

  async function runAfterAll(suite: SuiteNode) {
    for (const hook of [...suite.afterAll].reverse()) {
      try {
        await step(hook, options.testTimeout, 'afterAll hook')
      } catch (error) {
        fileErrors.push(serializeError(error))
      }
    }
  }

  await runSuite(root, [])
  fileErrors.push(...options.takeUncaughtErrors())
  return fileErrors
}
