// Prueba rápida del generador de Data.lua: node scripts/test-addon-lua.mjs
import assert from 'node:assert/strict'
import { buildDataLua, deriveAddonsPath, luaString, parseInterfaceVersion } from '../electron/main/addon-lua.ts'

assert.equal(luaString('a"b\\c\nd'), '"a\\"b\\\\c\\nd"')
assert.equal(luaString('Café “Élan”'), '"Café “Élan”"')
assert.equal(luaString('x\u0001y'), '"x\\001y"')

assert.equal(
  deriveAddonsPath('D:\\World of Warcraft\\_retail_\\WTF\\Account\\ACC\\SavedVariables'),
  'D:\\World of Warcraft\\_retail_\\Interface\\AddOns'
)
assert.equal(deriveAddonsPath('D:\\nowhere'), '')
assert.equal(parseInterfaceVersion('## Interface: 120105, 50504\n'), '120105')

const lua = buildDataLua(
  {
    generated_at: '2026-11-27T15:00:00Z',
    realms: [
      {
        name: "Kil'jaeden",
        slug: 'kiljaeden',
        tsm_search: 'Foo "Bar"/exact',
        items: [{ id: 5, name: 'Foo "Bar"', need: 2, target: 3, owned: 1, buy_price: 10.5, sell_realm: 'X', sell_top: [['X', 120.5], ['Y"z', 100]], bonus: [1530, 6652], tsm: 'Foo "Bar"/exact' }]
      }
    ]
  },
  'abc123',
  '2026-11-27T15:01:00Z'
)
assert.match(lua, /^GoblinCompanionData = \{/m)
assert.match(lua, /name = "Kil'jaeden"/)
assert.match(lua, /name = "Foo \\"Bar\\"", need = 2, target = 3, owned = 1, buy_price = 10\.5/)
assert.match(lua, /sell_top = \{ \{ "X", 120\.5 \}, \{ "Y\\"z", 100 \} \}, bonus = \{ 1530, 6652 \}, ts = 0, tsm/)
assert.match(buildDataLua({ realms: [{ name: 'A', slug: 'a', tsm_search: '', items: [{ id: 1, name: 'n', need: 0, target: 0, owned: 0, buy_price: 1, sell_realm: '', tsm: 'n/exact' }] }] }, 'h', ''), /sell_top = \{  \}/)
assert.match(buildDataLua({ realms: [{ name: 'A', slug: 'a', tsm_search: '', items: [{ id: 1, name: 'n', need: 0, target: 0, owned: 0, buy_price: 1, sell_realm: '', tsm: 'n/exact' }] }] }, 'h', ''), /bonus = \{  \}/)
const es = buildDataLua({ realms: [{ name: 'A', slug: 'a', tsm_search: '', items: [{ id: 2589, name: 'Paño de lino "ñandú"', need: 1, target: 1, owned: 0, buy_price: 1, sell_realm: '', tsm: 'Paño de lino "ñandú"/exact' }] }] }, 'h', '')
assert.match(es, /name = "Paño de lino \\"ñandú\\""/)
assert.match(es, /tsm = "Paño de lino \\"ñandú\\"\/exact"/)
// Price age: dates per item, limit in seconds, tracking hash (falls back to the payload hash)
assert.match(lua, /track_hash = "abc123"/)
assert.match(lua, /warn_after = 0,/)
assert.match(lua, /inventory_ts = 0,/)
const dated = buildDataLua({ warn_hours: 48, inventory_ts: 1796000000, track_hash: 'list1', realms: [{ name: 'A', slug: 'a', tsm_search: '', items: [{ id: 1, name: 'n', need: 0, target: 0, owned: 0, buy_price: 1, sell_realm: '', ts: 1797000000, tsm: 'n' }] }] }, 'h', '')
assert.match(dated, /track_hash = "list1"/)
assert.match(dated, /warn_after = 172800,/)
assert.match(dated, /inventory_ts = 1796000000,/)
assert.match(dated, /ts = 1797000000, tsm/)
console.log(lua)
console.log('addon-lua OK')
