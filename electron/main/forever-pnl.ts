import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app } from 'electron'

import type { ForeverPnlResponse } from '../../shared/forever'
import type { CompanionSettings } from '../../shared/settings'
import {
  buildForeverPnl,
  collectDepositItemIds,
  parseTsmAccounting
} from './forever-pnl-core'
import { parseForeverPostingConfig } from './forever-tsm-config'
import { WOWHEAD_FOREVER_ENV } from './http-client'
import { normalizeSavedVariablesPath } from './path-utils'

const TSM_FILE = 'TradeSkillMaster.lua'
const FETCH_CONCURRENCY = 6

// ─── Precio de vendor (Wowhead) con caché en disco ───────────────────────────
// -1 en disco = "Wowhead respondió y el item no tiene precio de vendor" (definitivo).
// Los fallos de red NO se cachean para reintentar en la próxima carga.

let vendorCache: Map<number, number> | null = null

function cacheFile(): string {
  // v2: la v1 se llenó con precios de retail (incorrectos para Forever).
  return join(app.getPath('userData'), 'forever-vendor-prices-v2.json')
}

function loadVendorCache(): Map<number, number> {
  if (vendorCache) return vendorCache
  vendorCache = new Map()
  try {
    const file = cacheFile()
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf-8')) as Record<string, number>
      for (const [id, copper] of Object.entries(raw)) vendorCache.set(Number(id), copper)
    }
  } catch {
    // caché corrupta: se reconstruye
  }
  return vendorCache
}

function saveVendorCache(): void {
  if (!vendorCache) return
  try {
    writeFileSync(cacheFile(), JSON.stringify(Object.fromEntries(vendorCache)), 'utf-8')
  } catch {
    // no crítico
  }
}

/** Parsea `Sell Price: <span class="moneygold">1</span> …` del tooltip de Wowhead. */
export function parseSellPriceCopper(tooltipHtml: string): number | null {
  const idx = tooltipHtml.indexOf('Sell Price')
  if (idx < 0) return null
  const segment = tooltipHtml.slice(idx, idx + 400)
  const read = (cls: string): number => {
    const m = segment.match(new RegExp(`class="money${cls}"[^>]*>([\\d,]+)<`))
    return m ? parseInt(m[1].replace(/,/g, ''), 10) : 0
  }
  const total = read('gold') * 10000 + read('silver') * 100 + read('copper')
  return total > 0 ? total : null
}

/**
 * Precio de vendor según el dataset de WoW Forever de Wowhead (`dataEnv=16`). NO se cae a
 * retail: los precios del equipo viejo difieren hasta ~35× y falsearían los depósitos.
 * `null` = no se pudo consultar (red); `0` = sin precio de vendor / item desconocido (404).
 */
async function fetchVendorSellCopper(itemId: number): Promise<number | null> {
  try {
    const resp = await fetch(`https://nether.wowhead.com/tooltip/item/${itemId}?dataEnv=${WOWHEAD_FOREVER_ENV}&locale=0`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', Accept: 'application/json' }
    })
    if (resp.status === 404) return 0
    if (!resp.ok) return null
    const body = (await resp.json()) as { tooltip?: string } | null
    if (!body?.tooltip) return null
    return parseSellPriceCopper(body.tooltip) ?? 0
  } catch {
    return null
  }
}

async function ensureVendorPrices(ids: number[]): Promise<Map<number, number>> {
  const cache = loadVendorCache()
  const pending = ids.filter((id) => !cache.has(id))
  let cursor = 0
  let fetchedAny = false

  async function worker(): Promise<void> {
    while (cursor < pending.length) {
      const id = pending[cursor++]
      const price = await fetchVendorSellCopper(id)
      if (price !== null) {
        cache.set(id, price === 0 ? -1 : price)
        fetchedAny = true
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, pending.length) }, worker))
  if (fetchedAny) saveVendorCache()

  const result = new Map<number, number>()
  for (const id of ids) {
    const v = cache.get(id)
    if (v !== undefined) result.set(id, v < 0 ? 0 : v)
  }
  return result
}

// ─── Entrada principal ───────────────────────────────────────────────────────

export async function getForeverPnl(
  settings: Pick<CompanionSettings, 'foreverSavedVariablesPath' | 'foreverAuctionHouse'>,
  limit = 100,
  splitByPurchase = false,
  flipsOnly = false
): Promise<ForeverPnlResponse> {
  const folder = normalizeSavedVariablesPath(settings.foreverSavedVariablesPath ?? '')
  if (!folder) {
    return {
      ok: false,
      error: 'WoW Forever SavedVariables folder is not set. Configure it in Settings → WoW Forever.'
    }
  }
  const luaPath = join(folder, TSM_FILE)
  if (!existsSync(luaPath)) {
    return { ok: false, error: `${TSM_FILE} not found in ${folder}` }
  }

  try {
    const content = readFileSync(luaPath, 'utf-8')
    const parsed = parseTsmAccounting(content)
    const vendorPrices = await ensureVendorPrices(collectDepositItemIds(parsed))

    // La duración de posteo sale de las operaciones de Auctioning que ya tienes en TSM.
    const posting = parseForeverPostingConfig(content)
    const result = buildForeverPnl(parsed, vendorPrices, posting, {
      auctionHouse: settings.foreverAuctionHouse ?? 'alliance',
      splitByPurchase,
      flipsOnly,
      limit
    })

    return {
      ok: true,
      ...result,
      sourcePath: luaPath,
      fileModifiedAt: statSync(luaPath).mtime.toISOString()
    }
  } catch (err) {
    return {
      ok: false,
      error: `Failed to read WoW Forever TSM data: ${err instanceof Error ? err.message : String(err)}`
    }
  }
}
