import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { RecentSaleItemDto } from '../../electron/main/http-client'
import { PeriodProfitCard } from './PeriodProfitCard'

// ─── Local Timezone Formatter ───────────────────────────────────────────
export function formatLocalDateTime(ts?: number, fallbackStr?: string): string {
  if (ts && ts > 0) {
    const dt = new Date(ts * 1000)
    if (!isNaN(dt.getTime())) {
      const year = dt.getFullYear()
      const month = String(dt.getMonth() + 1).padStart(2, '0')
      const day = String(dt.getDate()).padStart(2, '0')
      const hours = String(dt.getHours()).padStart(2, '0')
      const minutes = String(dt.getMinutes()).padStart(2, '0')
      return `${year}-${month}-${day} ${hours}:${minutes}`
    }
  }
  return fallbackStr || 'N/A'
}

// ─── Coin Badge ──────────────────────────────────────────────────────────────
export function CoinBadge({ copper, fontSize = '0.98em' }: { copper: number; fontSize?: string }) {
  const isNegative = copper < 0
  const absCopper = Math.abs(copper)
  const g = Math.floor(absCopper / 10000)
  const s = Math.floor((absCopper % 10000) / 100)
  const c = absCopper % 100

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontFamily: 'monospace', fontWeight: 700, fontSize, whiteSpace: 'nowrap' }}>
      {isNegative ? '-' : ''}
      {g > 0 && (
        <span style={{ color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          {g.toLocaleString()}
          <span title="Gold" style={{ width: 13, height: 13, borderRadius: '50%', background: 'linear-gradient(135deg,#fef08a 0%,#eab308 50%,#ca8a04 100%)', border: '1px solid #facc15', display: 'inline-block', flexShrink: 0 }} />
        </span>
      )}
      {(s > 0 || g > 0) && (
        <span style={{ color: '#cbd5e1', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          {s}
          <span title="Silver" style={{ width: 13, height: 13, borderRadius: '50%', background: 'linear-gradient(135deg,#ffffff 0%,#cbd5e1 50%,#64748b 100%)', border: '1px solid #e2e8f0', display: 'inline-block', flexShrink: 0 }} />
        </span>
      )}
      <span style={{ color: '#f97316', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
        {c}
        <span title="Copper" style={{ width: 13, height: 13, borderRadius: '50%', background: 'linear-gradient(135deg,#ffedd5 0%,#f97316 50%,#c2410c 100%)', border: '1px solid #fb923c', display: 'inline-block', flexShrink: 0 }} />
      </span>
    </span>
  )
}

// ─── Official WoW Quality Colors ──────────────────────────────────────────────
const WOW_QUALITY_COLORS: Record<number, string> = {
  0: '#9d9d9d', // Poor (Gray)
  1: '#ffffff', // Common (White)
  2: '#1eff00', // Uncommon (Green)
  3: '#0070dd', // Rare (Blue)
  4: '#a335ee', // Epic (Purple)
  5: '#ff8000', // Legendary (Orange)
  6: '#e6cc80', // Artifact (Gold)
  7: '#00ccff'  // Heirloom (Cyan)
}

interface ItemMeta {
  quality: number
  iconUrl: string
  name?: string
}

const retailMetaCache: Record<number, ItemMeta> = {}
const foreverMetaCache: Record<number, ItemMeta> = {}

export function WowItemLinkCell({
  blizzardId,
  itemName,
  quantity,
  source = 'retail'
}: {
  blizzardId: number | null
  itemName: string
  quantity: number
  /** 'forever' resuelve nombre/icono con el dataset de WoW Forever de Wowhead. */
  source?: 'retail' | 'forever'
}) {
  const itemMetaCache = source === 'forever' ? foreverMetaCache : retailMetaCache
  const [meta, setMeta] = useState<ItemMeta | null>(
    blizzardId && itemMetaCache[blizzardId] ? itemMetaCache[blizzardId] : null
  )

  useEffect(() => {
    if (!blizzardId || itemMetaCache[blizzardId]) return
    let active = true

    if (window.goblin?.getItemTooltip) {
      window.goblin.getItemTooltip(blizzardId, source).then((res) => {
        if (active && res) {
          const itemMeta: ItemMeta = {
            quality: typeof res.quality === 'number' ? res.quality : 2,
            iconUrl: res.iconUrl || './images/goblin_assets/icon_inventory.png',
            name: res.name || ''
          }
          itemMetaCache[blizzardId] = itemMeta
          setMeta(itemMeta)

          // Refresh Wowhead tooltips binding after DOM update
          setTimeout(() => {
            const wh = window as unknown as { $WowheadPower?: { refreshLinks?: () => void } }
            wh.$WowheadPower?.refreshLinks?.()
          }, 150)
        }
      })
    }

    return () => {
      active = false
    }
  }, [blizzardId, source])

  const qualityColor = meta ? (WOW_QUALITY_COLORS[meta.quality] || '#1eff00') : '#1eff00'
  const iconUrl = meta?.iconUrl || './images/goblin_assets/icon_inventory.png'
  const wowUrl = blizzardId
    ? source === 'forever'
      ? `https://www.wowhead.com/forever/item=${blizzardId}`
      : `https://www.wowhead.com/item=${blizzardId}`
    : null

  const isGenericName = /^Item\s+\d+$/i.test(itemName) || /^i:\d+/i.test(itemName) || itemName === String(blizzardId)
  const displayName = (isGenericName && meta?.name) ? meta.name : (meta?.name || itemName)

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', overflow: 'hidden' }}>
      <img
        src={iconUrl}
        alt=""
        style={{
          width: 22,
          height: 22,
          borderRadius: 4,
          border: `1px solid ${qualityColor}aa`,
          boxShadow: `0 0 4px ${qualityColor}33`,
          objectFit: 'cover',
          flexShrink: 0,
          background: '#0a0d14'
        }}
      />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {wowUrl && blizzardId ? (
          <a
            href={wowUrl}
            data-wowhead={source === 'forever' ? `item=${blizzardId}&domain=forever` : `item=${blizzardId}`}
            className={`q q${meta?.quality ?? 2}`}
            onClick={(e) => {
              e.preventDefault()
              if (window.goblin?.openExternal) void window.goblin.openExternal(wowUrl)
            }}
            style={{
              color: qualityColor,
              fontWeight: 700,
              textDecoration: 'none',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              textShadow: `0 0 6px ${qualityColor}44`,
              transition: 'filter 0.15s ease'
            }}
            onMouseOver={(e) => (e.currentTarget.style.filter = 'brightness(1.35)')}
            onMouseOut={(e) => (e.currentTarget.style.filter = 'none')}
          >
            {displayName}
          </a>
        ) : (
          <span style={{ fontWeight: 700, color: qualityColor }}>{displayName}</span>
        )}
        {quantity > 1 && (
          <span style={{ color: '#fbbf24', fontSize: '0.85em', marginLeft: '5px', fontWeight: 700 }}>
            x{quantity}
          </span>
        )}
      </span>
    </div>
  )
}

// ─── Column Configuration ───────────────────────────────────────────────────
export interface PnLColumnDef {
  id: 'item' | 'buyer' | 'realm' | 'buyDate' | 'sellDate' | 'posts' | 'buyPrice' | 'sellPrice' | 'netProfit'
  label: string
  visible: boolean
  widthPercent: number
}

const DEFAULT_COLUMNS: PnLColumnDef[] = [
  { id: 'item', label: 'Item Name', visible: true, widthPercent: 18 },
  { id: 'buyer', label: 'Bought By', visible: true, widthPercent: 11 },
  { id: 'realm', label: 'Realm', visible: true, widthPercent: 11 },
  { id: 'buyDate', label: 'Buy Date', visible: true, widthPercent: 10 },
  { id: 'sellDate', label: 'Sell Date', visible: true, widthPercent: 10 },
  { id: 'posts', label: 'Posts', visible: true, widthPercent: 6 },
  { id: 'buyPrice', label: 'Buy Price', visible: true, widthPercent: 11 },
  { id: 'sellPrice', label: 'Sell Price', visible: true, widthPercent: 11 },
  { id: 'netProfit', label: 'Net Profit', visible: true, widthPercent: 12 }
]

const STORAGE_KEY = 'goblin_pnl_columns_config'
const CARDS_STORAGE_KEY = 'goblin_pnl_cards_config'
const SORT_LATEST_KEY = 'goblin_pnl_sort_latest'
const LIMIT_KEY = 'goblin_pnl_limit'
const LIMIT_OPTIONS = [100, 250, 500] as const

function loadLimit(): number {
  try {
    const raw = Number(localStorage.getItem(LIMIT_KEY))
    return (LIMIT_OPTIONS as readonly number[]).includes(raw) ? raw : 100
  } catch {
    return 100
  }
}

export function mergeSavedConfig<T extends { id: string }>(raw: string | null, defaults: T[]): T[] {
  if (!raw) return defaults
  const parsed = JSON.parse(raw) as T[]
  if (!Array.isArray(parsed) || parsed.length === 0) return defaults
  const savedIds = new Set(parsed.map((c) => c.id))
  const defaultIds = new Set(defaults.map((c) => c.id))
  const kept = parsed.filter((c) => defaultIds.has(c.id))
  const missing = defaults.filter((c) => !savedIds.has(c.id))
  return [...kept, ...missing]
}

function loadSavedColumns(): PnLColumnDef[] {
  try {
    return mergeSavedConfig(localStorage.getItem(STORAGE_KEY), DEFAULT_COLUMNS)
  } catch {
    return DEFAULT_COLUMNS
  }
}

export interface PnLCardDef {
  id: 'period' | 'revenue' | 'cost' | 'net' | 'goldGained' | 'goldLost' | 'sales'
  label: string
  visible: boolean
}

const DEFAULT_CARDS: PnLCardDef[] = [
  { id: 'period', label: 'Profit by Period (Today / Week / Month)', visible: true },
  { id: 'revenue', label: 'Total Revenue', visible: true },
  { id: 'cost', label: 'Total Cost', visible: true },
  { id: 'net', label: 'Net Profit / Loss', visible: true },
  { id: 'goldGained', label: 'Gold Gained', visible: true },
  { id: 'goldLost', label: 'Gold Lost', visible: true },
  { id: 'sales', label: 'Sales Records', visible: true }
]

function loadSavedCards(): PnLCardDef[] {
  try {
    return mergeSavedConfig(localStorage.getItem(CARDS_STORAGE_KEY), DEFAULT_CARDS)
  } catch {
    return DEFAULT_CARDS
  }
}

function loadSortLatest(): boolean {
  try {
    const raw = localStorage.getItem(SORT_LATEST_KEY)
    if (raw === null) return true
    return raw === 'true'
  } catch {
    return true
  }
}

function saleTime(s: RecentSaleItemDto): number {
  if (s.sellTimeTs && s.sellTimeTs > 0) return s.sellTimeTs
  const parsed = Date.parse(s.soldAt)
  return Number.isNaN(parsed) ? 0 : Math.floor(parsed / 1000)
}

export function SettingsPopover<T extends { id: string; label: string; visible: boolean }>({
  buttonLabel,
  title,
  items,
  open,
  align = 'right',
  onToggleOpen,
  onToggle,
  onMove,
  onReset,
  onClose
}: {
  buttonLabel: string
  title: string
  items: T[]
  open: boolean
  align?: 'left' | 'right'
  onToggleOpen: () => void
  onToggle: (id: T['id']) => void
  onMove: (index: number, direction: 'up' | 'down') => void
  onReset: () => void
  onClose: () => void
}) {
  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className="btn btn--secondary"
        onClick={onToggleOpen}
        style={{
          padding: '8px 12px',
          fontSize: '0.85em',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          borderColor: open ? '#fbbf24' : undefined,
          background: open ? 'rgba(251,191,36,0.15)' : undefined
        }}
        title={`Configure and reorder ${buttonLabel.toLowerCase()}`}
      >
        <span>⚙️ {buttonLabel}</span>
        <span style={{ fontSize: '0.7em', opacity: 0.8 }}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div
          className="glass-panel"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            left: align === 'left' ? 0 : undefined,
            right: align === 'right' ? 0 : undefined,
            zIndex: 100,
            width: 300,
            padding: '14px 16px',
            background: 'rgba(15, 10, 5, 0.96)',
            backdropFilter: 'blur(12px)',
            border: '1px solid rgba(251, 191, 36, 0.4)',
            borderRadius: 10,
            boxShadow: '0 12px 30px rgba(0,0,0,0.85)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingBottom: 8, borderBottom: '1px solid rgba(251,191,36,0.2)' }}>
            <div style={{ fontWeight: 700, color: '#fbbf24', fontSize: '0.9em', display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>⚙️</span> {title}
            </div>
            <button
              type="button"
              onClick={onReset}
              style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '0.78em', cursor: 'pointer', textDecoration: 'underline' }}
            >
              Reset Default
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto', paddingRight: 4 }}>
            {items.map((item, idx) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 8px',
                  borderRadius: 6,
                  background: item.visible ? 'rgba(251,191,36,0.06)' : 'rgba(255,255,255,0.02)',
                  border: '1px solid rgba(255,255,255,0.06)'
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.85em', color: item.visible ? '#f8fafc' : '#64748b', flex: 1, userSelect: 'none' }}>
                  <input
                    type="checkbox"
                    checked={item.visible}
                    onChange={() => onToggle(item.id)}
                    style={{ accentColor: '#fbbf24', cursor: 'pointer' }}
                  />
                  <span>{item.label}</span>
                </label>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    onClick={() => onMove(idx, 'up')}
                    disabled={idx === 0}
                    style={{
                      background: 'rgba(255,255,255,0.06)',
                      border: 'none',
                      borderRadius: 4,
                      color: idx === 0 ? '#475569' : '#fbbf24',
                      width: 24,
                      height: 24,
                      fontSize: '0.75em',
                      cursor: idx === 0 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    title="Move up"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    onClick={() => onMove(idx, 'down')}
                    disabled={idx === items.length - 1}
                    style={{
                      background: 'rgba(255,255,255,0.06)',
                      border: 'none',
                      borderRadius: 4,
                      color: idx === items.length - 1 ? '#475569' : '#fbbf24',
                      width: 24,
                      height: 24,
                      fontSize: '0.75em',
                      cursor: idx === items.length - 1 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    title="Move down"
                  >
                    ▼
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div style={{ marginTop: 12, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.06)', textAlign: 'right' }}>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={onClose}
              style={{ padding: '4px 12px', fontSize: '0.8em' }}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Deterministic Distinct Color Generator ─────────────────────────────────
export function stringToColor(str?: string): string {
  if (!str) return '#94a3b8'
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  // Golden ratio angle multiplier (137.508°) guarantees max visual color distribution on the HSL wheel
  const hue = Math.abs(hash * 137.508) % 360
  return `hsl(${Math.round(hue)}, 78%, 75%)`
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
export function refreshWowhead() {
  const wh = window as unknown as { $WowheadPower?: { refreshLinks?: () => void } }
  wh.$WowheadPower?.refreshLinks?.()
}

// ─── Main Table ──────────────────────────────────────────────────────────────
export function PnLSalesTable({ navSlot }: { navSlot: HTMLElement | null }) {
  const [sales, setSales] = useState<RecentSaleItemDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [totalRev, setTotalRev] = useState(0)
  const [totalCost, setTotalCost] = useState(0)
  const [totalProfit, setTotalProfit] = useState(0)
  const [isOffline, setIsOffline] = useState(false)

  // Column customization state
  const [columns, setColumns] = useState<PnLColumnDef[]>(loadSavedColumns)
  const [showColMenu, setShowColMenu] = useState(false)

  // Card customization state
  const [cards, setCards] = useState<PnLCardDef[]>(loadSavedCards)
  const [showCardMenu, setShowCardMenu] = useState(false)
  const [sortLatest, setSortLatest] = useState(loadSortLatest)
  const [limit, setLimit] = useState(loadLimit)

  const changeLimit = (value: number) => {
    setLimit(value)
    try {
      localStorage.setItem(LIMIT_KEY, String(value))
    } catch {
      // Ignore storage write errors
    }
  }

  // Save column config on change
  const updateColumns = (newCols: PnLColumnDef[]) => {
    setColumns(newCols)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(newCols))
    } catch {
      // Ignore storage write errors
    }
  }

  const toggleColumnVisibility = (id: PnLColumnDef['id']) => {
    const updated = columns.map((col) =>
      col.id === id ? { ...col, visible: !col.visible } : col
    )
    updateColumns(updated)
  }

  const moveColumn = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= columns.length) return
    const updated = [...columns]
    const temp = updated[index]
    updated[index] = updated[targetIndex]
    updated[targetIndex] = temp
    updateColumns(updated)
  }

  const resetColumns = () => {
    updateColumns(DEFAULT_COLUMNS)
  }

  const updateCards = (newCards: PnLCardDef[]) => {
    setCards(newCards)
    try {
      localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(newCards))
    } catch {
      // Ignore storage write errors
    }
  }

  const toggleCardVisibility = (id: PnLCardDef['id']) => {
    updateCards(cards.map((card) => (card.id === id ? { ...card, visible: !card.visible } : card)))
  }

  const moveCard = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= cards.length) return
    const updated = [...cards]
    const temp = updated[index]
    updated[index] = updated[targetIndex]
    updated[targetIndex] = temp
    updateCards(updated)
  }

  const resetCards = () => {
    updateCards(DEFAULT_CARDS)
  }

  const toggleSortLatest = () => {
    const next = !sortLatest
    setSortLatest(next)
    try {
      localStorage.setItem(SORT_LATEST_KEY, String(next))
    } catch {
      // Ignore storage write errors
    }
  }

  const loadSales = async () => {
    setLoading(true)
    setError(null)
    try {
      if (window.goblin && typeof window.goblin.getRecentSales === 'function') {
        const res = await window.goblin.getRecentSales(limit)
        if (res.ok && res.sales) {
          setSales(res.sales)
          setTotalRev(res.totalRevenueCopper ?? 0)
          setTotalCost(res.totalCostCopper ?? 0)
          setTotalProfit(res.totalProfitCopper ?? 0)
          setIsOffline(Boolean(res.isOffline))
          // Let Wowhead process all newly rendered links
          setTimeout(refreshWowhead, 300)
        } else {
          setError(res.error ?? 'Could not fetch sales history from TSM Accounting.')
        }
      } else {
        setError('Goblin IPC client not available.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void loadSales() }, [limit])

  // Refresh Wowhead every time sales list renders
  useEffect(() => {
    if (sales.length > 0) setTimeout(refreshWowhead, 250)
  }, [sales, columns])

  const filteredSales = sales.filter((s) => {
    const q = searchQuery.toLowerCase().trim()
    if (!q) return true
    // También el nombre traducido que ya se mostró en la fila (el de los datos locales puede ser "Item 123")
    const shownName = s.blizzardId ? retailMetaCache[s.blizzardId]?.name ?? '' : ''
    const matchesName = s.itemName.toLowerCase().includes(q) || shownName.toLowerCase().includes(q)
    const matchesBuyer = s.buyer ? s.buyer.toLowerCase().includes(q) : false
    const matchesRealm = s.realm ? s.realm.toLowerCase().includes(q) : false
    return matchesName || matchesBuyer || matchesRealm
  })

  const displayedSales = [...filteredSales].sort((a, b) => {
    const byDate = saleTime(b) - saleTime(a)
    if (!sortLatest) return byDate
    const aNew = a.isNewlyClaimed ? 1 : 0
    const bNew = b.isNewlyClaimed ? 1 : 0
    if (aNew !== bNew) return bNew - aNew
    return byDate
  })

  const losingSales = sales.filter((s) => s.netProfitCopper < 0)
  const goldLostCopper = losingSales.reduce((sum, s) => sum + s.netProfitCopper, 0)
  const winningSales = sales.filter((s) => s.netProfitCopper > 0)
  const goldGainedCopper = winningSales.reduce((sum, s) => sum + s.netProfitCopper, 0)
  const showPeriodCard = cards.some((c) => c.id === 'period' && c.visible)
  const visibleCards = cards.filter((c) => c.visible && c.id !== 'period')

  // Visible columns & scaling widths
  const visibleCols = columns.filter((c) => c.visible)
  const totalWeight = visibleCols.reduce((sum, c) => sum + c.widthPercent, 0) || 1

  const getColWidth = (col: PnLColumnDef): string => {
    return `${((col.widthPercent / totalWeight) * 100).toFixed(1)}%`
  }

  const thStyle = (textAlign: 'left' | 'center' | 'right', width: string, isLast = false): React.CSSProperties => ({
    padding: '12px 8px', width, textAlign, color: '#fbbf24',
    fontFamily: 'var(--font-header, sans-serif)', letterSpacing: '0.04em',
    borderRight: isLast ? 'none' : '1px solid rgba(251,191,36,0.35)',
    borderBottom: '1px solid rgba(251,191,36,0.35)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  })

  const tdClass = (
    isLast: boolean,
    isFirst: boolean,
    isRecent: boolean,
    extra?: string
  ): string => {
    const classes = ['pnl-cell']
    if (isRecent) {
      classes.push('pnl-cell--recent')
      if (isFirst) classes.push('pnl-cell--recent-first')
      if (isLast) classes.push('pnl-cell--recent-last')
    }
    if (extra) classes.push(extra)
    return classes.join(' ')
  }

  const tdStyle = (isLast = false, isRecent = false): React.CSSProperties => ({
    padding: '10px 8px',
    textAlign: 'center',
    ...(isRecent
      ? {}
      : {
          borderRight: isLast ? 'none' : '1px solid rgba(255,255,255,0.08)',
          borderBottom: '1px solid rgba(255,255,255,0.04)'
        }),
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap'
  })

  // Render individual cell by column ID
  const renderTableCell = (
    colId: PnLColumnDef['id'],
    sale: RecentSaleItemDto,
    isLast: boolean,
    bId: number | null,
    isProfit: boolean,
    isNew: boolean,
    isRecent: boolean,
    isFirst: boolean
  ) => {
    const cell = tdStyle(isLast, isRecent)
    const cellClass = tdClass(isLast, isFirst, isRecent)
    switch (colId) {
      case 'item':
        return (
          <td key={colId} className={cellClass} style={{ ...cell, overflow: 'visible' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, minWidth: 0 }}>
              {isNew ? (
                <span
                  title="Last mailbox claim (last realm checked)"
                  style={{
                    flexShrink: 0,
                    fontSize: '0.62em',
                    fontWeight: 800,
                    letterSpacing: '0.06em',
                    color: '#082f49',
                    background: '#38bdf8',
                    borderRadius: 4,
                    padding: '2px 5px'
                  }}
                >
                  NEW
                </span>
              ) : null}
              <WowItemLinkCell blizzardId={bId} itemName={sale.itemName} quantity={sale.quantity} />
            </div>
          </td>
        )
      case 'buyer':
        return (
          <td
            key={colId}
            className={cellClass}
            style={{
              ...cell,
              color: sale.buyer ? stringToColor(sale.buyer) : '#64748b',
              fontWeight: 600
            }}
            title={sale.buyer ? `Bought by: ${sale.buyer}` : undefined}
          >
            {sale.buyer || <span style={{ color: '#64748b', fontStyle: 'italic', fontWeight: 400 }}>—</span>}
          </td>
        )
      case 'realm':
        return (
          <td
            key={colId}
            className={cellClass}
            style={{
              ...cell,
              color: sale.realm ? stringToColor(sale.realm) : '#64748b',
              fontWeight: 600
            }}
            title={sale.realm ? `Realm: ${sale.realm}` : undefined}
          >
            {sale.realm || <span style={{ color: '#64748b', fontStyle: 'italic', fontWeight: 400 }}>—</span>}
          </td>
        )
      case 'buyDate':
        return (
          <td key={colId} className={cellClass} style={{ ...cell, color: '#94a3b8', fontSize: '0.85em' }}>
            {formatLocalDateTime(sale.buyTimeTs, sale.boughtAt)}
          </td>
        )
      case 'sellDate':
        return (
          <td key={colId} className={cellClass} style={{ ...cell, color: '#94a3b8', fontSize: '0.85em' }}>
            {formatLocalDateTime(sale.sellTimeTs, sale.soldAt)}
          </td>
        )
      case 'posts':
        return (
          <td key={colId} className={cellClass} style={cell}>
            <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 6, fontSize: '0.82em', fontWeight: 700, background: sale.postsBeforeSale > 5 ? 'rgba(245,158,11,0.15)' : 'rgba(96,165,250,0.15)', color: sale.postsBeforeSale > 5 ? '#fbbf24' : '#60a5fa', border: sale.postsBeforeSale > 5 ? '1px solid rgba(245,158,11,0.3)' : '1px solid rgba(96,165,250,0.3)' }}>
              {sale.postsBeforeSale} {sale.postsBeforeSale === 1 ? 'post' : 'posts'}
            </span>
          </td>
        )
      case 'buyPrice':
        return (
          <td key={colId} className={cellClass} style={{ ...cell, overflow: 'visible', whiteSpace: 'nowrap' }}>
            <CoinBadge copper={sale.buyPriceCopper} fontSize="1em" />
          </td>
        )
      case 'sellPrice':
        return (
          <td key={colId} className={cellClass} style={{ ...cell, overflow: 'visible', whiteSpace: 'nowrap' }}>
            <CoinBadge copper={sale.sellPriceCopper} fontSize="1em" />
          </td>
        )
      case 'netProfit':
        return (
          <td
            key={colId}
            className={tdClass(isLast, isFirst, isRecent, isProfit ? 'pnl-cell-net pnl-cell-net--gain' : 'pnl-cell-net pnl-cell-net--loss')}
            style={{
              ...cell,
              overflow: 'visible',
              whiteSpace: 'nowrap',
              fontWeight: 700
            }}
          >
            <CoinBadge copper={sale.netProfitCopper} fontSize="1.04em" />
          </td>
        )
      default:
        return null
    }
  }

  const cardShell = (style: React.CSSProperties, children: React.ReactNode) => (
    <div
      className="glass-panel"
      style={{
        padding: '14px 18px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        minWidth: 0,
        ...style
      }}
    >
      {children}
    </div>
  )

  const renderSummaryCard = (cardId: PnLCardDef['id']) => {
    switch (cardId) {
      case 'revenue':
        return cardShell(
          { background: 'linear-gradient(135deg,rgba(16,185,129,0.12),rgba(6,78,59,0.2))', border: '1px solid rgba(16,185,129,0.3)' },
          <>
            <img src="./images/goblin_assets/coin_badge_1.png" alt="" style={{ width: 36, height: 36, objectFit: 'contain' }} />
            <div>
              <div style={{ fontSize: '0.75em', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Total Revenue</div>
              <div style={{ fontSize: '1.05em', marginTop: 2 }}><CoinBadge copper={totalRev} /></div>
            </div>
          </>
        )
      case 'cost':
        return cardShell(
          { background: 'linear-gradient(135deg,rgba(245,158,11,0.12),rgba(120,53,15,0.2))', border: '1px solid rgba(245,158,11,0.3)' },
          <>
            <img src="./images/goblin_assets/coin_badge_1.png" alt="" style={{ width: 36, height: 36, objectFit: 'contain' }} />
            <div>
              <div style={{ fontSize: '0.75em', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Total Cost</div>
              <div style={{ fontSize: '1.05em', marginTop: 2 }}><CoinBadge copper={totalCost} /></div>
            </div>
          </>
        )
      case 'net':
        return cardShell(
          {
            background: totalProfit >= 0
              ? 'linear-gradient(135deg,rgba(52,211,153,0.15),rgba(4,120,87,0.25))'
              : 'linear-gradient(135deg,rgba(248,113,113,0.15),rgba(153,27,27,0.25))',
            border: totalProfit >= 0 ? '1.5px solid rgba(52,211,153,0.4)' : '1.5px solid rgba(248,113,113,0.4)'
          },
          <>
            <img src={totalProfit >= 0 ? './images/goblin_assets/success.png' : './images/goblin_assets/clear.png'} alt="" style={{ width: 34, height: 34, objectFit: 'contain' }} />
            <div>
              <div style={{ fontSize: '0.75em', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Net Profit / Loss</div>
              <div style={{ fontSize: '1.05em', marginTop: 2, color: totalProfit >= 0 ? '#4ade80' : '#f87171' }}><CoinBadge copper={totalProfit} /></div>
            </div>
          </>
        )
      case 'goldGained':
        return cardShell(
          { background: 'linear-gradient(135deg,rgba(52,211,153,0.15),rgba(4,120,87,0.25))', border: '1px solid rgba(52,211,153,0.4)' },
          <>
            <img src="./images/goblin_assets/success.png" alt="" style={{ width: 34, height: 34, objectFit: 'contain' }} />
            <div>
              <div style={{ fontSize: '0.75em', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Gold Gained</div>
              <div style={{ fontSize: '1.05em', marginTop: 2, color: '#4ade80' }}><CoinBadge copper={goldGainedCopper} /></div>
              <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>
                {winningSales.length} winning {winningSales.length === 1 ? 'sale' : 'sales'} · last {sales.length || limit}
              </div>
            </div>
          </>
        )
      case 'goldLost':
        return cardShell(
          { background: 'linear-gradient(135deg,rgba(248,113,113,0.15),rgba(153,27,27,0.25))', border: '1px solid rgba(248,113,113,0.4)' },
          <>
            <img src="./images/goblin_assets/clear.png" alt="" style={{ width: 34, height: 34, objectFit: 'contain' }} />
            <div>
              <div style={{ fontSize: '0.75em', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Gold Lost</div>
              <div style={{ fontSize: '1.05em', marginTop: 2, color: '#f87171' }}><CoinBadge copper={Math.abs(goldLostCopper)} /></div>
              <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>
                {losingSales.length} losing {losingSales.length === 1 ? 'sale' : 'sales'} · last {sales.length || limit}
              </div>
            </div>
          </>
        )
      case 'sales':
        return cardShell(
          { background: 'linear-gradient(135deg,rgba(168,85,247,0.12),rgba(88,28,135,0.2))', border: '1px solid rgba(168,85,247,0.3)' },
          <>
            <img src="./images/goblin_assets/icon_inventory.png" alt="" style={{ width: 36, height: 36, objectFit: 'contain' }} />
            <div>
              <div style={{ fontSize: '0.75em', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Sales Records</div>
              <div style={{ fontSize: '1.2em', fontWeight: 700, color: '#c084fc', marginTop: 2 }}>{sales.length} items</div>
            </div>
          </>
        )
      default:
        return null
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

      {/* Connection Mode Indicator */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '10px 16px',
        borderRadius: 8,
        background: isOffline ? 'rgba(245, 158, 11, 0.12)' : 'rgba(16, 185, 129, 0.12)',
        border: isOffline ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid rgba(16, 185, 129, 0.35)',
        fontSize: '0.85em',
        color: isOffline ? '#fbbf24' : '#34d399'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
          <span>{isOffline ? '⚡' : '🌐'}</span>
          <span>{isOffline ? 'Offline Fallback Mode (Loaded from local TradeSkillMaster.lua)' : 'Online Mode (Synced with Auction House Profit Web)'}</span>
        </div>
        <span style={{ fontSize: '0.8em', color: '#94a3b8' }}>
          {isOffline ? 'Server Unreachable · Using Local SavedVariables' : 'Connected to Server'}
        </span>
      </div>

      {/* Summary Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {navSlot ? createPortal(
          <div style={{ position: 'relative', zIndex: 200 }}>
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
            onToggle={toggleCardVisibility}
            onMove={moveCard}
            onReset={resetCards}
            onClose={() => setShowCardMenu(false)}
          />
          </div>,
          navSlot
        ) : null}

        {visibleCards.length === 0 && !showPeriodCard ? (
          <div className="glass-panel" style={{ padding: 20, textAlign: 'center', color: '#fbbf24' }}>
            All summary cards are currently hidden. Click <strong>⚙️ Cards</strong> to enable them.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 }}>
            {visibleCards.map((card) => (
              <React.Fragment key={card.id}>{renderSummaryCard(card.id)}</React.Fragment>
            ))}
          </div>
        )}

        {showPeriodCard ? (
          <div style={{ position: 'relative', zIndex: 60 }}>
            <PeriodProfitCard />
          </div>
        ) : null}
      </div>

      {/* Table */}
      <section className="glass-panel" style={{ padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, maxWidth: 540 }}>
            <input
              type="text"
              className="input"
              placeholder="Search items, buyers, or realms..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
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
              onToggle={toggleColumnVisibility}
              onMove={moveColumn}
              onReset={resetColumns}
              onClose={() => setShowColMenu(false)}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: '0.8em', color: '#94a3b8' }}>Showing {displayedSales.length} of {sales.length} recent sales</span>
            <div className="pnl-latest-wrap">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={toggleSortLatest}
                style={{
                  padding: '8px 12px',
                  fontSize: '0.85em',
                  borderColor: sortLatest ? '#fbbf24' : undefined,
                  background: sortLatest ? 'rgba(251,191,36,0.15)' : undefined,
                  color: sortLatest ? '#fbbf24' : undefined
                }}
              >
                {sortLatest ? '● Latest first' : '○ Latest first'}
              </button>
              <div className="pnl-latest-tooltip" role="tooltip">
                Pins the last mailbox claim (usually the last realm you checked) at the top
                with a cyan highlight. Turn it off to sort every sale by sell date, newest first.
              </div>
            </div>
            <select
              className="forever-select"
              value={limit}
              onChange={(e) => changeLimit(Number(e.target.value))}
              title="How many recent sales to load"
            >
              {LIMIT_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  Last {o}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn--secondary" onClick={() => void loadSales()} disabled={loading} style={{ padding: '8px 14px', fontSize: '0.85em' }}>
              <img src="./images/goblin_assets/sync.png" alt="" style={{ width: 16, height: 16, animation: loading ? 'spin 1s linear infinite' : 'none' }} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {error && (
          <div style={{ padding: '12px 16px', background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: 8, color: '#f87171', fontSize: '0.88em', marginBottom: 16 }}>
            ⚠️ {error}
          </div>
        )}

        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>🔄 Loading last {limit} sales from TSM Accounting...</div>
        ) : filteredSales.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>
            No sales records found. Sync your <code>TradeSkillMaster.lua</code> to populate sales.
          </div>
        ) : visibleCols.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#fbbf24' }}>
            ⚠️ All table columns are currently hidden. Click <strong>⚙️ Columns</strong> above to enable visible columns.
          </div>
        ) : (
          <div style={{ overflowX: 'auto', borderRadius: 8, border: '1px solid rgba(251,191,36,0.25)', overflowY: 'visible' }}>
            <table className="pnl-sales-table" style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.88em', tableLayout: 'fixed' }}>
              <thead>
                <tr style={{ background: 'rgba(30,22,8,0.95)' }}>
                  {visibleCols.map((col, i) => (
                    <th
                      key={col.id}
                      style={thStyle('center', getColWidth(col), i === visibleCols.length - 1)}
                      title={col.label}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {displayedSales.map((sale, index) => {
                  const isProfit = sale.netProfitCopper >= 0
                  const isClaimedNew = sortLatest && Boolean(sale.isNewlyClaimed)
                  const bId = sale.blizzardId ||
                    (sale.itemId ? parseInt(sale.itemId.replace(/\D/g, ''), 10) : null)
                  const rowBg = isClaimedNew
                    ? undefined
                    : index % 2 === 0 ? 'rgba(15,10,5,0.45)' : 'rgba(25,18,9,0.65)'

                  return (
                    <tr
                      key={sale.id || index}
                      className={isClaimedNew ? 'pnl-row-recent' : undefined}
                      title={isClaimedNew ? 'Last mailbox claim (last realm checked)' : undefined}
                      style={{ background: rowBg, transition: 'background 0.15s ease' }}
                    >
                      {visibleCols.map((col, i) =>
                        renderTableCell(
                          col.id,
                          sale,
                          i === visibleCols.length - 1,
                          bId,
                          isProfit,
                          isClaimedNew,
                          isClaimedNew,
                          i === 0
                        )
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

