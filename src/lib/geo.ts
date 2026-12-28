import type { LatLon, Ofp, RouteFix, RouteSegment } from '../types/ofp'

// unwrap longs if we cross 180 or the pacific route draws the long way round
export function unwrapLongitudes(points: LatLon[]): LatLon[] {
  const result: LatLon[] = []
  for (const point of points) {
    const previous = result.at(-1)
    let lon = point.lon
    if (previous) {
      while (lon - previous.lon > 180) lon -= 360
      while (lon - previous.lon < -180) lon += 360
    }
    result.push({ lat: point.lat, lon })
  }
  return result
}

export type LineKind = RouteSegment | 'alternate'

export interface RouteLine {
  kind: LineKind
  points: LatLon[]
}

export interface RouteGeometry {
  origin: LatLon | null
  destination: LatLon | null
  alternate: LatLon | null
  fixes: RouteFix[]
  lines: RouteLine[]
  bounds: LatLon[]
}

function withPositions(fixes: RouteFix[], points: LatLon[], offset: number): RouteFix[] {
  return fixes.map((fix, i) => ({ ...fix, position: points[i + offset] ?? fix.position }))
}

// navlog starts at the first SID fix so we stick origin on the front
// and squash consecutive legs of the same colour into one polyline
export function routeGeometry(ofp: Ofp): RouteGeometry {
  const start = ofp.origin.position
  const startPoints = start ? [start] : []
  const fixesIn = ofp.route.fixes

  // No navlog: fall back to a direct line between the airports.
  if (fixesIn.length === 0) {
    const end = ofp.destination.position
    const points = unwrapLongitudes([...startPoints, ...(end ? [end] : [])])
    return {
      origin: start ? (points[0] ?? null) : null,
      destination: points.at(-1) ?? null,
      alternate: ofp.alternate?.position ?? null,
      fixes: [],
      lines: points.length === 2 ? [{ kind: 'enroute', points }] : [],
      bounds: points,
    }
  }

  const mainPoints = unwrapLongitudes([...startPoints, ...fixesIn.map((f) => f.position)])
  const fixes = withPositions(fixesIn, mainPoints, startPoints.length)

  const lines: RouteLine[] = []
  let previous: LatLon | undefined = start ? mainPoints[0] : undefined
  for (const fix of fixes) {
    const current = lines.at(-1)
    if (current && current.kind === fix.segment) {
      current.points.push(fix.position)
    } else {
      lines.push({ kind: fix.segment, points: previous ? [previous, fix.position] : [fix.position] })
    }
    previous = fix.position
  }

  const lastFix = fixes.at(-1)
  const destination =
    lastFix?.ident === ofp.destination.icao ? lastFix.position : (ofp.destination.position ?? null)

  // The alternate route starts at the destination.
  let alternate: LatLon | null = null
  if (ofp.route.alternateFixes.length > 0 && destination) {
    const altPoints = unwrapLongitudes([destination, ...ofp.route.alternateFixes.map((f) => f.position)])
    lines.push({ kind: 'alternate', points: altPoints })
    alternate = altPoints.at(-1) ?? null
  } else if (ofp.alternate?.position && destination) {
    alternate = unwrapLongitudes([destination, ofp.alternate.position])[1] ?? null
  }

  return {
    origin: start ? (mainPoints[0] ?? null) : null,
    destination,
    alternate,
    fixes,
    lines,
    bounds: lines.flatMap((line) => line.points),
  }
}

// ---- great circle bits, all in nm ----

const EARTH_RADIUS_NM = 3440.065
const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

function angularDistance(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function distanceNm(a: LatLon, b: LatLon): number {
  return angularDistance(a, b) * EARTH_RADIUS_NM
}

/** True bearing a -> b, 0-360. */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const φ1 = rad(a.lat)
  const φ2 = rad(b.lat)
  const Δλ = rad(b.lon - a.lon)
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return (deg(Math.atan2(y, x)) + 360) % 360
}

export interface LegProjection {
  /** Distance along the leg from its start, clamped to the leg. */
  alongNm: number
  /** Signed, + is right of track. */
  crossNm: number
  /** Shortest distance from the point to the leg itself. */
  offNm: number
}

// project a point onto the great circle leg start -> end
export function projectOnLeg(point: LatLon, start: LatLon, end: LatLon): LegProjection {
  const legNm = distanceNm(start, end)
  const d13 = angularDistance(start, point)
  if (legNm < 0.01) {
    const off = d13 * EARTH_RADIUS_NM
    return { alongNm: 0, crossNm: 0, offNm: off }
  }
  const θ13 = rad(bearingDeg(start, point))
  const θ12 = rad(bearingDeg(start, end))
  const xt = Math.asin(Math.sin(d13) * Math.sin(θ13 - θ12))
  const cosXt = Math.cos(xt)
  let at = cosXt === 0 ? 0 : Math.acos(Math.max(-1, Math.min(1, Math.cos(d13) / cosXt)))
  if (Math.cos(θ13 - θ12) < 0) at = -at

  const crossNm = xt * EARTH_RADIUS_NM
  const alongRaw = at * EARTH_RADIUS_NM

  if (alongRaw < 0) return { alongNm: 0, crossNm, offNm: d13 * EARTH_RADIUS_NM }
  if (alongRaw > legNm) return { alongNm: legNm, crossNm, offNm: distanceNm(point, end) }
  return { alongNm: alongRaw, crossNm, offNm: Math.abs(crossNm) }
}
