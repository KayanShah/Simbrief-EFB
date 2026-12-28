import raw from '../../public/navdata/uk-sector.json'
import type { Navaid } from './navaids'
import { searchNavaids } from './navaids'
import { findProcedure, mergeNavaids, parseUkNavdata, searchProcedures, type RawUkNavdata } from './ukNavdata'

// the real generated file, so a broken build of it fails here
const data = parseUkNavdata(raw as unknown as RawUkNavdata)

describe('UK sector file navdata', () => {
  it('has fixes, navaids and procedures', () => {
    expect(data.navaids.length).toBeGreaterThan(3000)
    expect(data.procedures.length).toBeGreaterThan(500)
  })

  it('finds a Heathrow SID by name and runway', () => {
    const sid = findProcedure(data.procedures, 'SID', 'EGLL', 'BPK7F', '27R')!
    expect(sid.runways).toContain('27R')
    expect(sid.points.at(-1)?.ident).toBe('BPK')
    expect(sid.points[0]!.position.lat).toBeCloseTo(51.47, 1)
  })

  it('lists procedures for an airport', () => {
    expect(searchProcedures(data.procedures, 'EGLL').every((p) => p.airport === 'EGLL')).toBe(true)
    expect(searchProcedures(data.procedures, 'bpk7')[0]?.name.startsWith('BPK7')).toBe(true)
  })

  it('stores VOR frequencies so they format in MHz', () => {
    expect(data.navaids.find((n) => n.ident === 'BIG' && n.type === 'VOR')?.frequencyKhz).toBe(115100)
  })

  it('adds RNAV fixes ourairports doesnt have, without duplicating navaids', () => {
    const big: Navaid = { ...data.navaids.find((n) => n.ident === 'BIG')!, id: 'oa-big', country: 'GB' }
    const merged = mergeNavaids([big], data.navaids)
    expect(merged.filter((n) => n.ident === 'BIG')).toHaveLength(1)
    expect(searchNavaids(merged, 'BAPAG')[0]?.navaid.type).toBe('FIX')
  })
})
