/**
 * Núcleo puro (sin Electron ni red) del P&L de WoW Forever.
 *
 * Formato verificado contra el código de TSM (LibTSMService/Ledger):
 * - csvSales/csvBuys: `itemString,stackSize,quantity,price,otherPlayer,player,time,source`
 *   · `price` es POR UNIDAD y, en ventas por subasta, YA viene neto del corte de AH
 *     (`(bid - ahcut) / quantity`).
 *   · `quantity` es el TOTAL de unidades (TSM combina registros sumando stackSize),
 *     así que NO se multiplica por `stackSize`.
 * - csvExpired/csvCancelled: `itemString,stackSize,quantity,player,time`.
 * - El depósito no se guarda en ningún lado: se calcula con la fórmula de Forever
 *   `max(1c, precio de vendor total del stack × tasa de duración)`, por posteo.
 *   La duración sale de la operación de Auctioning del item (ver forever-tsm-config.ts).
 * - TSM tampoco guarda en qué casa de subastas se vendió (facción o neutral).
 */
import type { ForeverPnlResponse, ForeverSaleDto } from '../../shared/forever'
import type { ForeverPostingConfig } from './forever-tsm-config'

export type AhType = 'faction' | 'neutral'

/** Casa de facción: 5% de corte, depósito base. Neutral: 15% de corte y depósito ×5. */
export const AH_RULES: Record<AhType, { cutPct: number; depositMultiplier: number }> = {
  faction: { cutPct: 5, depositMultiplier: 1 },
  neutral: { cutPct: 15, depositMultiplier: 5 }
}

/** Fracción del precio de vendor total que cuesta el depósito, por duración (casa de facción). */
export const DEPOSIT_RATE_BY_HOURS: Record<number, number> = { 2: 0.05, 8: 0.2, 24: 0.6 }

export interface TsmSaleRecord {
  itemId: string
  baseId: string
  stackSize: number
  quantity: number
  priceCopper: number
  buyer: string
  timeTsm: number
  source: string
  realm: string
}

export interface TsmBuyRecord {
  itemId: string
  baseId: string
  quantity: number
  priceCopper: number
  timeTsm: number
  realm: string
}

export interface TsmFailedPostRecord {
  itemId: string
  stackSize: number
  quantity: number
  timeTsm: number
  realm: string
}

export interface ParsedAccounting {
  sales: TsmSaleRecord[]
  buys: TsmBuyRecord[]
  expired: TsmFailedPostRecord[]
  cancelled: TsmFailedPostRecord[]
}

export interface ForeverCoreOptions {
  /** TSM no registra dónde se vendió; se asume esta casa para todo el historial. */
  ahType: AhType
  /** Máximo de filas devueltas; 0 o negativo = todas. Los totales siempre cubren todo el historial. */
  limit: number
}

function cleanStr(value?: string): string {
  if (!value) return ''
  return value.replace(/^["']|["']$/g, '').trim()
}

function toInt(value?: string, fallback = 0): number {
  const n = parseInt(cleanStr(value), 10)
  return Number.isNaN(n) ? fallback : n
}

/** "i:1604::1:13617" -> "i:1604" */
function baseItemId(itemStr: string): string {
  const m = String(itemStr || '').trim().match(/^(i:\d+)/i)
  return m ? m[1].toLowerCase() : String(itemStr || '').trim().split(':')[0].toLowerCase()
}

/** "i:190198" | "i:190198::1:64" | "190198" -> 190198 */
export function extractBlizzardId(itemString: string): number | undefined {
  const m = String(itemString || '').match(/i:(\d+)/i) || String(itemString || '').match(/^(\d+)$/)
  if (!m) return undefined
  const id = parseInt(m[1], 10)
  return Number.isNaN(id) ? undefined : id
}

/** Extrae todas las secciones CSV `["r@<realm>@internalData@<name>"] = "…"` del Lua. */
function readCsvSections(content: string, name: string): Array<{ realm: string; parts: string[] }> {
  const pattern = new RegExp(`\\["r@([^"@]+)@internalData@${name}"\\]\\s*=\\s*"`, 'g')
  const rows: Array<{ realm: string; parts: string[] }> = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(content)) !== null) {
    const realm = match[1]
    const start = pattern.lastIndex
    let end = start
    while (end < content.length) {
      if (content[end] === '\\') {
        end += 2
        continue
      }
      if (content[end] === '"') break
      end++
    }
    const lines = content.substring(start, end).replace(/\\n/g, '\n').split('\n')
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim()
      if (line) rows.push({ realm, parts: line.split(',') })
    }
    pattern.lastIndex = end
  }
  return rows
}

