import type { LatLon, Ofp } from '../types/ofp'
import { distanceNm, projectOnLeg } from './geo'

export interface RouteProgress {
  /** index into ofp.route.fixes of the next fix ahead */
  nextFixIndex: number
  nextFix: string
  distToNextNm: number
  flownNm: number
  remainingNm: number
  /** + right of track */
  crossTrackNm: number
  /** filed altitude for where the aircraft is right now, interpolated */
  plannedAltitudeFt: number
  /** seconds, from current groundspeed. null when too slow to mean anything */
  eteNextSec: number | null
  eteDestSec: number | null
}

const MIN_GS_FOR_ETE = 40

// works out where along the filed route the aircraft is. picks the leg with
// the smallest off-track distance, ties go to the leg after the last one we
// matched so crossing tracks dont make it jump backwards.
export function routeProgress(
  ofp: Ofp,
  position: LatLon,
  groundspeedKt: number,
  previousLeg: number | null = null,
): (RouteProgress & { legIndex: number }) | null {
  const fixes = ofp.route.fixes
  if (fixes.length === 0) return null

  const start = ofp.origin.position
  const points: LatLon[] = [...(start ? [start] : []), ...fixes.map((f) => f.position)]
  const alts: number[] = [...(start ? [ofp.origin.elevationFt ?? 0] : []), ...fixes.map((f) => f.altitudeFt)]
  const offset = start ? 1 : 0 // points[i] = fixes[i - offset]
  if (points.length < 2) return null

  const legLengths: number[] = []
  for (let i = 0; i + 1 < points.length; i++) legLengths.push(distanceNm(points[i]!, points[i + 1]!))
  const total = legLengths.reduce((a, b) => a + b, 0)

  let best = -1
  let bestOff = Infinity
  let bestProj = { alongNm: 0, crossNm: 0, offNm: Infinity }
  for (let i = 0; i < legLengths.length; i++) {
    const proj = projectOnLeg(position, points[i]!, points[i + 1]!)
    // 2nm slack so a near tie keeps us on (or after) the leg we were on
    const bias = previousLeg !== null && i < previousLeg ? 2 : 0
    if (proj.offNm + bias < bestOff) {
      bestOff = proj.offNm + bias
      best = i
      bestProj = proj
    }
  }
  if (best < 0) return null

  const before = legLengths.slice(0, best).reduce((a, b) => a + b, 0)
  const flownNm = before + bestProj.alongNm
  const legNm = legLengths[best]!
  const distToNextNm = Math.max(0, legNm - bestProj.alongNm)

  const t = legNm > 0 ? bestProj.alongNm / legNm : 1
  const plannedAltitudeFt = Math.round(alts[best]! + (alts[best + 1]! - alts[best]!) * t)

  const nextFixIndex = Math.min(fixes.length - 1, best + 1 - offset)
  const remainingNm = Math.max(0, total - flownNm)
  const ete = (nm: number) => (groundspeedKt >= MIN_GS_FOR_ETE ? (nm / groundspeedKt) * 3600 : null)

  return {
    legIndex: best,
    nextFixIndex,
    nextFix: fixes[nextFixIndex]!.ident,
    distToNextNm,
    flownNm,
    remainingNm,
    crossTrackNm: bestProj.crossNm,
    plannedAltitudeFt,
    eteNextSec: ete(distToNextNm),
    eteDestSec: ete(remainingNm),
  }
}
