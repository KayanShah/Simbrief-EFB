import type { LatLon } from '../types/ofp'
import { distanceNm } from './geo'

// ourairports public domain dump. raw.githubusercontent sends
// access-control-allow-origin: * so the browser can pull it straight in.
// ~1.5MB, only fetched the first time someone searches.
export const NAVAIDS_URL = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/navaids.csv'

export interface Navaid {
  id: string
  ident: string
  name: string
  type: string // VOR, VOR-DME, VORTAC, DME, NDB, NDB-DME, TACAN
  frequencyKhz: number | null
  position: LatLon
  elevationFt: number | null
  country: string
  associatedAirport: string | null
}

// handles quoted fields with commas and "" escapes, which is all this file uses
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

export function parseNavaids(text: string): Navaid[] {
  const [header, ...rows] = parseCsv(text)
  if (!header) return []
  const col = (name: string) => header.indexOf(name)
  const c = {
    id: col('id'),
    ident: col('ident'),
    name: col('name'),
    type: col('type'),
    freq: col('frequency_khz'),
    lat: col('latitude_deg'),
    lon: col('longitude_deg'),
    elev: col('elevation_ft'),
    country: col('iso_country'),
    airport: col('associated_airport'),
  }

  const navaids: Navaid[] = []
  for (const r of rows) {
    const lat = Number(r[c.lat])
    const lon = Number(r[c.lon])
    const ident = r[c.ident]?.trim()
    if (!ident || r[c.lat] === '' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue
    const freq = Number(r[c.freq])
    const elev = Number(r[c.elev])
    navaids.push({
      id: r[c.id] ?? ident,
      ident: ident.toUpperCase(),
      name: r[c.name] ?? '',
      type: r[c.type] ?? '',
      frequencyKhz: r[c.freq] && Number.isFinite(freq) ? freq : null,
      position: { lat, lon },
      elevationFt: r[c.elev] && Number.isFinite(elev) ? elev : null,
      country: r[c.country] ?? '',
      associatedAirport: r[c.airport] || null,
    })
  }
  return navaids
}

let cache: Promise<Navaid[]> | null = null

export function loadNavaids(): Promise<Navaid[]> {
  cache ??= fetch(NAVAIDS_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.text()
    })
    .then(parseNavaids)
    .catch((error: unknown) => {
      cache = null // let them retry
      throw error
    })
  return cache
}

/** test hook */
export function resetNavaidCache() {
  cache = null
}

export interface NavaidMatch {
  navaid: Navaid
  /** distance to the nearest point we were given (route fixes), if any */
  distanceNm: number | null
}

// exact ident first, then ident prefix, then name contains.
// within each group, closest to the route wins so typing DET gives you
// Detling not the other side of the world.
export function searchNavaids(
  navaids: readonly Navaid[],
  query: string,
  near: readonly LatLon[] = [],
  limit = 15,
): NavaidMatch[] {
  const q = query.trim().toUpperCase()
  if (q.length === 0) return []

  const scored: { navaid: Navaid; rank: number; dist: number | null }[] = []
  for (const navaid of navaids) {
    let rank: number
    if (navaid.ident === q) rank = 0
    else if (navaid.ident.startsWith(q) && navaid.type !== 'FIX') rank = 1
    else if (navaid.ident.startsWith(q)) rank = 1.5 // fixes after navaids, theres thousands
    else if (q.length >= 3 && navaid.name.toUpperCase().includes(q)) rank = 2
    else continue
    scored.push({ navaid, rank, dist: null })
  }

  // only bother with distances once we've cut the list down
  const step = Math.max(1, Math.floor(near.length / 60))
  const sample = near.filter((_, i) => i % step === 0)
  if (sample.length > 0) {
    for (const s of scored) {
      let min = Infinity
      for (const p of sample) min = Math.min(min, distanceNm(s.navaid.position, p))
      s.dist = min
    }
  }

  scored.sort((a, b) => a.rank - b.rank || (a.dist ?? 0) - (b.dist ?? 0) || a.navaid.ident.localeCompare(b.navaid.ident))
  return scored.slice(0, limit).map((s) => ({ navaid: s.navaid, distanceNm: s.dist }))
}

/** 113600 -> "113.60 MHz" for VORs, NDBs stay in kHz -> "338 kHz" */
export function formatNavaidFrequency(navaid: Navaid): string {
  const f = navaid.frequencyKhz
  if (f === null) return '—'
  return f >= 10_000 ? `${(f / 1000).toFixed(2)} MHz` : `${f} kHz`
}
