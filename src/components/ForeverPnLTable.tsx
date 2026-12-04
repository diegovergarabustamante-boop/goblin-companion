import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import type { ForeverPnlResponse, ForeverSaleDto } from '../../shared/forever'
import {
  CoinBadge,
  SettingsPopover,
  WowItemLinkCell,
  formatLocalDateTime,
  mergeSavedConfig,
  refreshWowhead,
  stringToColor
} from './PnLSalesTable'

// ─── Column / card configuration ─────────────────────────────────────────────
type ColumnId =
  | 'item'
  | 'buyer'
  | 'realm'
  | 'buyDate'
  | 'sellDate'
  | 'posts'
  | 'buyPrice'
  | 'sellPrice'
  | 'ahCut'
  | 'received'
  | 'deposit'
  | 'netProfit'

interface ColumnDef {
  id: ColumnId
  label: string
  visible: boolean
  widthPercent: number
  hint?: string
}

const DEFAULT_COLUMNS: ColumnDef[] = [
  { id: 'item', label: 'Item Name', visible: true, widthPercent: 16 },
  { id: 'buyer', label: 'Bought By', visible: true, widthPercent: 9 },
  { id: 'realm', label: 'Realm', visible: true, widthPercent: 6 },
  { id: 'buyDate', label: 'Buy Date', visible: true, widthPercent: 9 },
  { id: 'sellDate', label: 'Sell Date', visible: true, widthPercent: 9 },
  { id: 'posts', label: 'Posts', visible: true, widthPercent: 6 },
  { id: 'buyPrice', label: 'Buy Price', visible: true, widthPercent: 9, hint: 'Per unit' },
  { id: 'sellPrice', label: 'Sell Price', visible: true, widthPercent: 9, hint: 'Per unit, before the AH cut' },
  { id: 'ahCut', label: 'AH Cut', visible: true, widthPercent: 8, hint: 'Total taken by the auction house on this sale' },
  {
    id: 'received',
    label: 'Gold Received',
    visible: true,
    widthPercent: 9,
    hint: 'Total gold that arrived in your mailbox for this sale (gross − AH cut), before cost and deposits'
  },
  {
    id: 'deposit',
    label: 'Deposit Lost',
    visible: true,
    widthPercent: 8,
    hint: 'Estimated deposits lost on expired/cancelled posts of this item, attributed to this sale'
  },
  { id: 'netProfit', label: 'Net Profit', visible: true, widthPercent: 11, hint: '(received − cost) × qty − deposit lost' }
]

type CardId = 'gross' | 'ahCut' | 'received' | 'deposit' | 'cost' | 'net' | 'sales'

interface CardDef {
  id: CardId
  label: string
  visible: boolean
}

const DEFAULT_CARDS: CardDef[] = [
  { id: 'gross', label: 'Gross Revenue', visible: true },
  { id: 'ahCut', label: 'AH Cut Paid', visible: true },
  { id: 'received', label: 'Gold Received', visible: true },
  { id: 'deposit', label: 'Deposits Lost', visible: true },
  { id: 'cost', label: 'Total Cost', visible: true },
  { id: 'net', label: 'Net Profit / Loss', visible: true },
  { id: 'sales', label: 'Sales Records', visible: true }
]

const COLUMNS_KEY = 'goblin_forever_pnl_columns'
const CARDS_KEY = 'goblin_forever_pnl_cards'
const LIMIT_KEY = 'goblin_forever_pnl_limit'
const SPLIT_KEY = 'goblin_forever_pnl_split'
const WIDTHS_KEY = 'goblin_forever_pnl_widths'
const MIN_WEIGHT = 3

function loadWidths(): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(WIDTHS_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object') return {}
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v
    }
    return out
  } catch {
    return {}
  }
}
const PRICE_MODE_KEY = 'goblin_forever_pnl_price_mode'
const BOUGHT_ONLY_KEY = 'goblin_forever_pnl_bought_only'

const AH_LABELS = { alliance: 'Alliance', blackwater: 'Blackwater (neutral)', horde: 'Horde' } as const

function loadFlag(key: string, fallback = false): boolean {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : raw === 'true'
  } catch {
    return fallback
  }
}

function saveFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // ignore
  }
}

type PriceMode = 'unit' | 'total'

function loadSplit(): boolean {
  try {
    return localStorage.getItem(SPLIT_KEY) === 'true'
  } catch {
    return false
  }
}
const LIMIT_OPTIONS = [100, 250, 500, 0] as const