export function parseTsmAccounting(content: string): ParsedAccounting {
  const sales: TsmSaleRecord[] = readCsvSections(content, 'csvSales')
    .map((r) => ({
      itemId: cleanStr(r.parts[0]),
      baseId: baseItemId(r.parts[0]),
      stackSize: toInt(r.parts[1], 1),
      quantity: toInt(r.parts[2], 1),
      priceCopper: toInt(r.parts[3]),
      buyer: cleanStr(r.parts[4]),
      timeTsm: toInt(r.parts[6]),
      source: cleanStr(r.parts[7]),
      realm: r.realm
    }))
    // Solo subastas: Vendor/Trade/COD no pagan corte ni depósito.
    .filter((s) => s.priceCopper > 0 && s.source.toLowerCase() === 'auction')

  const buys: TsmBuyRecord[] = readCsvSections(content, 'csvBuys')
    .map((r) => ({
      itemId: cleanStr(r.parts[0]),
      baseId: baseItemId(r.parts[0]),
      quantity: toInt(r.parts[2], 1),
      priceCopper: toInt(r.parts[3]),
      timeTsm: toInt(r.parts[6]),
      realm: r.realm
    }))
    .filter((b) => b.priceCopper > 0)

  const failed = (name: string): TsmFailedPostRecord[] =>
    readCsvSections(content, name)
      .map((r) => ({
        itemId: cleanStr(r.parts[0]),
        stackSize: Math.max(1, toInt(r.parts[1], 1)),
        quantity: toInt(r.parts[2], 1),
        timeTsm: toInt(r.parts[4]),
        realm: r.realm
      }))
      .filter((f) => f.quantity > 0)

  return { sales, buys, expired: failed('csvExpired'), cancelled: failed('csvCancelled') }
}

/** IDs de item que tuvieron posteos vencidos/cancelados (los únicos que necesitan precio de vendor). */
export function collectDepositItemIds(parsed: ParsedAccounting): number[] {
  const ids = new Set<number>()
  for (const f of [...parsed.expired, ...parsed.cancelled]) {
    const id = extractBlizzardId(f.itemId)
    if (id) ids.add(id)
  }
  return [...ids]
}

/**
 * Depósito (cobre) de UN posteo de `stackSize` unidades:
 * `max(1c, vendor × stackSize × tasa(duración) × multiplicador de casa)`.
 */
export function depositPerPostCopper(
  vendorSellCopper: number,
  stackSize: number,
  postHours: number,
  ahType: AhType
): number {
  const rate = DEPOSIT_RATE_BY_HOURS[postHours] ?? DEPOSIT_RATE_BY_HOURS[24]
  return Math.max(1, Math.floor(vendorSellCopper * stackSize * rate * AH_RULES[ahType].depositMultiplier))
}

interface Counter {
  soldUnits: number
  soldPosts: number
  failedPosts: number
  /** Depósito total perdido (cobre) en posteos vencidos/cancelados de este item. */
  lostCopper: number
  hasFailed: boolean
}

