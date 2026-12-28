import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useMemo, useRef } from 'react'
import { formatAltitude } from '../../lib/format'
import { routeGeometry, type LineKind } from '../../lib/geo'
import { verticalProfile, type ProfileRow } from '../../lib/profile'
import type { Procedure } from '../../lib/ukNavdata'
import type { LiveAircraft } from '../../api/vatsim'
import { formatNavaidFrequency, type Navaid } from '../../lib/navaids'
import type { LatLon, Ofp, RouteFix } from '../../types/ofp'

// dark grey canvas so it matches the rest of the page
// CARTO wanted an api key now so this is the free esri one
const ESRI_CANVAS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas'
const BASE_TILES = `${ESRI_CANVAS}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`
const LABEL_TILES = `${ESRI_CANVAS}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`
const TILE_ATTRIBUTION = 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors'
const MAX_ZOOM = 16

// Magenta for the active route, like a nav display.
const LINE_COLORS: Record<LineKind, string> = {
  sid: '#0a8ea3',
  enroute: '#b04bc9',
  star: '#d98a00',
  alternate: '#7d8b98', // dashed
}

const toLeaflet = ({ lat, lon }: LatLon): L.LatLngTuple => [lat, lon]

// textContent rather than an HTML string, so API data can't inject markup.
function tooltip(...lines: string[]): HTMLElement {
  const el = document.createElement('div')
  lines.forEach((text, i) => {
    const line = document.createElement('div')
    line.textContent = text
    if (i === 0) line.style.fontWeight = '700'
    el.append(line)
  })
  return el
}

function fixTooltip(fix: RouteFix, row: ProfileRow | undefined): HTMLElement {
  const label = fix.kind === 'pseudo' ? `${fix.ident} (computed)` : fix.ident
  const via = fix.via && fix.via !== 'DCT' ? `via ${fix.via}` : 'direct'
  const alt = formatAltitude(row?.altitudeFt ?? fix.altitudeFt, row?.transitionFt)
  const vs =
    row && row.vsFpm !== null && row.phase !== 'level'
      ? ` · ${row.vsFpm > 0 ? '+' : '−'}${Math.abs(row.vsFpm).toLocaleString('en-US')} fpm`
      : ''
  return tooltip(label, `${via} · ${alt}${vs}`)
}

const NAVAID_COLOR = '#3dba7a'
const AIRCRAFT_COLOR = '#f0c56e'

