import { findPilot } from '../api/vatsim'
import { formatNavaidFrequency, parseCsv, parseNavaids, searchNavaids } from './navaids'

const CSV = `"id","filename","ident","name","type","frequency_khz","latitude_deg","longitude_deg","elevation_ft","iso_country","dme_frequency_khz","dme_channel","dme_latitude_deg","dme_longitude_deg","dme_elevation_ft","slaved_variation_deg","magnetic_variation_deg","usageType","power","associated_airport"
1,"a","DET","Detling","VOR-DME",117300,51.304,0.597,,"GB",,,,,,,,"BOTH","HIGH",
2,"b","DET","Detroit, ""City""","VOR",110000,42.4,-83.0,600,"US",,,,,,,,"BOTH","HIGH","KDET"
3,"c","DTY","Daventry","VOR-DME",116400,52.18,-1.11,,"GB",,,,,,,,"BOTH","HIGH",
4,"d","BIG","Biggin","VOR-DME",115100,51.33,0.03,,"GB",,,,,,,,"BOTH","HIGH",
5,"e","LAM","Lambourne","VOR-DME",115600,51.64,0.15,,"GB",,,,,,,,"BOTH","HIGH",
6,"f","WOD","Woodley","NDB",352,51.45,-0.87,,"GB",,,,,,,,"LO","LOW",
`

describe('navaids', () => {
  const navaids = parseNavaids(CSV)

  it('parses quoted csv fields', () => {
    expect(parseCsv('a,"b,c","d ""e"""\n')).toEqual([['a', 'b,c', 'd "e"']])
    expect(navaids).toHaveLength(6)
    expect(navaids[1]).toMatchObject({ name: 'Detroit, "City"', associatedAirport: 'KDET', elevationFt: 600 })
  })

  it('puts exact idents first and sorts duplicates by distance to the route', () => {
    const nearLondon = [{ lat: 51.47, lon: -0.46 }]
    const r = searchNavaids(navaids, 'det', nearLondon)
    expect(r.map((m) => m.navaid.name)).toEqual(['Detling', 'Detroit, "City"'])
    expect(r[0]!.distanceNm).toBeLessThan(50)
  })

  it('matches names from 3 letters', () => {
    expect(searchNavaids(navaids, 'lambo').map((m) => m.navaid.ident)).toEqual(['LAM'])
  })

  it('formats VOR in MHz and NDB in kHz', () => {
    expect(formatNavaidFrequency(navaids[0]!)).toBe('117.30 MHz')
    expect(formatNavaidFrequency(navaids[5]!)).toBe('352 kHz')
  })
})

describe('vatsim findPilot', () => {
  const feed = {
    general: { update_timestamp: '2026-12-28T00:20:00Z' },
    pilots: [
      {
        cid: 2034983,
        name: 'x',
        callsign: 'BAW199',
        latitude: 51,
        longitude: 1,
        altitude: 23000,
        groundspeed: 420,
        heading: 95,
        transponder: '4521',
        qnh_mb: 1013,
        last_updated: '2026-12-28T00:19:58Z',
        flight_plan: { aircraft_short: 'B77W', departure: 'EGLL', arrival: 'VABB', altitude: '23000', route: '' },
      },
    ],
  }

  it('finds a connected pilot by CID', () => {
    expect(findPilot(feed, 2034983).aircraft).toMatchObject({ callsign: 'BAW199', altitudeFt: 23000, arrival: 'VABB' })
  })

  it('returns null when the CID is not online', () => {
    expect(findPilot(feed, 1).aircraft).toBeNull()
  })
})
