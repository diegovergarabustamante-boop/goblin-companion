import { useEffect, useState, type CSSProperties, type JSX } from 'react'

import type { PeriodProfitResponse, PeriodStats } from '../../electron/main/local-pnl-parser'
import { CoinBadge } from './PnLSalesTable'

type PeriodKey = 'today' | 'week' | 'month'

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const PERIOD_LABEL: Record<PeriodKey, string> = { today: 'Today', week: 'This Week', month: 'This Month' }

const labelStyle = {
  fontSize: '0.75em',
  color: '#94a3b8',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  fontWeight: 600
} as const

function formatDay(ts?: number): string {
  if (!ts) return ''
  return new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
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

export function PeriodProfitCard(): JSX.Element {
  const [data, setData] = useState<PeriodProfitResponse | null>(null)
  const [weekStartDay, setWeekStartDay] = useState(1)
  const [hovered, setHovered] = useState<PeriodKey | null>(null)

  const load = (): void => {
    void window.goblin.getPeriodProfit().then(setData)
  }

  useEffect(() => {
    void window.goblin.getSettings().then((s) => setWeekStartDay(s.weekStartDay ?? 1))
    load()
  }, [])

  async function changeWeekStart(day: number): Promise<void> {
    setWeekStartDay(day)
    await window.goblin.updateSettings({ weekStartDay: day })
    load()
  }

  const startTs: Record<PeriodKey, number | undefined> = {
    today: data?.todayStartTs,
    week: data?.weekStartTs,
    month: data?.monthStartTs
  }

  return (
    <section
      className="glass-panel"
      style={{ padding: '14px 18px', background: 'linear-gradient(135deg,rgba(251,191,36,0.08),rgba(120,53,15,0.18))', border: '1px solid rgba(251,191,36,0.35)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
        <div style={labelStyle}>Profit by period · hover for realm details</div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78em', color: '#94a3b8' }}>
          Week starts on
          <select
            value={weekStartDay}
            onChange={(e) => void changeWeekStart(Number(e.target.value))}
            style={{ background: 'rgba(12,8,3,0.8)', color: '#fbbf24', border: '1px solid rgba(251,191,36,0.3)', borderRadius: 6, padding: '3px 6px' }}
          >
            {DAY_NAMES.map((n, i) => (
              <option key={n} value={i}>{n}</option>
            ))}
          </select>
        </label>
      </div>

      {data && !data.ok ? (
        <div style={{ color: '#f87171', fontSize: '0.88em' }}>{data.error ?? 'Could not compute period profit.'}</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
          {(['today', 'week', 'month'] as PeriodKey[]).map((key, idx) => {
            const stats = data?.[key]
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
                  {PERIOD_LABEL[key]}
                  <span style={{ marginLeft: 6, textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>
                    {key === 'today' ? '' : `since ${formatDay(startTs[key])}`}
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
                      <div style={{ ...labelStyle, marginBottom: 6 }}>{PERIOD_LABEL[key]} by realm</div>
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
