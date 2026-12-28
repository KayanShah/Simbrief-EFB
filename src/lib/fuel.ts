import type { Ofp, WeightUnit } from '../types/ofp'
import { percentOf } from './format'

export type FuelKey = 'ramp' | 'taxi' | 'trip' | 'contingency' | 'alternate' | 'reserve'

export interface FuelLine {
  key: FuelKey
  label: string
  value: number
  shareOfRamp: number
}

const FUEL_LINES: { key: FuelKey; label: string }[] = [
  { key: 'ramp', label: 'Ramp' },
  { key: 'taxi', label: 'Taxi' },
  { key: 'trip', label: 'Trip' },
  { key: 'contingency', label: 'Contingency' },
  { key: 'alternate', label: 'Alternate' },
  { key: 'reserve', label: 'Reserve' },
]

export function fuelBreakdown(fuel: Ofp['fuel'], keys?: FuelKey[]): FuelLine[] {
  return FUEL_LINES.filter((line) => !keys || keys.includes(line.key)).map(({ key, label }) => ({
    key,
    label,
    value: fuel[key],
    shareOfRamp: percentOf(fuel[key], fuel.ramp),
  }))
}

const LBS_PER_KG = 2.20462

/** Every fuel figure in the target unit. Shares of ramp don't change. */
export function convertFuel(fuel: Ofp['fuel'], unit: WeightUnit): Ofp['fuel'] {
  if (fuel.unit === unit) return fuel
  const factor = unit === 'lbs' ? LBS_PER_KG : 1 / LBS_PER_KG
  const out = { ...fuel, unit }
  for (const key of ['ramp', 'taxi', 'trip', 'contingency', 'alternate', 'reserve', 'extra', 'takeoff', 'landing'] as const) {
    out[key] = Math.round(fuel[key] * factor)
  }
  return out
}
