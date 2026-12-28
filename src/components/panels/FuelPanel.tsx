import { useState } from 'react'
import { convertFuel, fuelBreakdown } from '../../lib/fuel'
import { PLACEHOLDER, formatPercent, formatWeight } from '../../lib/format'
import { loadFuelUnit, saveFuelUnit } from '../../lib/storage'
import type { Ofp, WeightUnit } from '../../types/ofp'
import { FuelBarList } from '../ofp/FuelBarList'
import { Card } from '../ui/Card'
import { DataList } from '../ui/DataList'

export function FuelPanel({ ofp }: { ofp: Ofp | null }) {
  // null = whatever the plan was made in
  const [unit, setUnit] = useState<WeightUnit | null>(() => {
    const saved = loadFuelUnit()
    return saved === 'kg' || saved === 'lbs' ? saved : null
  })
  const fuel = ofp ? convertFuel(ofp.fuel, unit ?? ofp.fuel.unit) : undefined
  const lines = fuel ? fuelBreakdown(fuel) : []
  const unitLabel = fuel ? fuel.unit.toUpperCase() : PLACEHOLDER
  const converted = ofp && fuel && fuel.unit !== ofp.fuel.unit

  function pick(next: WeightUnit) {
    setUnit(next)
    saveFuelUnit(next)
  }

  return (
    <>
      <div className="section-head">
        <h2>Fuel planning</h2>
        <span className="unit-switch-wrap">
          {fuel ? `UNITS: ${unitLabel}${converted ? ` (PLAN ${ofp.fuel.unit.toUpperCase()})` : ''}` : 'PLAN UNITS'}
          <span className="unit-switch" role="group" aria-label="Fuel units">
            {(['kg', 'lbs'] as const).map((u) => (
              <button
                key={u}
                type="button"
                className={fuel?.unit === u ? 'is-active' : undefined}
                aria-pressed={fuel?.unit === u}
                onClick={() => pick(u)}
              >
                {u.toUpperCase()}
              </button>
            ))}
          </span>
        </span>
      </div>

      <Card title="Fuel breakdown" padded={false}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col">Planned quantity</th>
                <th scope="col">Share of ramp</th>
              </tr>
            </thead>
            <tbody>
              {fuel ? (
                lines.map((line) => (
                  <tr key={line.key}>
                    <td>{line.label}</td>
                    <td>{formatWeight(line.value, fuel.unit)}</td>
                    <td>{formatPercent(line.shareOfRamp)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={3} className="empty">
                    Load an OFP to display fuel figures.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="content-grid margin-top">
        <Card title="Fuel bar">
          {fuel ? (
            <FuelBarList lines={lines} unit={fuel.unit} />
          ) : (
            <div className="empty">Load an OFP to display fuel bars.</div>
          )}
        </Card>
        <Card title="Fuel notes">
          <DataList
            rows={[
              ['Ramp fuel', fuel ? formatWeight(fuel.ramp, fuel.unit) : PLACEHOLDER],
              ['Taxi fuel', fuel ? formatWeight(fuel.taxi, fuel.unit) : PLACEHOLDER],
              ['Trip fuel', fuel ? formatWeight(fuel.trip, fuel.unit) : PLACEHOLDER],
              ['Take-off fuel', fuel ? formatWeight(fuel.takeoff, fuel.unit) : PLACEHOLDER],
              ['Landing fuel', fuel ? formatWeight(fuel.landing, fuel.unit) : PLACEHOLDER],
            ]}
          />
        </Card>
      </div>
    </>
  )
}
