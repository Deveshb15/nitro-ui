// Serves responses whose headers Bun.serve rewrites, such as a 304 that keeps its Content-Length or a body shorter than it.
// `nitro-ui test` starts it through `harness.servers` in app.json and forwards its port to Android devices.
import { createServer } from 'node:http'

const port = Number(process.env.PORT ?? 9877)

const server = createServer((request, response) => {
  if (request.url === '/not-modified') {
    response.writeHead(304, { 'Content-Length': '1000000' })
    response.end()
    return
  }
  if (request.url === '/cut-short') {
    // Without a type, iOS waits for more bytes before it reports the response.
    response.writeHead(200, { 'Content-Length': '1000', 'Content-Type': 'application/octet-stream' })
    response.write('x'.repeat(100))
    setTimeout(() => response.destroy(), 100)
    return
  }
  response.writeHead(404)
  response.end()
})

server.listen(port, '0.0.0.0', () => console.log(`Raw header server listening on port ${port}`))
