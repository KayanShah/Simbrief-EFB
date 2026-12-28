const LAST_PILOT_ID_KEY = 'simbrief-efb:last-pilot-id'
const VATSIM_CID_KEY = 'simbrief-efb:vatsim-cid'

// safari private mode can throw on localStorage. not worth crashing over.

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // ignore
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // ignore
  }
}

export const loadLastPilotId = () => read(LAST_PILOT_ID_KEY)
export const saveLastPilotId = (pilotId: string) => write(LAST_PILOT_ID_KEY, pilotId)
export const clearLastPilotId = () => remove(LAST_PILOT_ID_KEY)

export const loadVatsimCid = () => read(VATSIM_CID_KEY)
export const saveVatsimCid = (cid: string) => write(VATSIM_CID_KEY, cid)
export const clearVatsimCid = () => remove(VATSIM_CID_KEY)

const FUEL_UNIT_KEY = 'simbrief-efb:fuel-unit'
export const loadFuelUnit = () => read(FUEL_UNIT_KEY)
export const saveFuelUnit = (unit: string) => write(FUEL_UNIT_KEY, unit)
