import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))

describe('kontrakt PWA', () => {
  it('przekazuje błędy API do aplikacji bez zastępowania ich zapisem', () => {
    const worker = readFileSync(`${projectRoot}/public/sw.js`, 'utf8')
    expect(worker).toContain("new Request(request, { cache: 'no-store' })")
    expect(worker).not.toContain('X-GEM-Cache')
    expect(worker).toContain("url.pathname === '/api/market' || url.pathname === '/api/quotes'")
  })

  it('synchronizuje wersję rejestracji workera i cache', () => {
    const worker = readFileSync(`${projectRoot}/public/sw.js`, 'utf8')
    const entry = readFileSync(`${projectRoot}/src/main.tsx`, 'utf8')

    expect(worker).toContain("const SHELL_CACHE = 'gem-shell-v7'")
    expect(worker).not.toContain('DATA_CACHE')
    expect(entry).toContain("register('/sw.js?v=7')")
  })

  it('ma komplet ikon zadeklarowanych w manifeście', () => {
    const manifest = JSON.parse(readFileSync(`${projectRoot}/public/manifest.webmanifest`, 'utf8')) as {
      icons: Array<{ src: string }>
    }
    expect(manifest.icons.length).toBeGreaterThan(0)
    expect(manifest.icons.every((icon) => existsSync(`${projectRoot}/public${icon.src}`))).toBe(true)
  })
})
