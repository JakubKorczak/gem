const SHELL_CACHE = 'gem-shell-v7'
const CORE_FILES = ['/manifest.webmanifest', '/icons/gem-icon.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png']

async function cacheAppShell() {
  const cache = await caches.open(SHELL_CACHE)
  const response = await fetch('/index.html', { cache: 'reload' })
  if (!response.ok) throw new Error('Nie udało się pobrać aplikacji')
  const html = await response.clone().text()
  const assetUrls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"?]+)["?]/g)].map((match) => match[1])
  await cache.put('/index.html', response.clone())
  await cache.put('/', response)
  await cache.addAll([...CORE_FILES, ...new Set(assetUrls)].map(url => new Request(url, { cache: 'reload' })))

  // The first page may load its fonts before this worker takes control.
  for (const url of assetUrls.filter(path => path.endsWith('.css'))) {
    const css = await (await cache.match(url)).text()
    const fonts = [...css.matchAll(/url\(["']?(\/assets\/[^"')]+\.woff2)["']?\)/g)].map(match => match[1])
    await cache.addAll([...new Set(fonts)])
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(cacheAppShell().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('gem-shell-') && key !== SHELL_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

async function networkFirst(request) {
  const cache = await caches.open(SHELL_CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request, response.clone())
    return response
  } catch (error) {
    const cached = await cache.match(request)
    if (cached) return cached
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Only the app can decide whether a validated snapshot is still actionable.
  if (url.pathname === '/api/market' || url.pathname === '/api/quotes') {
    event.respondWith(fetch(new Request(request, { cache: 'no-store' })))
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request).catch(() => caches.match('/index.html')))
    return
  }

  event.respondWith(
    caches.match(request, { cacheName: SHELL_CACHE }).then((cached) => cached || fetch(request).then(async (response) => {
      if (response.ok && url.pathname.startsWith('/assets/')) {
        const cache = await caches.open(SHELL_CACHE)
        await cache.put(request, response.clone())
      }
      return response
    })),
  )
})