function loadColumns(): ColumnDef[] {
  try {
    const merged = mergeSavedConfig(localStorage.getItem(COLUMNS_KEY), DEFAULT_COLUMNS)
    // Conserva etiquetas/anchos actuales (solo persistimos orden y visibilidad)
    return merged.map((c) => ({ ...(DEFAULT_COLUMNS.find((d) => d.id === c.id) ?? c), visible: c.visible }))
  } catch {
    return DEFAULT_COLUMNS
  }
}

function loadCards(): CardDef[] {
  try {
    return mergeSavedConfig(localStorage.getItem(CARDS_KEY), DEFAULT_CARDS)
  } catch {
    return DEFAULT_CARDS
  }
}

function loadLimit(): number {
  try {
    const raw = Number(localStorage.getItem(LIMIT_KEY))
    return (LIMIT_OPTIONS as readonly number[]).includes(raw) && localStorage.getItem(LIMIT_KEY) !== null ? raw : 100
  } catch {
    return 100
  }
}

function persist(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignore storage errors
  }
}

const mutedLabel: React.CSSProperties = {
  fontSize: '0.75em',
  color: '#94a3b8',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  fontWeight: 600
}

function Dash(): React.JSX.Element {
  return <span style={{ color: '#64748b', fontStyle: 'italic', fontWeight: 400 }}>—</span>
}

// Tooltip con posición fija: el contenedor de la tabla tiene overflow, así que uno absoluto se recortaría.
function BuyPriceCell({ sale, mode }: { sale: ForeverSaleDto; mode: PriceMode }): React.JSX.Element {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  if (sale.buyPriceCopper <= 0) {
    return (
      <span title="No earlier purchase recorded for this item (cost counted as 0)">
        <Dash />
      </span>
    )
  }
  const unit = sale.buyPriceCopper
  const total = sale.buyPriceCopper * sale.quantity
  const shown = mode === 'unit' ? unit : total
  const other = mode === 'unit' ? total : unit
  return (
    <span
      style={{ display: 'inline-block', cursor: 'help' }}
      onMouseEnter={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        setPos({ x: r.left + r.width / 2, y: r.bottom + 8 })
      }}
      onMouseLeave={() => setPos(null)}
    >
      <CoinBadge copper={shown} fontSize="1em" />
      {pos
        ? createPortal(
            <div className="forever-fixed-tip" style={{ left: pos.x, top: pos.y }} role="tooltip">
              <div style={mutedLabel}>{mode === 'unit' ? `Total (× ${sale.quantity})` : 'Per unit'}</div>
              <CoinBadge copper={other} fontSize="1em" />
            </div>,
            document.body
          )
        : null}
    </span>
  )
}

function ToggleButton({
  active,
  onClick,
  label,
  tip
}: {
  active: boolean
  onClick: () => void
  label: string
  tip: string
}): React.JSX.Element {
  return (
    <div className="pnl-latest-wrap">
      <button
        type="button"
        className="btn btn--secondary"
        onClick={onClick}
        style={{
          padding: '8px 12px',
          fontSize: '0.85em',
          whiteSpace: 'nowrap',
          borderColor: active ? '#22d3ee' : undefined,
          background: active ? 'rgba(34,211,238,0.15)' : undefined,
          color: active ? '#67e8f9' : undefined
        }}
      >
        {label}
      </button>
      <div className="pnl-latest-tooltip" role="tooltip" style={{ right: 'auto', left: 0 }}>
        {tip}
      </div>
    </div>
  )
}

