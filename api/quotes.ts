import { dashboardData } from '../server/dashboard.js'

export default {
  async fetch(request: Request) {
    if (request.method !== 'GET') {
      return Response.json({ error: 'Metoda niedozwolona' }, { status: 405, headers: { Allow: 'GET' } })
    }
    const { status, body } = await dashboardData(new URL(request.url))
    return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
  },
}
