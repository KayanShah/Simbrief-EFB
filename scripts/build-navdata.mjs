// builds public/navdata/uk-sector.json from the VATSIM UK sector file
// (https://github.com/VATSIM-UK/UK-Sector-File, GPL-3.0).
//
//   git clone --depth 1 https://github.com/VATSIM-UK/UK-Sector-File /tmp/uksf
//   node scripts/build-navdata.mjs /tmp/uksf
//
// rerun it whenever the sector file updates, its all bulk, nothing by hand.

import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
if (!root || !existsSync(join(root, 'Navaids'))) {
  console.error('usage: node scripts/build-navdata.mjs <path to UK-Sector-File checkout>')
  process.exit(1)
}

// N051.28.34.450 -> 51.47624
function coord(s) {
  const m = /^([NSEW])(\d{3})\.(\d{2})\.(\d{2})\.(\d{3})$/.exec(s ?? '')
  if (!m) return null
  const v = Number(m[2]) + Number(m[3]) / 60 + Number(`${m[4]}.${m[5]}`) / 3600
  return Math.round((m[1] === 'S' || m[1] === 'W' ? -v : v) * 1e6) / 1e6
}

const lines = (file) =>
  readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith(';'))

const txtFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? txtFiles(join(dir, d.name)) : d.name.endsWith('.txt') ? [join(dir, d.name)] : [],
  )

// ---- navaids: [ident, type, lat, lon, freq | null, name | null]
const navaids = []
const fixPos = new Map() // ident -> [lat, lon], first one wins

function addPoint(ident, type, lat, lon, freq = null, name = null) {
  if (lat === null || lon === null) return
  navaids.push([ident, type, lat, lon, freq, name])
  if (!fixPos.has(ident)) fixPos.set(ident, [lat, lon])
}

for (const [file, type] of [
  ['VOR_UK.txt', 'VOR'],
  ['VOR_Non-UK.txt', 'VOR'],
  ['NDB_All.txt', 'NDB'],
]) {
  for (const l of lines(join(root, 'Navaids', file))) {
    const [body, comment] = l.split(';')
    const [ident, freq, lat, lon] = body.trim().split(/\s+/)
    addPoint(ident, type, coord(lat), coord(lon), Number(freq) || null, comment?.trim() || null)
  }
}

const fixFiles = [
  ...txtFiles(join(root, 'Navaids')).filter((f) => /FIXES_/i.test(f) && !/FIXES_Old/i.test(f)),
  ...readdirSync(join(root, 'Airports'))
    .map((icao) => join(root, 'Airports', icao, 'Fixes.txt'))
    .filter(existsSync),
]
for (const file of fixFiles) {
  for (const l of lines(file)) {
    const [ident, lat, lon] = l.split(';')[0].trim().split(/\s+/)
    addPoint(ident, 'FIX', coord(lat), coord(lon))
  }
}

// airport reference points, so procedures can start/end at the field
const airports = {}
for (const icao of readdirSync(join(root, 'Airports'))) {
  const basic = join(root, 'Airports', icao, 'Basic.txt')
  if (!existsSync(basic)) continue
  const [name, pos] = lines(basic)
  const [lat, lon] = (pos ?? '').split(/\s+/).map(coord)
  if (lat !== null && lat !== undefined && lon !== null && lon !== undefined) airports[icao] = { name, lat, lon }
}

// ---- procedures: SID:EGLL:27R:BPK7F:D268D D278F ...
// runway tokens (RW27R) and anything we cant place get dropped, the rest keep order
const procedures = []
let dropped = 0
for (const icao of readdirSync(join(root, 'Airports'))) {
  for (const kind of ['Sids', 'Stars']) {
    const file = join(root, 'Airports', icao, `${kind}.txt`)
    if (!existsSync(file)) continue
    for (const l of lines(file)) {
      const parts = l.split(';')[0].split(':')
      if (parts.length < 5 || (parts[0] !== 'SID' && parts[0] !== 'STAR')) continue
      const [type, airport, runway, name, route] = parts
      const points = []
      for (const tok of route.trim().split(/\s+/)) {
        const p = fixPos.get(tok)
        if (p) points.push([tok, p[0], p[1]])
        else dropped++
      }
      if (points.length > 0) procedures.push({ type, airport, runway, name, points })
    }
  }
}

// same name + airport + same points on different runways -> one entry, runways joined
const merged = new Map()
for (const p of procedures) {
  const key = `${p.type}|${p.airport}|${p.name}|${p.points.map((x) => x[0]).join(' ')}`
  const existing = merged.get(key)
  if (existing) existing.runways.push(p.runway)
  else merged.set(key, { type: p.type, airport: p.airport, name: p.name, runways: [p.runway], points: p.points })
}

let commit = null
try {
  commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim()
} catch {
  // not a git checkout, fine
}

const out = {
  source: 'VATSIM UK Sector File (GPL-3.0) https://github.com/VATSIM-UK/UK-Sector-File',
  commit,
  built: new Date().toISOString().slice(0, 10),
  airports,
  navaids,
  procedures: [...merged.values()],
}

mkdirSync('public/navdata', { recursive: true })
writeFileSync('public/navdata/uk-sector.json', JSON.stringify(out))
console.log(
  `navaids ${navaids.length}, airports ${Object.keys(airports).length}, procedures ${out.procedures.length}, unplaced tokens ${dropped}`,
)
