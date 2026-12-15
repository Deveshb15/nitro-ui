import { beforeEach, describe, it } from 'nitro-ui-harness'

// Each step fits the 5 s timeout. Together they take longer than the host used to wait for one test.
const stepTimeout = 5_000
const stepDuration = 4_000

function step() {
  return new Promise<void>((resolve) => setTimeout(resolve, stepDuration))
}

describe('a test whose hooks and body together take longer than one step', () => {
  beforeEach(step)
  beforeEach(step)
  beforeEach(step)

  // A fixed timeout, so a different --test-timeout can't hide the bug or time out a step.
  it('passes instead of timing out the app', step, stepTimeout)
})
