import express from 'express'
import { createServer as createViteServer } from 'vite'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { marketResponse } from './server/market-response.js'
import { dashboardData } from './server/dashboard.js'

const app = express()
app.disable('x-powered-by')
const port = Number(process.env.PORT ?? 5173)
const root = path.dirname(fileURLToPath(import.meta.url))
app.get('/api/quotes', async (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  const { status, body } = await dashboardData(new URL(request.originalUrl, 'http://localhost'))
  return response.status(status).json(body)
})
app.all('/api/quotes', (_request, response) => {
  response.setHeader('Allow', 'GET')
  return response.status(405).json({ error: 'Metoda niedozwolona' })
})
app.get('/api/market', async (_request, response) => {
  const { status, body } = await marketResponse()
  response.setHeader('Cache-Control', 'no-store')
  return response.status(status).json(body)
})
app.all('/api/market', (_request, response) => {
  response.setHeader('Allow', 'GET')
  return response.status(405).json({ error: 'Metoda niedozwolona' })
})

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')))
  app.get('*splat', (_request, response) => response.sendFile(path.join(root, 'dist', 'index.html')))
} else {
  const vite = await createViteServer({ server: { middlewareMode: true, hmr: { port: 24679 } }, appType: 'spa' })
  app.use(vite.middlewares)
}

app.listen(port, '127.0.0.1', () => {
  console.log(`GEM Kompas działa na http://127.0.0.1:${port}`)
})
