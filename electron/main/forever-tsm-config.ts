/**
 * Lectura (pura, sin Electron) de la configuración de TSM en SavedVariables para deducir
 * con qué DURACIÓN se postea cada item en WoW Forever, sin pedirle nada al usuario.
 *
 * Cadena de TSM: item -> grupo -> operación de Auctioning -> `duration` (índice 1..3).
 * En Forever el índice mapea a horas con `AuctionHouse.DURATION_HOURS = { 2, 8, 24 }`
 * (LibTSMWoW/Source/API/AuctionHouse.lua).
 *
 * Limitación honesta: es la configuración ACTUAL de TSM; si cambiaste la duración de una
 * operación hace meses, los posteos viejos se estiman con la duración de hoy.
 */

export const FOREVER_DURATION_HOURS = [2, 8, 24] as const
export const GROUP_SEP = '`'

// ─── Mini parser de tablas Lua ───────────────────────────────────────────────

export interface LuaTable {
  arr: LuaValue[]
  hash: Record<string, LuaValue>
}
export type LuaValue = string | number | boolean | null | LuaTable

class LuaReader {
  private pos: number
  private readonly src: string
  constructor(src: string, start: number) {
    this.src = src
    this.pos = start
  }

  private skipWs(): void {
    for (;;) {
      const ch = this.src[this.pos]
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') this.pos++
      else if (ch === '-' && this.src[this.pos + 1] === '-') {
        while (this.pos < this.src.length && this.src[this.pos] !== '\n') this.pos++
      } else break
    }
  }

  private readString(): string {
    const quote = this.src[this.pos++]
    let out = ''
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos++]
      if (ch === quote) return out
      if (ch === '\\') {
        const next = this.src[this.pos++]
        out += next === 'n' ? '\n' : next === 't' ? '\t' : next === 'r' ? '\r' : next
      } else out += ch
    }
    throw new Error('Unterminated Lua string')
  }

  readValue(): LuaValue {
    this.skipWs()
    const ch = this.src[this.pos]
    if (ch === '{') return this.readTable()
    if (ch === '"' || ch === "'") return this.readString()
    const m = /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|nil)/.exec(this.src.slice(this.pos, this.pos + 40))
    if (!m) throw new Error(`Unexpected Lua token at ${this.pos}`)
    this.pos += m[0].length
    if (m[0] === 'true') return true
    if (m[0] === 'false') return false
    if (m[0] === 'nil') return null
    return Number(m[0])
  }

  private readTable(): LuaTable {
    const table: LuaTable = { arr: [], hash: {} }
    this.pos++ // {
    for (;;) {
      this.skipWs()
      const ch = this.src[this.pos]
      if (ch === '}') {
        this.pos++
        return table
      }
      if (ch === ',' || ch === ';') {
        this.pos++
        continue
      }
      if (ch === '[') {
        this.pos++
        const key = this.readValue()
        this.skipWs()
        this.pos++ // ]
        this.skipWs()
        this.pos++ // =
        table.hash[String(key)] = this.readValue()
        continue
      }
      const ident = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/.exec(this.src.slice(this.pos, this.pos + 80))
      if (ident) {
        this.pos += ident[0].length
        table.hash[ident[1]] = this.readValue()
        continue
      }
      table.arr.push(this.readValue())
    }
  }
}

/** Lee `["<key>"] = { … }` de nivel superior del SavedVariables. */
export function readTopLevelTable(content: string, key: string): LuaTable | null {
  const needle = `["${key}"]`
  const at = content.indexOf(needle)
  if (at < 0) return null
  const eq = content.indexOf('=', at + needle.length)
  if (eq < 0) return null
  try {
    const value = new LuaReader(content, eq + 1).readValue()
    return typeof value === 'object' && value !== null ? value : null
  } catch {
    return null
  }
}

// ─── Resolución item -> duración ─────────────────────────────────────────────

export interface ForeverPostingConfig {
  /** Horas de posteo (2, 8 o 24) con las que TSM postearía este item. */
  postHoursFor(itemString: string): number
  /** Horas usadas cuando el item no tiene operación de Auctioning (posteo manual). */
  defaultPostHours: number
}

function asTable(v: LuaValue | undefined): LuaTable | null {
  return typeof v === 'object' && v !== null ? v : null
}

function hoursFromIndex(index: unknown): number | null {
  const n = Number(index)
  return Number.isInteger(n) && n >= 1 && n <= FOREVER_DURATION_HOURS.length ? FOREVER_DURATION_HOURS[n - 1] : null
}

function baseItem(itemString: string): string {
  const m = /^(i:\d+)/i.exec(itemString)
  return m ? m[1].toLowerCase() : itemString
}

export function parseForeverPostingConfig(content: string): ForeverPostingConfig {
  // Perfil con más items asignados (normalmente "Default")
  const profileNames = new Set<string>()
  for (const m of content.matchAll(/\["p@([^"@]+)@userData@items"\]/g)) profileNames.add(m[1])

  let best: { items: LuaTable; groups: LuaTable | null; ops: LuaTable | null } | null = null
  let bestSize = -1
  for (const name of profileNames) {
    const items = readTopLevelTable(content, `p@${name}@userData@items`)
    if (!items) continue
    const size = Object.keys(items.hash).length
    if (size > bestSize) {
      bestSize = size
      best = {
        items,
        groups: readTopLevelTable(content, `p@${name}@userData@groups`),
        ops: readTopLevelTable(content, `p@${name}@userData@operations`)
      }
    }
  }

  const auctioningOps = asTable(asTable(best?.ops ?? undefined)?.hash.Auctioning)
  const opHours = (opName: string): number | null => {
    const op = asTable(auctioningOps?.hash[opName])
    return op ? hoursFromIndex(op.hash.duration) : null
  }

  // Duración por defecto: la de "#Default" si existe; si no, la primera operación con duración válida.
  let defaultPostHours = auctioningOps ? (opHours('#Default') ?? 0) : 0
  if (!defaultPostHours && auctioningOps) {
    for (const name of Object.keys(auctioningOps.hash)) {
      const h = opHours(name)
      if (h) {
        defaultPostHours = h
        break
      }
    }
  }
  if (!defaultPostHours) defaultPostHours = FOREVER_DURATION_HOURS[FOREVER_DURATION_HOURS.length - 1]

  const groups = best?.groups ?? null
  const items = best?.items ?? null

  // Operación de Auctioning efectiva de un grupo: la del primer ancestro con `override`.
  const groupHoursCache = new Map<string, number | null>()
  const groupHours = (path: string): number | null => {
    if (groupHoursCache.has(path)) return groupHoursCache.get(path)!
    let result: number | null = null
    const g = asTable(groups?.hash[path])
    const auct = asTable(g?.hash.Auctioning)
    // El grupo raíz es "" y siempre usa sus propias operaciones; el resto solo si tiene `override`.
    if (auct && (auct.hash.override === true || path === '')) {
      const first = auct.arr.find((v): v is string => typeof v === 'string')
      result = first ? opHours(first) : null
    }
    if (result === null && path !== '') {
      result = groupHours(path.includes(GROUP_SEP) ? path.slice(0, path.lastIndexOf(GROUP_SEP)) : '')
    }
    groupHoursCache.set(path, result)
    return result
  }

  return {
    defaultPostHours,
    postHoursFor(itemString: string): number {
      const raw = items?.hash[itemString] ?? items?.hash[baseItem(itemString)]
      if (typeof raw === 'string') {
        const h = groupHours(raw)
        if (h) return h
      }
      return defaultPostHours
    }
  }
}
