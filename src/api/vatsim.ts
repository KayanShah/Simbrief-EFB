// vatsim public data feed. updates roughly every 15s on their end and sends
// access-control-allow-origin: * so the browser fetches it directly.
export const VATSIM_DATA_URL = 'https://data.vatsim.net/v3/vatsim-data.json'

interface RawVatsimPilot {
  cid: number
  name: string
  callsign: string
  latitude: number
  longitude: number
  altitude: number
  groundspeed: number
  heading: number
  transponder: string
  qnh_mb?: number
  last_updated: string
  flight_plan?: {
    aircraft_short?: string
    departure?: string
    arrival?: string
    altitude?: string
    route?: string
  } | null
}

interface RawVatsimData {
  general?: { update_timestamp?: string }
  pilots?: RawVatsimPilot[]
}

export interface LiveAircraft {
  cid: number
  callsign: string
  position: { lat: number; lon: number }
  altitudeFt: number
  groundspeedKt: number
  headingDeg: number
  squawk: string
  qnhHpa: number | null
  aircraft: string | null
  departure: string | null
  arrival: string | null
  filedAltitude: string | null
  updatedAt: Date
}

export interface VatsimSnapshot {
  feedUpdatedAt: Date | null
  /** null = CID not connected as a pilot right now */
  aircraft: LiveAircraft | null
}

export class VatsimError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'VatsimError'
  }
}

const orNull = (s: string | undefined | null) => (s && s.trim() !== '' ? s.trim() : null)

export function findPilot(data: RawVatsimData, cid: number): VatsimSnapshot {
  const ts = data.general?.update_timestamp
  const feedUpdatedAt = ts ? new Date(ts) : null
  const p = data.pilots?.find((pilot) => pilot.cid === cid)
  if (!p) return { feedUpdatedAt, aircraft: null }
  return {
    feedUpdatedAt,
    aircraft: {
      cid: p.cid,
      callsign: p.callsign,
      position: { lat: p.latitude, lon: p.longitude },
      altitudeFt: p.altitude,
      groundspeedKt: p.groundspeed,
      headingDeg: p.heading,
      squawk: p.transponder,
      qnhHpa: typeof p.qnh_mb === 'number' ? p.qnh_mb : null,
      aircraft: orNull(p.flight_plan?.aircraft_short),
      departure: orNull(p.flight_plan?.departure),
      arrival: orNull(p.flight_plan?.arrival),
      filedAltitude: orNull(p.flight_plan?.altitude),
      updatedAt: new Date(p.last_updated),
    },
  }
}

export async function fetchVatsimPilot(cid: number, signal?: AbortSignal): Promise<VatsimSnapshot> {
  let response: Response
  try {
    // no-store, the cdn sometimes hands back a stale copy otherwise
    response = await fetch(VATSIM_DATA_URL, { signal, cache: 'no-store' })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new VatsimError('Could not reach the VATSIM data feed', { cause: error })
  }
  if (!response.ok) throw new VatsimError(`VATSIM feed returned HTTP ${response.status}`)
  const body = (await response.json().catch(() => null)) as RawVatsimData | null
  if (!body || !Array.isArray(body.pilots)) throw new VatsimError('VATSIM feed was not readable')
  return findPilot(body, cid)
}
