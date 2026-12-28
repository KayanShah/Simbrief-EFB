import fullFixture from '../api/__fixtures__/ofp.full.json'
import type { RawOfp } from '../types/simbrief.raw'
import { formatAltitude } from './format'
import { mapOfp } from './mapOfp'
import { fixTransitions, verticalProfile } from './profile'

const ofp = mapOfp(fullFixture as RawOfp)

describe('verticalProfile — BAW199', () => {
  const rows = verticalProfile(ofp)

  it('starts at the origin elevation and ends at the destination elevation', () => {
    expect(rows[0]).toMatchObject({ ident: 'EGLL', altitudeFt: 83, index: -1 })
    expect(rows.at(-1)).toMatchObject({ ident: 'VABB', altitudeFt: 40 })
  })

  it('gives altitude change and a signed V/S per leg', () => {
    const de34a = rows.find((r) => r.ident === 'DE34A')!
    expect(de34a.altChangeFt).toBe(4500)
    expect(de34a.phase).toBe('climb')
    expect(de34a.vsFpm).toBeGreaterThan(0)

    const likta = rows.find((r) => r.ident === 'LIKTA')!
    expect(likta.phase).toBe('descent')
    expect(likta.vsFpm).toBeLessThan(0)

    expect(rows.find((r) => r.ident === 'SPI')).toMatchObject({ phase: 'level', vsFpm: 0 })
  })

  it('marks V/S as estimated when the navlog has no leg times', () => {
    expect(rows.find((r) => r.ident === 'DE34A')?.vsEstimated).toBe(true)
  })

  it('carries planned IAS and mach per fix', () => {
    const withSpeeds = structuredClone(ofp)
    withSpeeds.route.fixes[1] = { ...withSpeeds.route.fixes[1]!, iasKt: 250, mach: 0.62 }
    expect(verticalProfile(withSpeeds).find((r) => r.ident === 'DE34A')).toMatchObject({ iasKt: 250, mach: 0.62 })
    expect(rows.find((r) => r.ident === 'DE34A')?.iasKt).toBeNull()
  })

  it('uses simbrief leg time when its there', () => {
    const withTimes = structuredClone(ofp)
    withTimes.route.fixes[1] = { ...withTimes.route.fixes[1]!, legTimeSec: 90, legDistanceNm: 5 }
    const row = verticalProfile(withTimes).find((r) => r.ident === 'DE34A')!
    expect(row).toMatchObject({ vsFpm: 3000, vsEstimated: false, legNm: 5 })
  })
})

describe('transitions', () => {
  it('uses the origin TA in the climb and destination TL after TOD', () => {
    const t = fixTransitions(ofp)
    const at = (ident: string) => t[ofp.route.fixes.findIndex((f) => f.ident === ident)]
    expect(at('D282T')).toBe(6000) // EGLL TA
    expect(at('MB393')).toBe(5000) // VABB TL
    expect(formatAltitude(13900, at('D282T'))).toBe('FL139')
    expect(formatAltitude(5000, 6000)).toBe('5,000 ft')
  })
})
