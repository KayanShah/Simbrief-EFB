import type { Ofp, RouteFix } from '../types/ofp'
import { distanceNm } from './geo'

export type ProfilePhase = 'climb' | 'level' | 'descent'

export interface ProfileRow {
  index: number // into ofp.route.fixes, -1 for the origin row
  ident: string
  kind: RouteFix['kind']
  via: string | null
  altitudeFt: number
  /** + climbing, - descending, vs the previous row */
  altChangeFt: number
  legNm: number
  cumulativeNm: number
  legSec: number | null
  /** average V/S needed over the leg into this fix, ft/min */
  vsFpm: number | null
  /** true when the leg time was worked out by us, not given by SimBrief */
  vsEstimated: boolean
  phase: ProfilePhase
  /** transition to use when showing this altitude as ft or FL */
  transitionFt: number
  iasKt: number | null
  mach: number | null
}

const DEFAULT_TRANSITION_FT = 18_000

// origin transition altitude until we start coming down, then the
// destinations transition level. TOD (or the first descending fix) is the switch.
export function fixTransitions(ofp: Ofp): number[] {
  const climbTa = ofp.origin.transitionAltFt ?? DEFAULT_TRANSITION_FT
  const descentTl = ofp.destination.transitionLevelFt ?? ofp.destination.transitionAltFt ?? DEFAULT_TRANSITION_FT
  const fixes = ofp.route.fixes
  let switchAt = fixes.findIndex((f) => f.ident === 'TOD' && f.kind === 'pseudo')
  if (switchAt < 0) {
    const top = Math.max(0, ...fixes.map((f) => f.altitudeFt))
    const topIndex = fixes.findLastIndex((f) => f.altitudeFt === top)
    switchAt = topIndex < 0 ? fixes.length : topIndex
  }
  return fixes.map((_, i) => (i <= switchAt ? climbTa : descentTl))
}

// anything under this is basically level, avoids showing +12 fpm noise
const LEVEL_TOLERANCE_FT = 50

// filed altitude at each fix plus the average vertical speed over each leg.
// simbrief gives time_leg on real plans, if its missing we fall back to the
// legs own groundspeed, then the plan average speed (marked as an estimate).
export function verticalProfile(ofp: Ofp): ProfileRow[] {
  const fixes = ofp.route.fixes
  if (fixes.length === 0) return []

  const avgGs =
    ofp.times.enrouteSec > 0 && ofp.route.distanceNm > 0 ? ofp.route.distanceNm / (ofp.times.enrouteSec / 3600) : null

  const transitions = fixTransitions(ofp)
  const rows: ProfileRow[] = []
  let prevAlt = ofp.origin.elevationFt ?? 0
  let prevPos = ofp.origin.position
  let cumulative = 0

  if (prevPos) {
    rows.push({
      index: -1,
      ident: ofp.origin.icao,
      kind: 'airport',
      via: null,
      altitudeFt: prevAlt,
      altChangeFt: 0,
      legNm: 0,
      cumulativeNm: 0,
      legSec: null,
      vsFpm: null,
      vsEstimated: false,
      phase: 'level',
      transitionFt: ofp.origin.transitionAltFt ?? DEFAULT_TRANSITION_FT,
      iasKt: null,
      mach: null,
    })
  }

  fixes.forEach((fix, index) => {
    // the last fix is the destination, simbrief puts 0 or elevation there
    const isDestination = index === fixes.length - 1 && fix.ident === ofp.destination.icao
    const altitudeFt = isDestination && ofp.destination.elevationFt !== null ? ofp.destination.elevationFt : fix.altitudeFt

    const legNm = fix.legDistanceNm ?? (prevPos ? distanceNm(prevPos, fix.position) : 0)
    cumulative += legNm

    let legSec = fix.legTimeSec
    let estimated = false
    if (legSec === null && legNm > 0) {
      const gs = fix.groundspeedKt ?? avgGs
      if (gs) {
        legSec = (legNm / gs) * 3600
        estimated = true
      }
    }

    const altChangeFt = altitudeFt - prevAlt
    const vsFpm = legSec && legSec > 0 ? Math.round(altChangeFt / (legSec / 60)) : null
    const phase: ProfilePhase =
      altChangeFt > LEVEL_TOLERANCE_FT ? 'climb' : altChangeFt < -LEVEL_TOLERANCE_FT ? 'descent' : 'level'

    rows.push({
      index,
      ident: fix.ident,
      kind: fix.kind,
      via: fix.via,
      altitudeFt,
      altChangeFt,
      legNm,
      cumulativeNm: cumulative,
      legSec,
      vsFpm: phase === 'level' ? 0 : vsFpm,
      vsEstimated: estimated,
      phase,
      transitionFt: transitions[index] ?? DEFAULT_TRANSITION_FT,
      iasKt: fix.iasKt,
      mach: fix.mach,
    })

    prevAlt = altitudeFt
    prevPos = fix.position
  })

  return rows
}
