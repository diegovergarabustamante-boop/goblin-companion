import { useEffect, useState, type CSSProperties, type JSX } from 'react'

import type { PeriodKey, PeriodProfitResponse, PeriodStats } from '../../electron/main/local-pnl-parser'
import { CoinBadge } from './PnLSalesTable'

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const PERIOD_LABEL = {
  current: { today: 'Today', week: 'This Week', month: 'This Month' },
  previous: { today: 'Yesterday', week: 'Last Week', month: 'Last Month' }
} as const

type Mode = 'current' | 'previous'

const labelStyle = {
  fontSize: '0.75em',
  color: '#94a3b8',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  fontWeight: 600
} as const

function formatRange(fromTs: number, toTs: number, withTime: boolean): string {
  const from = new Date(fromTs * 1000)
  const to = new Date(toTs * 1000 - 1000)
  const day: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
  const full: Intl.DateTimeFormatOptions = withTime ? { ...day, hour: '2-digit', minute: '2-digit' } : day
  const sameDay = from.toDateString() === to.toDateString()
  if (sameDay && !withTime) return from.toLocaleDateString(undefined, day)
  return `${from.toLocaleString(undefined, full)} – ${to.toLocaleString(undefined, full)}`
}

function RealmBreakdown({ stats }: { stats: PeriodStats }): JSX.Element {
  if (stats.realms.length === 0) {
    return <div style={{ color: '#94a3b8', fontSize: '0.85em' }}>No sales or undercuts in this period.</div>
  }
  const th = { padding: '4px 8px', textAlign: 'right', color: '#fbbf24', fontWeight: 700, whiteSpace: 'nowrap' } as const
  const td = { padding: '4px 8px', textAlign: 'right', whiteSpace: 'nowrap' } as const
  return (
    <table style={{ borderCollapse: 'collapse', fontSize: '0.82em' }}>
      <thead>
        <tr>
          <th style={{ ...th, textAlign: 'left' }}>Realm</th>
          <th style={th}>Gold made</th>
          <th style={th}>Items sold</th>
          <th style={th}>Undercut</th>
          <th style={th} title="Cancelled auctions per item sold">Undercuts / sale</th>
          <th style={th} title="Net profit ÷ purchase cost">Margin</th>
        </tr>
      </thead>
      <tbody>
        {stats.realms.map((r) => (
          <tr key={r.realm} style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <td style={{ ...td, textAlign: 'left', color: '#f8fafc', fontWeight: 600 }}>{r.realm}</td>
            <td style={td}>
              <span style={{ color: r.profitCopper >= 0 ? '#4ade80' : '#f87171' }}>
                <CoinBadge copper={r.profitCopper} fontSize="0.95em" />
              </span>
            </td>
            <td style={{ ...td, color: '#e2e8f0' }}>{r.itemsSold}</td>
            <td style={{ ...td, color: r.undercuts > 0 ? '#fbbf24' : '#94a3b8' }}>{r.undercuts}×</td>
            <td style={{ ...td, color: '#e2e8f0' }}>
              {r.undercutsPerSale === null ? '—' : r.undercutsPerSale.toFixed(2)}
            </td>
            <td style={{ ...td, color: r.marginPercent === null ? '#94a3b8' : r.marginPercent >= 0 ? '#4ade80' : '#f87171' }}>
              {r.marginPercent === null ? '—' : `${r.marginPercent.toFixed(1)}%`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const selectStyle = {
  background: 'rgba(12,8,3,0.8)',
  color: '#fbbf24',
  border: '1px solid rgba(251,191,36,0.3)',
  borderRadius: 6,
  padding: '3px 6px'
} as const

const optionLabelStyle = { display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78em', color: '#94a3b8' } as const

export function PeriodProfitCard(): JSX.Element {
  const [data, setData] = useState<PeriodProfitResponse | null>(null)
  const [cfg, setCfg] = useState({ weekStartDay: 1, dayStartHour: 0, monthStartDay: 1 })
  const [mode, setMode] = useState<Mode>('current')
  const [showOptions, setShowOptions] = useState(false)
  const [hovered, setHovered] = useState<PeriodKey | null>(null)

  const load = (): void => {
    void window.goblin.getPeriodProfit().then(setData)
  }

  useEffect(() => {
    void window.goblin.getSettings().then((s) =>
      setCfg({ weekStartDay: s.weekStartDay ?? 1, dayStartHour: s.dayStartHour ?? 0, monthStartDay: s.monthStartDay ?? 1 })
    )
    load()
    // Refresca cuando el watcher detecta que TSM reescribió el archivo, y cada minuto
    // (también para que el "día lógico" cambie solo al pasar la hora de inicio).
    const off = window.goblin.onActivity((e) => {
      if (/File stable/i.test(e.message ?? '')) load()
    })
    const timer = setInterval(load, 60_000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  async function change(patch: Partial<typeof cfg>): Promise<void> {
    setCfg((c) => ({ ...c, ...patch }))
    await window.goblin.updateSettings(patch)
    load()
  }

  const set = data?.[mode]
  const toggleBtn = (m: Mode, text: string): JSX.Element => (
    <button
      type="button"
      onClick={() => setMode(m)}
      style={{
        padding: '3px 10px',
        fontSize: '0.78em',
        fontWeight: 700,
        cursor: 'pointer',
        border: 'none',
        background: mode === m ? 'rgba(251,191,36,0.25)' : 'transparent',
        color: mode === m ? '#fbbf24' : '#94a3b8'
      }}
    >
      {text}
    </button>
  )

  return (
    <section
      className="glass-panel"
      style={{ padding: '14px 18px', background: 'linear-gradient(135deg,rgba(251,191,36,0.08),rgba(120,53,15,0.18))', border: '1px solid rgba(251,191,36,0.35)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
        <div style={labelStyle}>Profit by period · hover for realm details</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', borderRadius: 6, overflow: 'hidden', border: '1px solid rgba(251,191,36,0.3)' }}>
            {toggleBtn('current', 'Current')}
            {toggleBtn('previous', 'Previous')}
          </div>
          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            title="When do day / week / month start?"
            style={{
              padding: '3px 8px',
              fontSize: '0.78em',
              cursor: 'pointer',
              borderRadius: 6,
              border: '1px solid rgba(251,191,36,0.3)',
              background: showOptions ? 'rgba(251,191,36,0.25)' : 'transparent',
              color: '#fbbf24'
            }}
          >
            ⚙
          </button>
        </div>
      </div>

      {showOptions ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: 'rgba(12,8,3,0.55)' }}>
          <label style={optionLabelStyle}>
            Day starts at
            <select value={cfg.dayStartHour} onChange={(e) => void change({ dayStartHour: Number(e.target.value) })} style={selectStyle}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
              ))}
            </select>
          </label>
          <label style={optionLabelStyle}>
            Week starts on
            <select value={cfg.weekStartDay} onChange={(e) => void change({ weekStartDay: Number(e.target.value) })} style={selectStyle}>
              {DAY_NAMES.map((n, i) => (
                <option key={n} value={i}>{n}</option>
              ))}
            </select>
          </label>
          <label style={optionLabelStyle}>
            Month starts on day
            <select value={cfg.monthStartDay} onChange={(e) => void change({ monthStartDay: Number(e.target.value) })} style={selectStyle}>
              {Array.from({ length: 28 }, (_, i) => (
                <option key={i + 1} value={i + 1}>{i + 1}</option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      {data && !data.ok ? (
        <div style={{ color: '#f87171', fontSize: '0.88em' }}>{data.error ?? 'Could not compute period profit.'}</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
          {(['today', 'week', 'month'] as PeriodKey[]).map((key, idx) => {
            const stats = set?.stats[key]
            const range = set?.ranges[key]
            // Ancla el popover según la posición para que no se salga por los bordes.
            const anchor: CSSProperties =
              idx === 0 ? { left: 0 } : idx === 2 ? { right: 0 } : { left: '50%', transform: 'translateX(-50%)' }
            const profit = stats?.profitCopper ?? 0
            return (
              <div
                key={key}
                onMouseEnter={() => setHovered(key)}
                onMouseLeave={() => setHovered((h) => (h === key ? null : h))}
                style={{
                  position: 'relative',
                  padding: '10px 14px',
                  borderRadius: 10,
                  textAlign: 'center',
                  background: 'rgba(12,8,3,0.55)',
                  border: `1px solid ${hovered === key ? 'rgba(251,191,36,0.7)' : 'rgba(255,255,255,0.08)'}`,
                  cursor: 'default'
                }}
              >
                <div style={labelStyle}>
                  {PERIOD_LABEL[mode][key]}
                  <span style={{ marginLeft: 6, textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>
                    {range ? formatRange(range.fromTs, range.toTs, cfg.dayStartHour !== 0 && key === 'today') : ''}
                  </span>
                </div>
                <div style={{ fontSize: '1.15em', marginTop: 4, color: profit >= 0 ? '#4ade80' : '#f87171' }}>
                  {stats ? <CoinBadge copper={profit} /> : '…'}
                </div>
                <div style={{ fontSize: '0.72em', color: '#94a3b8', marginTop: 2 }}>
                  {stats ? `${stats.itemsSold} sold · ${stats.undercuts} undercut` : ''}
                </div>

                {hovered === key && stats ? (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      ...anchor,
                      paddingTop: 6,
                      zIndex: 1000
                    }}
                  >
                    <div
                      style={{
                        padding: '12px 14px',
                        borderRadius: 10,
                        background: 'rgb(15,10,5)',
                        border: '1px solid rgba(251,191,36,0.45)',
                        boxShadow: '0 12px 30px rgba(0,0,0,0.85)',
                        maxHeight: 320,
                        overflow: 'auto',
                        maxWidth: 'calc(100vw - 96px)'
                      }}
                    >
                      <div style={{ ...labelStyle, marginBottom: 6 }}>{PERIOD_LABEL[mode][key]} by realm</div>
                      <RealmBreakdown stats={stats} />
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
