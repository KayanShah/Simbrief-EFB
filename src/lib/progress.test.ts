import fullFixture from '../api/__fixtures__/ofp.full.json'
import type { RawOfp } from '../types/simbrief.raw'
import { distanceNm, projectOnLeg } from './geo'
import { mapOfp } from './mapOfp'
import { routeProgress } from './progress'

const ofp = mapOfp(fullFixture as RawOfp)

describe('geo', () => {
  it('measures great circle distance in nm', () => {
    // EGLL -> VABB is about 3,900 nm
    expect(distanceNm(ofp.origin.position!, ofp.destination.position!)).toBeGreaterThan(3850)
    expect(distanceNm(ofp.origin.position!, ofp.destination.position!)).toBeLessThan(3950)
  })

  it('projects a point onto a leg with signed cross track', () => {
    const p = projectOnLeg({ lat: 0.1, lon: 1 }, { lat: 0, lon: 0 }, { lat: 0, lon: 2 })
    expect(p.alongNm).toBeCloseTo(60, 0)
    expect(p.crossNm).toBeCloseTo(-6, 0) // north of an eastbound leg = left
  })
})

describe('routeProgress', () => {
  it('finds the next fix for an aircraft sat on the route', () => {
    const spi = ofp.route.fixes.find((f) => f.ident === 'SPI')!
    const kok = ofp.route.fixes.find((f) => f.ident === 'KOK')!
    const mid = { lat: (spi.position.lat + kok.position.lat) / 2, lon: (spi.position.lon + kok.position.lon) / 2 }
    const p = routeProgress(ofp, mid, 450)!
    expect(p.nextFix).toBe('SPI')
    expect(Math.abs(p.crossTrackNm)).toBeLessThan(1)
    expect(p.plannedAltitudeFt).toBe(37000)
    expect(p.remainingNm).toBeGreaterThan(3000)
    expect(p.eteNextSec).toBeGreaterThan(0)
  })

  it('has no ETE when basically stopped', () => {
    expect(routeProgress(ofp, ofp.origin.position!, 0)?.eteDestSec).toBeNull()
  })
})