export function buildForeverPnl(
  parsed: ParsedAccounting,
  /** blizzardId -> precio de vendor en cobre (0 = sin precio de vendor). Ausente = desconocido. */
  vendorPrices: Map<number, number>,
  posting: ForeverPostingConfig,
  opts: ForeverCoreOptions
): Omit<ForeverPnlResponse, 'ok' | 'error' | 'sourcePath' | 'fileModifiedAt' | 'realms'> & {
  sales: ForeverSaleDto[]
  realms: string[]
} {
  const cutRate = AH_RULES[opts.ahType].cutPct / 100
  const key = (realm: string, itemId: string): string => `${realm}|${itemId}`

  // Contadores por (realm, item exacto)
  const counters = new Map<string, Counter>()
  const counter = (k: string): Counter => {
    let c = counters.get(k)
    if (!c) {
      c = { soldUnits: 0, soldPosts: 0, failedPosts: 0, lostCopper: 0, hasFailed: false }
      counters.set(k, c)
    }
    return c
  }
  for (const s of parsed.sales) {
    const c = counter(key(s.realm, s.itemId))
    c.soldUnits += s.quantity
    c.soldPosts += s.quantity / s.stackSize
  }

  // Depósito perdido: cada posteo vencido/cancelado pierde el depósito de su stack.
  const missing = new Set<number>()
  for (const f of [...parsed.expired, ...parsed.cancelled]) {
    const c = counter(key(f.realm, f.itemId))
    const posts = Math.max(1, Math.round(f.quantity / f.stackSize))
    c.failedPosts += posts
    c.hasFailed = true
    const id = extractBlizzardId(f.itemId)
    const vendor = id ? vendorPrices.get(id) : undefined
    if (vendor === undefined) {
      if (id) missing.add(id)
      continue
    }
    c.lostCopper += posts * depositPerPostCopper(vendor, f.stackSize, posting.postHoursFor(f.itemId), opts.ahType)
  }

  // Compras indexadas por (realm, item) y (realm, base), más recientes primero
  const buysExact = new Map<string, TsmBuyRecord[]>()
  const buysBase = new Map<string, TsmBuyRecord[]>()
  for (const b of parsed.buys) {
    const ke = key(b.realm, b.itemId)
    const kb = key(b.realm, b.baseId)
    if (!buysExact.has(ke)) buysExact.set(ke, [])
    buysExact.get(ke)!.push(b)
    if (!buysBase.has(kb)) buysBase.set(kb, [])
    buysBase.get(kb)!.push(b)
  }
  for (const list of buysExact.values()) list.sort((a, b) => b.timeTsm - a.timeTsm)
  for (const list of buysBase.values()) list.sort((a, b) => b.timeTsm - a.timeTsm)

  const sortedSales = [...parsed.sales].sort((a, b) => b.timeTsm - a.timeTsm)
  const rows: ForeverSaleDto[] = []

  for (const s of sortedSales) {
    const c = counters.get(key(s.realm, s.itemId))!
    const qty = s.quantity

    let buyPrice = 0
    let buyTime: number | undefined
    const exact = (buysExact.get(key(s.realm, s.itemId)) ?? []).find((b) => b.timeTsm <= s.timeTsm)
    const prior = exact ?? (buysBase.get(key(s.realm, s.baseId)) ?? []).find((b) => b.timeTsm <= s.timeTsm)
    if (prior) {
      buyPrice = prior.priceCopper
      buyTime = prior.timeTsm
    }

    const netUnit = s.priceCopper
    const grossUnit = cutRate < 1 ? Math.round(netUnit / (1 - cutRate)) : netUnit
    const ahCut = Math.max(0, grossUnit - netUnit) * qty

    // Depósito perdido del item, repartido entre sus ventas según las unidades vendidas
    const depositLost = c.soldUnits > 0 ? Math.round((c.lostCopper * qty) / c.soldUnits) : 0

    const postsBeforeSale =
      c.soldPosts > 0 ? Math.max(1, Math.round((c.failedPosts + c.soldPosts) / c.soldPosts)) : 1

    const blizzardId = extractBlizzardId(s.itemId)
    rows.push({
      id: `forever-${s.realm}-${s.timeTsm}-${rows.length}`,
      itemId: s.itemId,
      blizzardId,
      itemName: blizzardId ? `Item ${blizzardId}` : s.itemId,
      realm: s.realm,
      buyer: s.buyer,
      quantity: qty,
      buyTimeTs: buyTime,
      sellTimeTs: s.timeTsm,
      postsBeforeSale,
      buyPriceCopper: buyPrice,
      sellPriceCopper: grossUnit,
      netReceivedPerUnitCopper: netUnit,
      ahCutCopper: ahCut,
      depositLostCopper: depositLost,
      netProfitCopper: (netUnit - buyPrice) * qty - depositLost
    })
  }

  // Depósitos perdidos en items que nunca se vendieron (no tienen fila de venta donde atribuirse)
  let unsoldDeposit = 0
  for (const c of counters.values()) {
    if (c.hasFailed && c.soldUnits === 0) unsoldDeposit += c.lostCopper
  }

  let gross = 0
  let cut = 0
  let deposit = 0
  let cost = 0
  let net = 0
  for (const r of rows) {
    gross += r.sellPriceCopper * r.quantity
    cut += r.ahCutCopper
    deposit += r.depositLostCopper
    cost += r.buyPriceCopper * r.quantity
    net += r.netProfitCopper
  }

  const limited = opts.limit > 0 ? rows.slice(0, opts.limit) : rows
  const realms = [...new Set(parsed.sales.map((s) => s.realm))].sort()

  return {
    sales: limited,
    totalSales: rows.length,
    realms,
    grossRevenueCopper: gross,
    ahCutCopper: cut,
    depositLostCopper: deposit + unsoldDeposit,
    unsoldDepositLostCopper: unsoldDeposit,
    costCopper: cost,
    netProfitCopper: net - unsoldDeposit,
    missingVendorPrices: missing.size,
    assumptions: {
      ahType: opts.ahType,
      ahCutPct: AH_RULES[opts.ahType].cutPct,
      defaultPostHours: posting.defaultPostHours
    }
  }
}
