import { useId, useMemo, useState } from 'react'
import { formatNumber } from '../../lib/format'
import { formatNavaidFrequency, loadNavaids, searchNavaids, type Navaid } from '../../lib/navaids'
import { findProcedure, loadUkNavdata, mergeNavaids, searchProcedures, type Procedure } from '../../lib/ukNavdata'
import type { LatLon, Ofp } from '../../types/ofp'
import { Card } from '../ui/Card'

interface Props {
  ofp: Ofp
  routePoints: readonly LatLon[]
  pinned: readonly Navaid[]
  onShow: (navaid: Navaid) => void
  onRemove: (id: string) => void
  pinnedProcedures: readonly Procedure[]
  onShowProcedure: (procedure: Procedure) => void
  onRemoveProcedure: (id: string) => void
}

type LoadState =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; navaids: Navaid[]; procedures: Procedure[]; partial: boolean }
  | { status: 'error' }

// both sources load together. if one fails we still use the other
async function loadAll(): Promise<Extract<LoadState, { status: 'ready' }>> {
  const [world, uk] = await Promise.allSettled([loadNavaids(), loadUkNavdata()])
  if (world.status === 'rejected' && uk.status === 'rejected') throw world.reason
  const worldList = world.status === 'fulfilled' ? world.value : []
  const ukData = uk.status === 'fulfilled' ? uk.value : null
  return {
    status: 'ready',
    navaids: ukData ? mergeNavaids(worldList, ukData.navaids) : worldList,
    procedures: ukData?.procedures ?? [],
    partial: world.status === 'rejected' || uk.status === 'rejected',
  }
}

export function NavaidSearch({
  ofp,
  routePoints,
  pinned,
  onShow,
  onRemove,
  pinnedProcedures,
  onShowProcedure,
  onRemoveProcedure,
}: Props) {
  const [query, setQuery] = useState('')
  const [data, setData] = useState<LoadState>({ status: 'idle' })
  const inputId = useId()

  // only download the csv once they start typing
  function ensureLoaded() {
    if (data.status === 'loading' || data.status === 'ready') return
    setData({ status: 'loading' })
    loadAll()
      .then(setData)
      .catch(() => setData({ status: 'error' }))
  }

  const results = useMemo(
    () => (data.status === 'ready' ? searchNavaids(data.navaids, query, routePoints) : []),
    [data, query, routePoints],
  )
  const procResults = useMemo(
    () => (data.status === 'ready' ? searchProcedures(data.procedures, query) : []),
    [data, query],
  )
  const filed = useMemo(() => {
    if (data.status !== 'ready') return []
    return [
      findProcedure(data.procedures, 'SID', ofp.origin.icao, ofp.route.sid, ofp.origin.runway),
      findProcedure(data.procedures, 'STAR', ofp.destination.icao, ofp.route.star, ofp.destination.runway),
    ].filter((p): p is Procedure => p !== null)
  }, [data, ofp])

  return (
    <Card className="margin-top" title="Navaid, fix & procedure search" meta="OURAIRPORTS + VATSIM UK">
      <div className="navaid-search">
        <label className="form-hint" htmlFor={inputId}>
          Ident, name or procedure, e.g. DET, KONAN, Lambourne, BPK7F or EGLL
        </label>
        <input
          id={inputId}
          className="id-input navaid-input"
          autoComplete="off"
          spellCheck={false}
          placeholder="Search VOR / NDB / fix / SID / STAR"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            if (e.target.value.trim() !== '') ensureLoaded()
          }}
        />

        {data.status === 'idle' && (
          <button type="button" className="link-btn align-start" onClick={ensureLoaded}>
            Check UK data for the filed SID/STAR
          </button>
        )}
        {data.status === 'loading' && <div className="form-hint">Loading navaid database…</div>}
        {data.status === 'ready' && data.partial && (
          <div className="form-hint">One data source didn't load, results may be missing some points.</div>
        )}
        {filed.length > 0 && (
          <div className="navaid-pinned">
            <span className="form-hint">Filed:</span>
            {filed.map((p) => (
              <button key={p.id} type="button" className="chip-btn" onClick={() => onShowProcedure(p)}>
                {p.type} {p.name}
              </button>
            ))}
          </div>
        )}
        {data.status === 'error' && (
          <div className="form-error" role="alert">
            Couldn't load the navaid database.{' '}
            <button type="button" className="link-btn" onClick={ensureLoaded}>
              Retry
            </button>
          </div>
        )}
        {procResults.length > 0 && (
          <ul className="navaid-results">
            {procResults.map((p) => (
              <li key={p.id}>
                <div>
                  <strong>{p.name}</strong> <span className="navaid-type">{p.type}</span>
                  <div className="navaid-sub">
                    {p.airport} · RWY {p.runways.join('/')} · {p.points.map((x) => x.ident).join(' ')}
                  </div>
                </div>
                <button type="button" className="chip-btn" onClick={() => onShowProcedure(p)}>
                  {pinnedProcedures.some((x) => x.id === p.id) ? 'Go to' : 'Show on map'}
                </button>
              </li>
            ))}
          </ul>
        )}

        {data.status === 'ready' && query.trim() !== '' && results.length === 0 && procResults.length === 0 && (
          <div className="form-hint">No navaids match “{query.trim()}”.</div>
        )}

        {results.length > 0 && (
          <ul className="navaid-results">
            {results.map(({ navaid, distanceNm }) => {
              const isPinned = pinned.some((p) => p.id === navaid.id)
              return (
                <li key={navaid.id}>
                  <div>
                    <strong>{navaid.ident}</strong> <span className="navaid-type">{navaid.type}</span>
                    <div className="navaid-sub">
                      {navaid.name} · {navaid.country} · {formatNavaidFrequency(navaid)}
                      {distanceNm !== null && ` · ${formatNumber(distanceNm)} nm from route`}
                    </div>
                  </div>
                  <button type="button" className="chip-btn" onClick={() => onShow(navaid)}>
                    {isPinned ? 'Go to' : 'Show on map'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {pinnedProcedures.length > 0 && (
          <div className="navaid-pinned">
            <span className="form-hint">Procedures on map:</span>
            {pinnedProcedures.map((p) => (
              <span key={p.id} className="pin-chip pin-chip--proc">
                <button type="button" className="link-btn" onClick={() => onShowProcedure(p)}>
                  {p.name} {p.runways.join('/')}
                </button>
                <button type="button" className="pin-x" aria-label={`Remove ${p.name} from map`} onClick={() => onRemoveProcedure(p.id)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {pinned.length > 0 && (
          <div className="navaid-pinned">
            <span className="form-hint">On map:</span>
            {pinned.map((n) => (
              <span key={n.id} className="pin-chip">
                <button type="button" className="link-btn" onClick={() => onShow(n)}>
                  {n.ident}
                </button>
                <button type="button" className="pin-x" aria-label={`Remove ${n.ident} from map`} onClick={() => onRemove(n.id)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </Card>
  )
}
