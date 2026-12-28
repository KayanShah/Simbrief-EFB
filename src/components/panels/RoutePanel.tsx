import { Suspense, lazy, useMemo, useRef, useState } from 'react'
import type { VatsimLive } from '../../hooks/useVatsimLive'
import { PLACEHOLDER, formatNumber, formatUtcTime } from '../../lib/format'
import type { Navaid } from '../../lib/navaids'
import type { Procedure } from '../../lib/ukNavdata'
import { routeProgress } from '../../lib/progress'
import type { LatLon, Ofp } from '../../types/ofp'
import { NavaidSearch } from '../live/NavaidSearch'
import { VatsimLiveCard } from '../live/VatsimLiveCard'
import type { MapFocus } from '../ofp/RouteMap'
import { VerticalProfileTable } from '../ofp/VerticalProfileTable'
import { CopyRouteButton } from '../ofp/CopyRouteButton'
import { Card } from '../ui/Card'
import { DataList } from '../ui/DataList'

// dont pull leaflet until they actually open this tab
const RouteMap = lazy(() => import('../ofp/RouteMap'))

export interface NavaidPins {
  pinned: Navaid[]
  setPinned: (update: (prev: Navaid[]) => Navaid[]) => void
  procedures: Procedure[]
  setProcedures: (update: (prev: Procedure[]) => Procedure[]) => void
}

interface RoutePanelProps {
  ofp: Ofp | null
  live?: VatsimLive
  navaids?: NavaidPins
}

const NO_PINS: NavaidPins = { pinned: [], setPinned: () => {}, procedures: [], setProcedures: () => {} }

export function RoutePanel({ ofp, live, navaids = NO_PINS }: RoutePanelProps) {
  const routeTextRef = useRef<HTMLDivElement>(null)
  const route = ofp?.route
  const [focus, setFocus] = useState<MapFocus | null>(null)
  const [follow, setFollow] = useState(false)

  const routePoints = useMemo<LatLon[]>(
    () => (ofp ? [...(ofp.origin.position ? [ofp.origin.position] : []), ...ofp.route.fixes.map((f) => f.position)] : []),
    [ofp],
  )

  const liveState = live?.state
  const aircraft = liveState?.status === 'live' ? liveState.aircraft : null
  const trail = liveState?.status === 'live' ? liveState.trail : undefined

  const progress = useMemo(() => {
    if (!ofp || !aircraft) return null
    // work out the leg from the previous trail point first, then bias towards
    // it so crossing tracks dont send us backwards
    const prevPos = trail && trail.length > 1 ? trail[trail.length - 2] : undefined
    const prevLeg = prevPos ? (routeProgress(ofp, prevPos, aircraft.groundspeedKt)?.legIndex ?? null) : null
    return routeProgress(ofp, aircraft.position, aircraft.groundspeedKt, prevLeg)
  }, [ofp, aircraft, trail])

  function showNavaid(n: Navaid) {
    navaids.setPinned((prev) => (prev.some((p) => p.id === n.id) ? prev : [...prev, n]))
    setFollow(false)
    setFocus({ position: n.position, nonce: Date.now() })
  }

  function showProcedure(p: Procedure) {
    navaids.setProcedures((prev) => (prev.some((x) => x.id === p.id) ? prev : [...prev, p]))
    setFollow(false)
    const mid = p.points[Math.floor(p.points.length / 2)]
    if (mid) setFocus({ position: mid.position, nonce: Date.now() })
  }

  return (
    <>
      <div className="section-head">
        <h2>Route & navigation</h2>
        <span>{route ? `${route.fixes.length} WAYPOINTS` : 'ROUTE STRING'}</span>
      </div>

      <Card title="Route map" meta={ofp ? `${ofp.origin.icao} → ${ofp.destination.icao}` : PLACEHOLDER}>
        {ofp ? (
          <Suspense fallback={<div className="route-map" />}>
            <RouteMap
              ofp={ofp}
              navaids={navaids.pinned}
              procedures={navaids.procedures}
              focus={focus}
              aircraft={aircraft}
              trail={trail}
              follow={follow}
            />
          </Suspense>
        ) : (
          <div className="empty">Load an OFP to plot the route.</div>
        )}
      </Card>

      {ofp && live && (
        <VatsimLiveCard ofp={ofp} live={live} progress={progress} follow={follow} onFollowChange={setFollow} />
      )}

      {ofp && (
        <NavaidSearch
          ofp={ofp}
          pinnedProcedures={navaids.procedures}
          onShowProcedure={showProcedure}
          onRemoveProcedure={(id) => navaids.setProcedures((prev) => prev.filter((p) => p.id !== id))}
          routePoints={routePoints}
          pinned={navaids.pinned}
          onShow={showNavaid}
          onRemove={(id) => navaids.setPinned((prev) => prev.filter((p) => p.id !== id))}
        />
      )}

      {ofp && <VerticalProfileTable ofp={ofp} nextFixIndex={progress?.nextFixIndex ?? null} />}

      <Card
        className="margin-top"
        title="Filed route"
        meta={route ? `DISTANCE ${formatNumber(route.distanceNm)} NM` : 'DISTANCE —'}
      >
        <div className="route-string" ref={routeTextRef}>
          {route?.text || 'Load an OFP to display the filed route.'}
        </div>
        <div className="copy-row">
          <CopyRouteButton text={route?.text ?? ''} fallbackTarget={routeTextRef} />
        </div>
      </Card>

      <div className="content-grid margin-top">
        <Card title="Departure" meta={ofp?.origin.icao ?? '----'}>
          <DataList
            rows={[
              ['Airport', ofp?.origin.name || PLACEHOLDER],
              ['ICAO', ofp?.origin.icao ?? PLACEHOLDER],
              ['Runway', ofp?.origin.runway ?? PLACEHOLDER],
              ['SID', route?.sid ?? PLACEHOLDER],
              ['Scheduled off', formatUtcTime(ofp?.times.scheduledOut ?? null)],
            ]}
          />
        </Card>
        <Card title="Destination" meta={ofp?.destination.icao ?? '----'}>
          <DataList
            rows={[
              ['Airport', ofp?.destination.name || PLACEHOLDER],
              ['ICAO', ofp?.destination.icao ?? PLACEHOLDER],
              ['Runway', ofp?.destination.runway ?? PLACEHOLDER],
              ['STAR', route?.star ?? PLACEHOLDER],
              ['Scheduled on', formatUtcTime(ofp?.times.scheduledIn ?? null)],
              ['Alternate', ofp?.alternate ? `${ofp.alternate.icao} · ${ofp.alternate.name}` : PLACEHOLDER],
            ]}
          />
        </Card>
      </div>
    </>
  )
}
