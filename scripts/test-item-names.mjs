// Prueba rápida de los nombres en el idioma del usuario: node scripts/test-item-names.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// item-names.ts es TypeScript: se empaqueta con esbuild (ya viene con vite)
const dir = mkdtempSync(join(tmpdir(), 'goblin-names-'))
const out = join(dir, 'item-names.mjs')

execFileSync(
  process.execPath,
  [resolve('node_modules/esbuild/bin/esbuild'), 'electron/main/item-names.ts', '--bundle', '--platform=node', '--format=esm', `--outfile=${out}`, '--log-level=error'],
  { stdio: 'inherit' }
)

const calls = []
globalThis.fetch = async (url, init) => {
  const u = String(url)
  calls.push(u)
  if (u.includes('/api/companion/item-names/')) {
    const ids = new URL(u).searchParams.get('ids').split(',')
    const names = {}
    for (const id of ids) if (id === '2589') names[id] = 'Paño de lino'
    assert.equal(init.headers['X-Companion-Token'], 'tok')
    return { ok: true, json: async () => ({ success: true, locale: 'es_MX', names }) }
  }
  if (u.includes('nether.wowhead.com')) {
    return { ok: true, json: async () => ({ quality: 1, icon: 'inv_fabric_linen_01', name: 'Linen Cloth' }) }
  }
  if (u.includes('/api/companion/ping/')) {
    return { ok: true, json: async () => ({ success: true, server_time: 't', user: 'diego', item_locale: 'pt_BR' }) }
  }
  throw new Error('unexpected ' + u)
}

const http = await import(pathToFileURL(out).href)
const settings = { djangoUrl: 'http://localhost:8000', companionToken: 'tok' }

assert.equal(http.getItemLocale(), 'en_US')

// Varias peticiones seguidas se agrupan en UNA llamada al servidor
const [a, b, c] = await Promise.all([
  http.fetchLocalizedItemName(settings, 2589),
  http.fetchLocalizedItemName(settings, 4401),
  http.fetchLocalizedItemName(settings, 2589)
])
assert.deepEqual([a, b, c], ['Paño de lino', '', 'Paño de lino'])
assert.equal(calls.filter((u) => u.includes('item-names')).length, 1)
assert.match(calls[0], /ids=2589%2C4401|ids=2589,4401/)
assert.equal(http.getItemLocale(), 'es_MX')

// Segunda vez: sale de la caché, sin llamar al servidor
await http.fetchLocalizedItemName(settings, 2589)
assert.equal(calls.filter((u) => u.includes('item-names')).length, 1)

// withLocalizedName: cambia solo el nombre y respeta icono/calidad
const tip = await http.withLocalizedName({ quality: 1, iconUrl: 'x.jpg', name: 'Linen Cloth' }, 2589, settings)
assert.deepEqual(tip, { quality: 1, iconUrl: 'x.jpg', name: 'Paño de lino' })
// Sin traducción: queda el nombre que ya tenía
const noTr = await http.withLocalizedName({ name: 'Mechanical Squirrel Box' }, 4401, settings)
assert.equal(noTr.name, 'Mechanical Squirrel Box')
// Sin token no se llama al servidor
const before = calls.length
const noTok = await http.withLocalizedName({ name: 'Foo' }, 99999, { djangoUrl: 'http://x', companionToken: '' })
assert.equal(noTok.name, 'Foo')
assert.equal(calls.length, before)
// Servidor caído: devuelve el nombre original y no se queda cacheado el fallo
globalThis.fetch = async () => { throw new Error('offline') }
const down = await http.withLocalizedName({ name: 'Bar' }, 31337, settings)
assert.equal(down.name, 'Bar')
globalThis.fetch = async (url) => ({ ok: true, json: async () => ({ success: true, locale: 'es_MX', names: { '31337': 'Barra' } }) })
const back = await http.withLocalizedName({ name: 'Bar' }, 31337, settings)
assert.equal(back.name, 'Barra')

// Cambio de idioma: las traducciones de otro idioma no se mezclan
http.setItemLocale('pt_BR')
globalThis.fetch = async () => ({ ok: true, json: async () => ({ success: true, locale: 'pt_BR', names: { '2589': 'Tecido de Linho' } }) })
assert.equal(await http.fetchLocalizedItemName(settings, 2589), 'Tecido de Linho')

console.log('ok: item names')
