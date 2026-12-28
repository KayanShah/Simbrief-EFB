import { useMemo } from 'react'
import { formatAltitude, formatNumber, PLACEHOLDER } from '../../lib/format'
import { verticalProfile } from '../../lib/profile'
import type { Ofp } from '../../types/ofp'
import { Card } from '../ui/Card'

function formatVs(fpm: number | null, estimated: boolean): string {
  if (fpm === null) return PLACEHOLDER
  if (fpm === 0) return '0'
  const sign = fpm > 0 ? '+' : '−'
  return `${estimated ? '≈' : ''}${sign}${formatNumber(Math.abs(fpm))}`
}

function formatChange(ft: number): string {
  if (Math.abs(ft) < 1) return '0'
  return `${ft > 0 ? '+' : '−'}${formatNumber(Math.abs(ft))}`
}

function formatLegTime(sec: number | null): string {
  if (sec === null) return PLACEHOLDER
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

interface Props {
  ofp: Ofp
  /** index into ofp.route.fixes of the next fix when tracking live */
  nextFixIndex?: number | null
}

export function VerticalProfileTable({ ofp, nextFixIndex = null }: Props) {
  const rows = useMemo(() => verticalProfile(ofp), [ofp])
  const anyEstimated = rows.some((r) => r.vsEstimated)

  return (
    <Card
      className="margin-top"
      title="Vertical profile"
      meta={anyEstimated ? '≈ ESTIMATED FROM DISTANCE' : 'FILED ALTITUDES · AVG V/S PER LEG'}
      padded={false}
    >
      <div className="table-wrap profile-wrap">
        <table className="profile-table">
          <thead>
            <tr>
              <th>Fix</th>
              <th>Via</th>
              <th className="num">Altitude</th>
              <th className="num">Δ Alt (ft)</th>
              <th className="num">V/S (fpm)</th>
              <th className="num">Leg nm</th>
              <th className="num">Leg time</th>
              <th className="num">Total nm</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const passed = nextFixIndex !== null && row.index < nextFixIndex
              const isNext = nextFixIndex !== null && row.index === nextFixIndex
              const cls = [passed && 'is-passed', isNext && 'is-next'].filter(Boolean).join(' ') || undefined
              return (
                <tr key={`${row.index}-${row.ident}`} className={cls} aria-current={isNext ? 'step' : undefined}>
                  <td>
                    {row.ident}
                    {row.kind === 'pseudo' && <span className="fix-tag">calc</span>}
                  </td>
                  <td>{row.via && row.via !== 'DCT' ? row.via : row.index === -1 ? 'DEP' : 'DCT'}</td>
                  <td className="num">{formatAltitude(row.altitudeFt, row.transitionFt)}</td>
                  <td className={`num phase-${row.phase}`}>{row.index === -1 ? PLACEHOLDER : formatChange(row.altChangeFt)}</td>
                  <td className={`num phase-${row.phase}`}>{row.index === -1 ? PLACEHOLDER : formatVs(row.vsFpm, row.vsEstimated)}</td>
                  <td className="num">{row.index === -1 ? PLACEHOLDER : formatNumber(row.legNm)}</td>
                  <td className="num">{formatLegTime(row.legSec)}</td>
                  <td className="num">{formatNumber(row.cumulativeNm)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