function aircraftIcon(headingDeg: number): L.DivIcon {
  // svg points north, css rotate does the heading
  return L.divIcon({
    className: 'aircraft-icon',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<svg viewBox="0 0 24 24" width="28" height="28" style="transform:rotate(${Math.round(headingDeg)}deg)"><path fill="${AIRCRAFT_COLOR}" stroke="#0e151d" stroke-width="1" d="M12 1.5c.8 0 1.4.9 1.4 2v6.2l8.1 4.6v2.1l-8.1-2.5v5.3l2.4 1.8v1.7L12 21.5l-3.8 1.2V21l2.4-1.8v-5.3l-8.1 2.5v-2.1l8.1-4.6V3.5c0-1.1.6-2 1.4-2z"/></svg>`,
  })
}

export interface MapFocus {
  position: LatLon
  /** bump this to re-centre on the same point */
  nonce: number
}

interface RouteMapProps {
  ofp: Ofp
  navaids?: readonly Navaid[]
  procedures?: readonly Procedure[]
  focus?: MapFocus | null
  aircraft?: LiveAircraft | null
  trail?: readonly LatLon[]
  follow?: boolean
}

export default function RouteMap({ ofp, navaids = [], procedures = [], focus = null, aircraft = null, trail = [], follow = false }: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const routeLayerRef = useRef<L.LayerGroup | null>(null)
  const navaidLayerRef = useRef<L.LayerGroup | null>(null)
  const procLayerRef = useRef<L.LayerGroup | null>(null)
  const liveLayerRef = useRef<L.LayerGroup | null>(null)
  const aircraftMarkerRef = useRef<L.Marker | null>(null)
  const trailLineRef = useRef<L.Polyline | null>(null)
  const geometry = useMemo(() => routeGeometry(ofp), [ofp])
  const profileRows = useMemo(() => new Map(verticalProfile(ofp).map((r) => [r.index, r])), [ofp])

  // Create the map once. Recreating it on every new OFP would reload the
  // tiles, and removing a map mid zoom-animation makes Leaflet throw.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    // whole zoom only, fractional zoom leaves seams between tiles
    const map = L.map(container, { maxZoom: MAX_ZOOM })
    L.tileLayer(BASE_TILES, { attribution: TILE_ATTRIBUTION, maxZoom: MAX_ZOOM }).addTo(map)
    L.tileLayer(LABEL_TILES, { maxZoom: MAX_ZOOM }).addTo(map)
    mapRef.current = map
    routeLayerRef.current = L.layerGroup().addTo(map)
    procLayerRef.current = L.layerGroup().addTo(map)
    navaidLayerRef.current = L.layerGroup().addTo(map)
    liveLayerRef.current = L.layerGroup().addTo(map)

    return () => {
      map.stop()
      map.remove()
      mapRef.current = null
      routeLayerRef.current = null
      navaidLayerRef.current = null
      procLayerRef.current = null
      liveLayerRef.current = null
      aircraftMarkerRef.current = null
      trailLineRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const layer = routeLayerRef.current
    if (!map || !layer || geometry.bounds.length === 0) return

    layer.clearLayers()

    for (const line of geometry.lines) {
      L.polyline(line.points.map(toLeaflet), {
        color: LINE_COLORS[line.kind],
        weight: line.kind === 'alternate' ? 2 : 3,
        dashArray: line.kind === 'alternate' ? '6 6' : undefined,
      }).addTo(layer)
    }

    // Airports get their own larger markers below.
    // the visible dot is tiny, so each fix gets a separate invisible 9px
    // target on top. stops the hover grabbing the neighbour in tight SIDs.
    geometry.fixes.forEach((fix, i) => {
      if (fix.kind === 'airport') return
      L.circleMarker(toLeaflet(fix.position), {
        radius: fix.kind === 'pseudo' ? 4 : 3,
        color: fix.kind === 'pseudo' ? '#1d2a36' : LINE_COLORS[fix.segment],
        fillColor: '#1a2430',
        fillOpacity: 1,
        weight: 2,
        interactive: false,
      }).addTo(layer)
      L.circleMarker(toLeaflet(fix.position), { radius: 9, stroke: false, fillOpacity: 0 })
        .bindTooltip(fixTooltip(fix, profileRows.get(i)), { className: 'efb-tooltip', direction: 'top' })
        .addTo(layer)
    })

    const airports: [LatLon | null, string, string][] = [
      [geometry.origin, ofp.origin.icao, LINE_COLORS.sid],
      [geometry.destination, ofp.destination.icao, LINE_COLORS.star],
      [geometry.alternate, ofp.alternate?.icao ?? '', LINE_COLORS.alternate],
    ]
    for (const [position, icao, color] of airports) {
      if (!position || !icao) continue
      L.circleMarker(toLeaflet(position), { radius: 6, color: '#0e151d', fillColor: color, fillOpacity: 1, weight: 2 })
        // 'auto' puts the label on the side facing the map centre, so labels
        // near the edge don't get cut off.
        .bindTooltip(tooltip(icao), {
          permanent: true,
          className: 'efb-tooltip efb-tooltip--airport',
          direction: 'auto',
        })
        .addTo(layer)
    }

    map.fitBounds(L.latLngBounds(geometry.bounds.map(toLeaflet)), { padding: [36, 36], animate: false })
  }, [geometry, profileRows, ofp.origin.icao, ofp.destination.icao, ofp.alternate?.icao])

  // pinned navaids from the search
  useEffect(() => {
    const layer = navaidLayerRef.current
    if (!layer) return
    layer.clearLayers()
    for (const n of navaids) {
      // square-ish marker so they dont look like route fixes
      L.circleMarker(toLeaflet(n.position), { radius: 6, color: NAVAID_COLOR, fillColor: '#0e151d', fillOpacity: 1, weight: 3 })
        .bindTooltip(tooltip(`${n.ident} ${n.type}`, n.name, formatNavaidFrequency(n)), {
          permanent: true,
          className: 'efb-tooltip efb-tooltip--navaid',
          direction: 'right',
          offset: [8, 0],
        })
        .addTo(layer)
    }
  }, [navaids])

  // SIDs/STARs from the UK sector file, on top of the route
  useEffect(() => {
    const layer = procLayerRef.current
    if (!layer) return
    layer.clearLayers()
    for (const p of procedures) {
      const color = p.type === 'SID' ? LINE_COLORS.sid : LINE_COLORS.star
      L.polyline(
        p.points.map((x) => toLeaflet(x.position)),
        { color, weight: 2, dashArray: '8 4', opacity: 0.9 },
      )
        .bindTooltip(tooltip(`${p.type} ${p.name}`, `${p.airport} RWY ${p.runways.join('/')}`), { className: 'efb-tooltip', sticky: true })
        .addTo(layer)
      for (const x of p.points) {
        L.circleMarker(toLeaflet(x.position), { radius: 3, color, fillColor: '#0e151d', fillOpacity: 1, weight: 2 })
          .bindTooltip(tooltip(x.ident, `${p.type} ${p.name}`), { className: 'efb-tooltip', direction: 'top' })
          .addTo(layer)
      }
    }
  }, [procedures])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !focus) return
    map.setView(toLeaflet(focus.position), Math.max(map.getZoom(), 8), { animate: true })
  }, [focus])

  // live aircraft. update the marker in place so the map doesnt flicker every poll
  useEffect(() => {
    const map = mapRef.current
    const layer = liveLayerRef.current
    if (!map || !layer) return
    if (!aircraft) {
      layer.clearLayers()
      aircraftMarkerRef.current = null
      trailLineRef.current = null
      return
    }
    const pos = toLeaflet(aircraft.position)
    const label = tooltip(aircraft.callsign, `${formatAltitude(aircraft.altitudeFt)} · ${aircraft.groundspeedKt} kt`)

    if (!trailLineRef.current) {
      trailLineRef.current = L.polyline([], { color: AIRCRAFT_COLOR, weight: 2, opacity: 0.7, dashArray: '2 5' }).addTo(layer)
    }
    trailLineRef.current.setLatLngs(trail.map(toLeaflet))

    if (!aircraftMarkerRef.current) {
      aircraftMarkerRef.current = L.marker(pos, { icon: aircraftIcon(aircraft.headingDeg), zIndexOffset: 1000, keyboard: false })
        .bindTooltip(label, { className: 'efb-tooltip', direction: 'top', offset: [0, -12] })
        .addTo(layer)
    } else {
      aircraftMarkerRef.current.setLatLng(pos).setIcon(aircraftIcon(aircraft.headingDeg)).setTooltipContent(label)
    }

    if (follow) map.panTo(pos, { animate: true })
  }, [aircraft, trail, follow])

  return (
    <figure className="route-figure">
      <div
        ref={containerRef}
        className="route-map"
        role="img"
        aria-label={`Route map from ${ofp.origin.icao} to ${ofp.destination.icao}, ${ofp.route.fixes.length} waypoints`}
      />
      <figcaption className="map-legend">
        {ofp.route.sid && <Legend kind="sid" label={`SID ${ofp.route.sid}`} />}
        <Legend kind="enroute" label="En route" />
        {ofp.route.star && <Legend kind="star" label={`STAR ${ofp.route.star}`} />}
        {ofp.alternate && <Legend kind="alternate" label={`Alternate ${ofp.alternate.icao}`} dashed />}
        {navaids.length > 0 && <Dot color={NAVAID_COLOR} label="Navaid" />}
        {aircraft && <Dot color={AIRCRAFT_COLOR} label={`Live ${aircraft.callsign}`} />}
      </figcaption>
    </figure>
  )
}

function Legend({ kind, label, dashed = false }: { kind: LineKind; label: string; dashed?: boolean }) {
  return (
    <span>
      <i aria-hidden="true" style={{ borderColor: LINE_COLORS[kind], borderTopStyle: dashed ? 'dashed' : 'solid' }} />
      {label}
    </span>
  )
}

function Dot({ color, label }: { color: string; label: string }) {
  return (
    <span>
      <b className="legend-dot" aria-hidden="true" style={{ background: color }} />
      {label}
    </span>
  )
}
