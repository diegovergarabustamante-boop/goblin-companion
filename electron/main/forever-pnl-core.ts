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
 * - TSM tampoco guarda en qué casa de subastas se vendió: se toma de los ajustes.
 */
import type { ForeverAuctionHouse, ForeverPnlResponse, ForeverSaleDto } from '../../shared/forever'
import type { ForeverPostingConfig } from './forever-tsm-config'

/** Alliance/Horde (facción): 5% de corte, depósito base. Blackwater (neutral): 15% de corte y depósito ×5. */
export const AH_RULES: Record<ForeverAuctionHouse, { cutPct: number; depositMultiplier: number }> = {
  alliance: { cutPct: 5, depositMultiplier: 1 },
  horde: { cutPct: 5, depositMultiplier: 1 },
  blackwater: { cutPct: 15, depositMultiplier: 5 }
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
  auctionHouse: ForeverAuctionHouse
  /** Separa cada venta en una fila por compra de origen (costo FIFO) en vez de una sola fila. */
  splitByPurchase: boolean
  /** Solo flips: ignora las unidades sin compra registrada (farmeadas/crafteadas) en filas y totales. */
  flipsOnly?: boolean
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
  house: ForeverAuctionHouse
): number {
  const rate = DEPOSIT_RATE_BY_HOURS[postHours] ?? DEPOSIT_RATE_BY_HOURS[24]
  return Math.max(1, Math.floor(vendorSellCopper * stackSize * rate * AH_RULES[house].depositMultiplier))
}

interface PurchaseLot {
  itemId: string
  timeTsm: number
  priceCopper: number
  remaining: number
}

interface SaleAttribution {
  failedPosts: number
  lostCopper: number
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
  const cutRate = AH_RULES[opts.auctionHouse].cutPct / 100
  const key = (realm: string, itemId: string): string => `${realm}|${itemId}`

  // Ventas en orden cronológico; `salesByKey` guarda sus índices por (reino, item exacto).
  const salesAsc = [...parsed.sales].sort((a, b) => a.timeTsm - b.timeTsm)
  const salesByKey = new Map<string, number[]>()
  salesAsc.forEach((s, i) => {
    const k = key(s.realm, s.itemId)
    if (!salesByKey.has(k)) salesByKey.set(k, [])
    salesByKey.get(k)!.push(i)
  })

  // ─── Atribución de posteos fallidos ────────────────────────────────────────
  // Cada posteo vencido/cancelado pertenece a la PRIMERA venta posterior del mismo item cuyo
  // tamaño de stack coincide (se re-postea el mismo stack hasta que se vende). Si ninguna
  // coincide, a la primera venta posterior de cualquier stack (p. ej. cancelaste stacks de 7 y
  // 20 para re-postear 27 juntos). Si no hay venta posterior, es depósito perdido sin vender.
  const attribution: SaleAttribution[] = salesAsc.map(() => ({ failedPosts: 0, lostCopper: 0 }))
  const missing = new Set<number>()
  const boughtBases = new Set(parsed.buys.map((b) => key(b.realm, b.baseId)))
  let unsoldDeposit = 0
  for (const f of [...parsed.expired, ...parsed.cancelled]) {
    const posts = Math.max(1, Math.round(f.quantity / f.stackSize))
    const id = extractBlizzardId(f.itemId)
    const vendor = id ? vendorPrices.get(id) : undefined
    let lost = 0
    if (vendor === undefined) {
      if (id) missing.add(id)
    } else {
      lost = posts * depositPerPostCopper(vendor, f.stackSize, posting.postHoursFor(f.itemId), opts.auctionHouse)
    }

    let target = -1
    let firstAfter = -1
    for (const idx of salesByKey.get(key(f.realm, f.itemId)) ?? []) {
      const s = salesAsc[idx]
      if (s.timeTsm < f.timeTsm) continue
      if (firstAfter < 0) firstAfter = idx
      if (s.stackSize === f.stackSize) {
        target = idx
        break
      }
    }
    if (target < 0) target = firstAfter

    if (target < 0) {
      // En modo flips solo cuentan los depósitos de items que alguna vez compraste.
      if (!opts.flipsOnly || boughtBases.has(key(f.realm, baseItemId(f.itemId)))) unsoldDeposit += lost
    } else {
      attribution[target].failedPosts += posts
      attribution[target].lostCopper += lost
    }
  }

  // ─── Costo de compra ───────────────────────────────────────────────────────
  // Lotes de compra FIFO por (reino, item base), consumidos en orden cronológico: cada unidad comprada se usa una sola vez.
  const lotsByBase = new Map<string, PurchaseLot[]>()
  for (const b of parsed.buys) {
    const kb = key(b.realm, b.baseId)
    if (!lotsByBase.has(kb)) lotsByBase.set(kb, [])
    lotsByBase.get(kb)!.push({ itemId: b.itemId, timeTsm: b.timeTsm, priceCopper: b.priceCopper, remaining: b.quantity })
  }
  for (const list of lotsByBase.values()) list.sort((a, b) => a.timeTsm - b.timeTsm)

