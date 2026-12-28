import type { Navaid } from './navaids'
import { distanceNm } from './geo'

// built by scripts/build-navdata.mjs from the VATSIM UK sector file (GPL-3.0)
const UK_NAVDATA_URL = `${import.meta.env.BASE_URL}navdata/uk-sector.json`

type RawPoint = [ident: string, type: string, lat: number, lon: number, freq: number | null, name: string | null]

export interface RawUkNavdata {
  commit: string | null
  built: string
  airports: Record<string, { name: string; lat: number; lon: number }>
  navaids: RawPoint[]
  procedures: { type: 'SID' | 'STAR'; airport: string; name: string; runways: string[]; points: [string, number, number][] }[]
}

export interface Procedure {
  id: string
  type: 'SID' | 'STAR'
  airport: string
  name: string
  runways: string[]
  points: { ident: string; position: { lat: number; lon: number } }[]
}

export interface UkNavdata {
  version: string
  navaids: Navaid[]
  procedures: Procedure[]
}

export function parseUkNavdata(raw: RawUkNavdata): UkNavdata {
  const navaids: Navaid[] = raw.navaids.map(([ident, type, lat, lon, freq, name], i) => ({
    id: `uk-${i}`,
    ident,
    name: name ?? (type === 'FIX' ? 'Waypoint' : ''),
    type,
    // VORs are stored in MHz, NDBs in kHz
    frequencyKhz: freq === null ? null : type === 'VOR' ? Math.round(freq * 1000) : freq,
    position: { lat, lon },
    elevationFt: null,
    country: 'UK SF',
    associatedAirport: null,
  }))
  const procedures: Procedure[] = raw.procedures.map((p, i) => ({
    id: `proc-${i}`,
    type: p.type,
    airport: p.airport,
    name: p.name,
    runways: p.runways,
    points: p.points.map(([ident, lat, lon]) => ({ ident, position: { lat, lon } })),
  }))
  return { version: `${raw.commit ?? 'local'} · ${raw.built}`, navaids, procedures }
}

let cache: Promise<UkNavdata> | null = null

export function loadUkNavdata(): Promise<UkNavdata> {
  cache ??= fetch(UK_NAVDATA_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json() as Promise<RawUkNavdata>
    })
    .then(parseUkNavdata)
    .catch((error: unknown) => {
      cache = null
      throw error
    })
  return cache
}

// ourairports first, then any sector file point that isnt the same thing
// (same ident within 2nm). this is what fills in the RNAV fixes OurAirports lacks.
export function mergeNavaids(primary: readonly Navaid[], extra: readonly Navaid[]): Navaid[] {
  const byIdent = new Map<string, Navaid[]>()
  for (const n of primary) {
    const list = byIdent.get(n.ident)
    if (list) list.push(n)
    else byIdent.set(n.ident, [n])
  }
  const merged = [...primary]
  for (const n of extra) {
    const same = byIdent.get(n.ident)?.some((p) => distanceNm(p.position, n.position) < 2)
    if (!same) merged.push(n)
  }
  return merged
}

// navdata (and so simbrief) caps procedure names at 6 chars by cutting the
// fix name: ELVOS1M -> ELVO1M, BPK7F stays BPK7F. sector file uses full names.
export function shortProcedureName(name: string): string {
  if (name.length <= 6) return name
  const m = /^([A-Z]+)(\d[A-Z]?)$/.exec(name)
  return m ? m[1]!.slice(0, 6 - m[2]!.length) + m[2] : name.slice(0, 6)
}

const nameMatches = (p: Procedure, q: string) => p.name === q || shortProcedureName(p.name) === q

// "BPK7F", "bpk", or an airport "EGLL" to list its procedures
export function searchProcedures(procedures: readonly Procedure[], query: string, limit = 12): Procedure[] {
  const q = query.trim().toUpperCase()
  if (q.length < 3) return []
  const exact = procedures.filter((p) => nameMatches(p, q))
  const prefix = procedures.filter((p) => !nameMatches(p, q) && (p.name.startsWith(q) || shortProcedureName(p.name).startsWith(q)))
  const airport = q.length === 4 ? procedures.filter((p) => p.airport === q && !p.name.startsWith(q)) : []
  return [...exact, ...prefix, ...airport].slice(0, limit)
}

export function findProcedure(
  procedures: readonly Procedure[],
  type: 'SID' | 'STAR',
  airport: string,
  name: string | null,
  runway: string | null,
): Procedure | null {
  if (!name) return null
  const q = name.toUpperCase()
  const matches = procedures.filter((p) => p.type === type && p.airport === airport && nameMatches(p, q))
  return matches.find((p) => runway !== null && p.runways.includes(runway)) ?? matches[0] ?? null
}
