import { marketResponse } from '../server/market-response.js'

export default {
  async fetch(request: Request) {
    if (request.method !== 'GET') {
      return Response.json(
        { error: 'Metoda niedozwolona' },
        { status: 405, headers: { Allow: 'GET' } },
      )
    }

    const { status, body } = await marketResponse()
    return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
  },
}