// ─── Main component ──────────────────────────────────────────────────────────
export function ForeverPnLTable({ onOpenSettings }: { onOpenSettings?: () => void }): React.JSX.Element {
  const [data, setData] = useState<ForeverPnlResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(loadLimit)
  const [split, setSplit] = useState(loadSplit)
  const [priceMode, setPriceMode] = useState<PriceMode>(() => (loadFlag(PRICE_MODE_KEY) ? 'total' : 'unit'))
  const [boughtOnly, setBoughtOnly] = useState(() => loadFlag(BOUGHT_ONLY_KEY))
  const [widths, setWidths] = useState<Record<string, number>>(loadWidths)
  const widthsRef = useRef(widths)
  widthsRef.current = widths
  const tableRef = useRef<HTMLTableElement>(null)

  const [columns, setColumns] = useState<ColumnDef[]>(loadColumns)
  const [cards, setCards] = useState<CardDef[]>(loadCards)
  const [showColMenu, setShowColMenu] = useState(false)
  const [showCardMenu, setShowCardMenu] = useState(false)

  const load = useCallback(async (nextLimit: number, splitByPurchase: boolean) => {
    setLoading(true)
    try {
      const res = await window.goblin.getForeverPnl(nextLimit, splitByPurchase)
      setData(res)
      if (res.ok) setTimeout(refreshWowhead, 300)
    } catch (err) {
      setData({ ok: false, error: err instanceof Error ? err.message : String(err) })
    } finally {
      setLoading(false)
    }
  }, [])

  // Con "solo comprados" pedimos todo el historial y recortamos aquí, para que el límite cuente solo filas comprables.
  const fetchLimit = boughtOnly ? 0 : limit
  useEffect(() => {
    void load(fetchLimit, split)
  }, [load, fetchLimit, split])

  const togglePriceMode = (): void => {
    const next: PriceMode = priceMode === 'unit' ? 'total' : 'unit'
    setPriceMode(next)
    saveFlag(PRICE_MODE_KEY, next === 'total')
  }

  const toggleBoughtOnly = (): void => {
    const next = !boughtOnly
    setBoughtOnly(next)
    saveFlag(BOUGHT_ONLY_KEY, next)
  }

  const toggleSplit = (): void => {
    const next = !split
    setSplit(next)
    try {
      localStorage.setItem(SPLIT_KEY, String(next))
    } catch {
      // ignore
    }
  }

  const changeLimit = (value: number): void => {
    setLimit(value)
    try {
      localStorage.setItem(LIMIT_KEY, String(value))
    } catch {
      // ignore
    }
  }

  const updateColumns = (next: ColumnDef[]): void => {
    setColumns(next)
    persist(COLUMNS_KEY, next.map(({ id, visible }) => ({ id, visible })))
  }
  const updateCards = (next: CardDef[]): void => {
    setCards(next)
    persist(CARDS_KEY, next)
  }
  const move = <T,>(list: T[], index: number, dir: 'up' | 'down'): T[] | null => {
    const target = dir === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= list.length) return null
    const copy = [...list]
    ;[copy[index], copy[target]] = [copy[target], copy[index]]
    return copy
  }

  const sales: ForeverSaleDto[] = useMemo(() => data?.sales ?? [], [data])
  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    let list = boughtOnly ? sales.filter((s) => s.buyPriceCopper > 0 || (s.buyTimeTs ?? 0) > 0) : sales
    if (q) {
      list = list.filter(
        (s) =>
          s.itemName.toLowerCase().includes(q) ||
          s.buyer.toLowerCase().includes(q) ||
          s.realm.toLowerCase().includes(q) ||
          s.itemId.toLowerCase().includes(q)
      )
    }
    return boughtOnly && limit > 0 ? list.slice(0, limit) : list
  }, [sales, search, boughtOnly, limit])

  useEffect(() => {
    if (filtered.length > 0) setTimeout(refreshWowhead, 250)
  }, [filtered, columns])

  const visibleCols = columns.filter((c) => c.visible)
  const weightOf = (c: ColumnDef): number => widths[c.id] ?? c.widthPercent
  const totalWeight = visibleCols.reduce((sum, c) => sum + weightOf(c), 0) || 1
  const colWidth = (c: ColumnDef): string => `${((weightOf(c) / totalWeight) * 100).toFixed(2)}%`

  // Arrastrar el borde derecho de una columna traspasa ancho con la vecina de la derecha (la tabla mantiene 100%).
  const startResize = (e: React.MouseEvent, index: number): void => {
    const left = visibleCols[index]
    const right = visibleCols[index + 1]
    const tableWidth = tableRef.current?.getBoundingClientRect().width
    if (!left || !right || !tableWidth) return
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const leftStart = weightOf(left)
    const rightStart = weightOf(right)
    const pair = leftStart + rightStart
    const perPx = totalWeight / tableWidth
    const min = Math.min(MIN_WEIGHT, pair / 2)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    let latest: Record<string, number> | null = null
    const onMove = (ev: MouseEvent): void => {
      const nextLeft = Math.min(pair - min, Math.max(min, leftStart + (ev.clientX - startX) * perPx))
      latest = { ...widthsRef.current, [left.id]: nextLeft, [right.id]: pair - nextLeft }
      setWidths(latest)
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      if (latest) persist(WIDTHS_KEY, latest)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }
  const visibleCards = cards.filter((c) => c.visible)

  const net = data?.netProfitCopper ?? 0
  const history = data?.totalSales ?? 0
  const oldest = sales.length > 0 ? Math.min(...sales.map((s) => s.sellTimeTs)) : 0

  // ─── Cells ────────────────────────────────────────────────────────────────
  const renderCell = (col: ColumnId, sale: ForeverSaleDto, last: boolean): React.JSX.Element | null => {
    const cls = `forever-cell${last ? ' forever-cell--last' : ''}`
    const bId = sale.blizzardId ?? null
    switch (col) {
      case 'item':
        return (
          <td key={col} className={cls} style={{ overflow: 'visible' }}>
            <WowItemLinkCell blizzardId={bId} itemName={sale.itemName} quantity={sale.quantity} source="forever" />
          </td>
        )
      case 'buyer':
        return (
          <td
            key={col}
            className={cls}
            style={{ color: stringToColor(sale.buyer), fontWeight: 600 }}
            title={
              /^multiple/i.test(sale.buyer)
                ? 'The mail invoice for this sale had several buyers. WoW does not give their names to addons, so TSM only records "Multiple Buyers".'
                : sale.buyer
            }
          >
            {sale.buyer || <Dash />}
          </td>
        )
      case 'realm':
        return (
          <td key={col} className={cls} style={{ color: stringToColor(sale.realm), fontWeight: 600 }}>
            {sale.realm || <Dash />}
          </td>
        )
      case 'buyDate':
        return (
          <td key={col} className={cls} style={{ color: '#94a3b8', fontSize: '0.85em' }}>
            {sale.buyTimeTs ? formatLocalDateTime(sale.buyTimeTs) : <Dash />}
          </td>
        )
      case 'sellDate':
        return (
          <td key={col} className={cls} style={{ color: '#94a3b8', fontSize: '0.85em' }}>
            {formatLocalDateTime(sale.sellTimeTs)}
          </td>
        )
      case 'posts':
        return (
          <td key={col} className={cls}>
            <span className={`forever-pill${sale.postsBeforeSale > 5 ? ' forever-pill--warn' : ''}`}>
              {sale.postsBeforeSale} {sale.postsBeforeSale === 1 ? 'post' : 'posts'}
            </span>
          </td>
        )
      case 'buyPrice':
        return (
          <td key={col} className={cls} style={{ overflow: 'visible' }}>
            <BuyPriceCell sale={sale} mode={priceMode} />
          </td>
        )
      case 'sellPrice':
        return (
          <td key={col} className={cls} style={{ overflow: 'visible' }}>
            <CoinBadge copper={sale.sellPriceCopper} fontSize="1em" />
          </td>
        )
      case 'ahCut':
        return (
          <td key={col} className={cls} style={{ overflow: 'visible', background: 'rgba(248,113,113,0.06)' }}>
            {sale.ahCutCopper > 0 ? <CoinBadge copper={-sale.ahCutCopper} fontSize="1em" /> : <Dash />}
          </td>
        )
      case 'received':
        return (
          <td key={col} className={`${cls} forever-cell-net--gain`} style={{ overflow: 'visible' }}>
            <CoinBadge copper={sale.receivedCopper} fontSize="1em" />
          </td>
        )
      case 'deposit':
        return (
          <td key={col} className={cls} style={{ overflow: 'visible', background: 'rgba(248,113,113,0.06)' }}>
            {sale.depositLostCopper > 0 ? <CoinBadge copper={-sale.depositLostCopper} fontSize="1em" /> : <Dash />}
          </td>
        )
      case 'netProfit':
        return (
          <td
            key={col}
            className={`${cls} ${sale.netProfitCopper >= 0 ? 'forever-cell-net--gain' : 'forever-cell-net--loss'}`}
            style={{ overflow: 'visible', fontWeight: 700 }}
          >
            <CoinBadge copper={sale.netProfitCopper} fontSize="1.04em" />
          </td>
        )
      default:
        return null
    }
  }

  // ─── Summary cards ────────────────────────────────────────────────────────
  const card = (accent: string, bg: string, children: React.ReactNode): React.JSX.Element => (
    <div
      className="glass-panel forever-card"
      style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, background: bg, border: `1px solid ${accent}` }}
    >
      {children}
    </div>
  )

  const renderCard = (id: CardId): React.JSX.Element | null => {
    switch (id) {
      case 'gross':
        return card(
          'rgba(56,189,248,0.4)',
          'linear-gradient(135deg,rgba(14,165,233,0.18),rgba(8,47,73,0.35))',
          <>
            <img src="./images/goblin_assets/coin_badge_1.png" alt="" style={{ width: 36, height: 36, objectFit: 'contain' }} />
            <div>
              <div style={mutedLabel}>Gross Revenue</div>
              <div style={{ marginTop: 2 }}>
                <CoinBadge copper={data?.grossRevenueCopper ?? 0} />
              </div>
              <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>What buyers paid, before the AH cut</div>
            </div>
          </>
        )
      case 'ahCut':
        return card(
          'rgba(34,211,238,0.4)',
          'linear-gradient(135deg,rgba(34,211,238,0.14),rgba(8,51,68,0.35))',
          <>
            <img src="./images/goblin_assets/icon_items.png" alt="" style={{ width: 34, height: 34, objectFit: 'contain' }} />
            <div>
              <div style={mutedLabel}>AH Cut Paid</div>
              <div style={{ marginTop: 2, color: '#67e8f9' }}>
                <CoinBadge copper={data?.ahCutCopper ?? 0} />
              </div>
              <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>{data?.assumptions?.ahCutPct ?? 5}% of every sale</div>
            </div>
          </>
        )
      case 'received':
        return card(
          'rgba(125,211,252,0.4)',
          'linear-gradient(135deg,rgba(125,211,252,0.16),rgba(12,74,110,0.35))',
          <>
            <img src="./images/goblin_assets/coin_badge_1.png" alt="" style={{ width: 36, height: 36, objectFit: 'contain' }} />
            <div>
              <div style={mutedLabel}>Gold Received</div>
              <div style={{ marginTop: 2, color: '#bae6fd' }}>
                <CoinBadge copper={data?.receivedCopper ?? 0} />
              </div>
              <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>Arrived in your mail, after the AH cut</div>
            </div>
          </>
        )
      case 'deposit':
        return card(
          'rgba(248,113,113,0.4)',
          'linear-gradient(135deg,rgba(248,113,113,0.14),rgba(76,5,25,0.35))',
          <>
            <img src="./images/goblin_assets/clear.png" alt="" style={{ width: 34, height: 34, objectFit: 'contain' }} />
            <div>
              <div style={mutedLabel}>Deposits Lost (est.)</div>
              <div style={{ marginTop: 2, color: '#f87171' }}>
                <CoinBadge copper={data?.depositLostCopper ?? 0} />
              </div>
              <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>
                Expired/cancelled posts
                {data?.unsoldDepositLostCopper ? (
                  <>
                    {' · '}
                    <CoinBadge copper={data.unsoldDepositLostCopper} fontSize="1em" /> on never-sold items
                  </>
                ) : null}
              </div>
            </div>
          </>
        )
      case 'cost':
        return card(
          'rgba(96,165,250,0.4)',
          'linear-gradient(135deg,rgba(96,165,250,0.14),rgba(23,37,84,0.35))',
          <>
            <img src="./images/goblin_assets/cart.png" alt="" style={{ width: 34, height: 34, objectFit: 'contain' }} />
            <div>
              <div style={mutedLabel}>Total Cost</div>
              <div style={{ marginTop: 2 }}>
                <CoinBadge copper={data?.costCopper ?? 0} />
              </div>
              <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>Latest purchase before each sale</div>
            </div>
          </>
        )
      case 'net':
        return card(
          net >= 0 ? 'rgba(52,211,153,0.45)' : 'rgba(248,113,113,0.45)',
          net >= 0
            ? 'linear-gradient(135deg,rgba(52,211,153,0.16),rgba(4,120,87,0.28))'
            : 'linear-gradient(135deg,rgba(248,113,113,0.16),rgba(153,27,27,0.28))',
          <>
            <img src={net >= 0 ? './images/goblin_assets/success.png' : './images/goblin_assets/clear.png'} alt="" style={{ width: 34, height: 34, objectFit: 'contain' }} />
            <div>
              <div style={mutedLabel}>Net Profit / Loss</div>
              <div style={{ marginTop: 2, color: net >= 0 ? '#4ade80' : '#f87171' }}>
                <CoinBadge copper={net} />
              </div>
              <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>After AH cut &amp; lost deposits</div>
            </div>
          </>
        )
      case 'sales':
        return card(
          'rgba(125,211,252,0.35)',
          'linear-gradient(135deg,rgba(125,211,252,0.12),rgba(12,74,110,0.3))',
          <>
            <img src="./images/goblin_assets/icon_inventory.png" alt="" style={{ width: 36, height: 36, objectFit: 'contain' }} />
            <div>
              <div style={mutedLabel}>Sales Records</div>
              <div style={{ fontSize: '1.2em', fontWeight: 700, color: '#7dd3fc', marginTop: 2 }}>{history.toLocaleString()} sales</div>
              <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>All recorded auction history</div>
            </div>
          </>
        )
      default:
        return null
    }
  }

  // ─── Render ───────────────────────────────────────────────────────────────
  const notConfigured = data && !data.ok

  return (
    <div className="forever-pnl" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="forever-hero">
        <div>
          <div className="forever-hero__title">WoW Forever · P&amp;L Analytics</div>
          <div className="forever-hero__sub">
            What you earned reselling, and what the auction house and deposits cost you.
          </div>
        </div>
        {data?.ok ? (
          <div className="forever-hero__meta">
            <span>
              {data.realms?.join(', ') || '—'} · TSM data saved {data.fileModifiedAt ? new Date(data.fileModifiedAt).toLocaleString() : '—'}
            </span>
            <span title={data.sourcePath}>Reading local TradeSkillMaster.lua (Forever)</span>
          </div>
        ) : null}
      </div>

      {notConfigured ? (
        <div className="glass-panel forever-empty">
          <div style={{ fontSize: '0.95em', color: '#fca5a5', marginBottom: 10 }}>⚠️ {data?.error}</div>
          {onOpenSettings ? (
            <button type="button" className="btn btn--secondary" onClick={onOpenSettings}>
              Open Settings
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {data?.ok && (data.missingVendorPrices ?? 0) > 0 ? (
            <div className="forever-note">
              Could not fetch the vendor price of {data.missingVendorPrices} item(s) from Wowhead (offline?). Their deposits are counted as 0 for now — hit Refresh once you are online.
            </div>
          ) : null}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <SettingsPopover
                buttonLabel="Cards"
                title="Card Settings"
                items={cards}
                open={showCardMenu}
                align="right"
                onToggleOpen={() => {
                  setShowCardMenu(!showCardMenu)
                  setShowColMenu(false)
                }}
                onToggle={(id) => updateCards(cards.map((c) => (c.id === id ? { ...c, visible: !c.visible } : c)))}
                onMove={(i, dir) => {
                  const next = move(cards, i, dir)
                  if (next) updateCards(next)
                }}
                onReset={() => updateCards(DEFAULT_CARDS)}
                onClose={() => setShowCardMenu(false)}
              />
            </div>
            {visibleCards.length === 0 ? (
              <div className="glass-panel forever-empty">All summary cards are hidden. Use ⚙️ Cards to enable them.</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>
                {visibleCards.map((c) => (
                  <React.Fragment key={c.id}>{renderCard(c.id)}</React.Fragment>
                ))}
              </div>
            )}
          </div>

          <section className="glass-panel forever-panel" style={{ padding: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 16, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 280, maxWidth: 820 }}>
                <input
                  type="text"
                  className="input forever-input"
                  placeholder="Search items, buyers, or realms..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ padding: '8px 14px', fontSize: '0.88em', flex: 1 }}
                />
                <SettingsPopover
                  buttonLabel="Columns"
                  title="Column Settings"
                  items={columns}
                  open={showColMenu}
                  align="left"
                  onToggleOpen={() => {
                    setShowColMenu(!showColMenu)
                    setShowCardMenu(false)
                  }}
                  onToggle={(id) => updateColumns(columns.map((c) => (c.id === id ? { ...c, visible: !c.visible } : c)))}
                  onMove={(i, dir) => {
                    const next = move(columns, i, dir)
                    if (next) updateColumns(next)
                  }}
                  onReset={() => {
                    updateColumns(DEFAULT_COLUMNS)
                    setWidths({})
                    persist(WIDTHS_KEY, {})
                  }}
                  onClose={() => setShowColMenu(false)}
                />
                <ToggleButton
                  active={priceMode === 'total'}
                  onClick={togglePriceMode}
                  label={priceMode === 'unit' ? 'Price: per unit' : 'Price: total'}
                  tip="Switches Buy Price between the price per unit and the total for the units sold. Hover any Buy Price to see the other one."
                />
                <ToggleButton
                  active={boughtOnly}
                  onClick={toggleBoughtOnly}
                  label={boughtOnly ? '● Bought only' : '○ Bought only'}
                  tip="Only show sales of items you bought at the auction house first. Hides farmed or crafted items that have no purchase record."
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: '0.8em', color: '#94a3b8' }}>
                  Showing {filtered.length} of {history.toLocaleString()} sales
                  {oldest ? ` · back to ${formatLocalDateTime(oldest).slice(0, 10)}` : ''}
                </span>
                <div className="pnl-latest-wrap">
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={toggleSplit}
                    style={{
                      padding: '8px 12px',
                      fontSize: '0.85em',
                      borderColor: split ? '#22d3ee' : undefined,
                      background: split ? 'rgba(34,211,238,0.15)' : undefined,
                      color: split ? '#67e8f9' : undefined
                    }}
                  >
                    {split ? '● Split by purchase' : '○ Split by purchase'}
                  </button>
                  <div className="pnl-latest-tooltip" role="tooltip">
                    Breaks each sale into one row per purchase it came from (oldest purchase first). A sale of 27 bought as 4 + 10 + 13 becomes three rows, each with its own buy date and price. Off: one row per sale using the latest earlier purchase.
                  </div>
                </div>
                <select
                  className="forever-select"
                  value={limit}
                  onChange={(e) => changeLimit(Number(e.target.value))}
                  title="How many recent sales to list (totals always cover the full history)"
                >
                  {LIMIT_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o === 0 ? 'All sales' : `Last ${o}`}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn--secondary" onClick={() => void load(fetchLimit, split)} disabled={loading} style={{ padding: '8px 14px', fontSize: '0.85em' }}>
                  <img src="./images/goblin_assets/sync.png" alt="" style={{ width: 16, height: 16, animation: loading ? 'spin 1s linear infinite' : 'none' }} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {loading && !data ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#7dd3fc' }}>🔄 Reading WoW Forever TSM accounting…</div>
            ) : filtered.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>No auction sales found in the WoW Forever TSM data.</div>
            ) : visibleCols.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#7dd3fc' }}>All columns are hidden. Use ⚙️ Columns to enable them.</div>
            ) : (
              <div className="forever-table-wrap">
                <table className="forever-table" ref={tableRef}>
                  <thead>
                    <tr>
                      {visibleCols.map((c, i) => (
                        <th
                          key={c.id}
                          style={{ width: colWidth(c), position: 'relative' }}
                          className={i === visibleCols.length - 1 ? 'forever-th forever-th--last' : 'forever-th'}
                          title={c.id === 'buyPrice' ? (priceMode === 'unit' ? 'Per unit' : 'Total for the units sold') : (c.hint ?? c.label)}
                        >
                          {c.id === 'buyPrice' ? `${c.label} (${priceMode === 'unit' ? 'unit' : 'total'})` : c.label}
                          {i < visibleCols.length - 1 ? (
                            <span
                              className="forever-resizer"
                              onMouseDown={(e) => startResize(e, i)}
                              onDoubleClick={() => {
                                const next = { ...widths }
                                delete next[c.id]
                                delete next[visibleCols[i + 1].id]
                                setWidths(next)
                                persist(WIDTHS_KEY, next)
                              }}
                              title="Drag to resize · double-click to reset these two columns"
                            />
                          ) : null}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((sale) => (
                      <tr key={sale.id}>{visibleCols.map((c, i) => renderCell(c.id, sale, i === visibleCols.length - 1))}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {data?.ok && data.assumptions ? (
              <p className="forever-footnote">
                TSM stores sales already net of the AH cut and never records deposits, so both are calculated: the gross price is rebuilt from what you received, and each expired/cancelled post loses max(1c, vendor price × stack × rate), the rate coming from the post duration of the item&apos;s TSM Auctioning operation (2 h 5% · 8 h 20% · 24 h 60%; {data.assumptions.defaultPostHours} h for items without one). Lost posts are assigned to the next sale of the same item with the same stack size. TSM does not record where a sale happened, so the {AH_LABELS[data.assumptions.auctionHouse]} auction house ({data.assumptions.ahCutPct}% cut) from Settings is assumed.
              </p>
            ) : null}
          </section>
        </>
      )}
    </div>
  )
}