  interface Portion {
    qty: number
    buyPrice: number
    buyTime?: number
  }

  const portionsFor = (s: TsmSaleRecord): Portion[] => {
    // FIFO: cada unidad comprada se asigna a UNA sola unidad vendida (la compra más antigua
    // disponible). Primero lotes del mismo item exacto, luego otras variantes del mismo item base.
    const lots = (lotsByBase.get(key(s.realm, s.baseId)) ?? []).filter((l) => l.remaining > 0 && l.timeTsm <= s.timeTsm)
    const ordered = [...lots.filter((l) => l.itemId === s.itemId), ...lots.filter((l) => l.itemId !== s.itemId)]
    const portions: Portion[] = []
    let need = s.quantity
    for (const lot of ordered) {
      if (need <= 0) break
      const take = Math.min(need, lot.remaining)
      lot.remaining -= take
      need -= take
      portions.push({ qty: take, buyPrice: lot.priceCopper, buyTime: lot.timeTsm })
    }
    // Unidades sin compra registrada (stock previo, crafteo, etc.): costo 0
    if (need > 0 && !opts.flipsOnly) portions.push({ qty: need, buyPrice: 0 })
    if (opts.splitByPurchase || (portions.length <= 1 && !opts.flipsOnly)) return portions

    // Modo normal: una fila por venta con el costo medio por unidad de lo consumido
    // (sin modo flips, las unidades sin compra registrada cuentan costo 0 y bajan el promedio).
    const totalCost = portions.reduce((sum, p) => sum + p.qty * p.buyPrice, 0)
    const bought = portions.filter((p) => p.buyTime !== undefined)
    const oldest = bought.length > 0 ? Math.min(...bought.map((p) => p.buyTime as number)) : undefined
    if (portions.length === 0) return []
    const qty = portions.reduce((sum, p) => sum + p.qty, 0)
    return [{ qty, buyPrice: Math.round(totalCost / qty), buyTime: oldest }]
  }

  // El FIFO debe consumir en orden cronológico; luego se ordena para mostrar.
  const portionsBySale = salesAsc.map((s) => portionsFor(s))

  const rows: ForeverSaleDto[] = []
  for (let idx = salesAsc.length - 1; idx >= 0; idx--) {
    const s = salesAsc[idx]
    const attr = attribution[idx]
    const netUnit = s.priceCopper
    const grossUnit = cutRate < 1 ? Math.round(netUnit / (1 - cutRate)) : netUnit
    const soldPosts = s.quantity / s.stackSize
    const postsBeforeSale = Math.max(1, Math.round(attr.failedPosts + soldPosts))
    const blizzardId = extractBlizzardId(s.itemId)

    portionsBySale[idx].forEach((p, partIdx) => {
      const share = s.quantity > 0 ? p.qty / s.quantity : 1
      const depositLost = Math.round(attr.lostCopper * share)
      rows.push({
        id: `forever-${s.realm}-${s.timeTsm}-${idx}-${partIdx}`,
        itemId: s.itemId,
        blizzardId,
        itemName: blizzardId ? `Item ${blizzardId}` : s.itemId,
        realm: s.realm,
        buyer: s.buyer,
        quantity: p.qty,
        buyTimeTs: p.buyTime,
        sellTimeTs: s.timeTsm,
        postsBeforeSale,
        buyPriceCopper: p.buyPrice,
        sellPriceCopper: grossUnit,
        netReceivedPerUnitCopper: netUnit,
        receivedCopper: netUnit * p.qty,
        ahCutCopper: Math.max(0, grossUnit - netUnit) * p.qty,
        depositLostCopper: depositLost,
        netProfitCopper: (netUnit - p.buyPrice) * p.qty - depositLost
      })
    })
  }

  let gross = 0
  let received = 0
  let cut = 0
  let deposit = 0
  let cost = 0
  let net = 0
  for (const r of rows) {
    gross += r.sellPriceCopper * r.quantity
    received += r.receivedCopper
    cut += r.ahCutCopper
    deposit += r.depositLostCopper
    cost += r.buyPriceCopper * r.quantity
    net += r.netProfitCopper
  }

  const limited = opts.limit > 0 ? rows.slice(0, opts.limit) : rows
  const realms = [...new Set(parsed.sales.map((s) => s.realm))].sort()

  return {
    sales: limited,
    totalSales: opts.flipsOnly ? portionsBySale.filter((p) => p.length > 0).length : salesAsc.length,
    realms,
    grossRevenueCopper: gross,
    receivedCopper: received,
    ahCutCopper: cut,
    depositLostCopper: deposit + unsoldDeposit,
    unsoldDepositLostCopper: unsoldDeposit,
    costCopper: cost,
    netProfitCopper: net - unsoldDeposit,
    missingVendorPrices: missing.size,
    assumptions: {
      auctionHouse: opts.auctionHouse,
      ahCutPct: AH_RULES[opts.auctionHouse].cutPct,
      defaultPostHours: posting.defaultPostHours
    }
  }
}
