import { expect, spyOn, test } from 'bun:test'
import { tmpdir } from 'node:os'
import { startTestServers } from '../src/test'

// Tests reach servers at localhost, which resolves to ::1, 127.0.0.1 or both.
for (const hostname of ['::1', '127.0.0.1']) {
  test(`a test server listening only on ${hostname} is reused instead of started again`, async () => {
    const server = Bun.listen({ hostname: hostname, port: 0, socket: { data() {} } })
    const spawn = spyOn(Bun, 'spawn')
    try {
      const stop = await startTestServers([{ command: ['test-server'], port: server.port }], tmpdir())
      stop()
      expect(spawn).not.toHaveBeenCalled()
    } finally {
      spawn.mockRestore()
      server.stop(true)
    }
  })
}
