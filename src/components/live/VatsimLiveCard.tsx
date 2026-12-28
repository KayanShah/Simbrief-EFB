import { useId, useState, type FormEvent } from 'react'
import type { VatsimLive } from '../../hooks/useVatsimLive'
import { formatAltitude, formatDuration, formatNumber, formatUtcClock, PLACEHOLDER } from '../../lib/format'
import type { RouteProgress } from '../../lib/progress'
import type { Ofp } from '../../types/ofp'
import { Card } from '../ui/Card'
import { DataList } from '../ui/DataList'

interface Props {
  ofp: Ofp
  live: VatsimLive
  progress: RouteProgress | null
  follow: boolean
  onFollowChange: (follow: boolean) => void
}

const CID_PATTERN = /^\d{6,8}$/

export function VatsimLiveCard({ ofp, live, progress, follow, onFollowChange }: Props) {
  const { state, start, stop, savedCid } = live
  const [value, setValue] = useState(state.status === 'idle' ? (savedCid ?? '') : state.cid)
  const [error, setError] = useState<string | null>(null)
  const inputId = useId()

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const cid = value.trim()
    if (!CID_PATTERN.test(cid)) {
      setError('VATSIM CID is 6 to 8 digits.')
      return
    }
    setError(null)
    start(cid)
  }

  const statusLabel = {
    idle: 'NOT TRACKING',
    connecting: 'CONNECTING…',
    live: 'LIVE',
    offline: 'NOT CONNECTED',
    error: 'FEED ERROR',
  }[state.status]

  const ac = state.status === 'live' ? state.aircraft : null
  const mismatch =
    ac && ac.departure && ac.arrival && (ac.departure !== ofp.origin.icao || ac.arrival !== ofp.destination.icao)
  const altDev = ac && progress ? ac.altitudeFt - progress.plannedAltitudeFt : null
  const xtk = progress ? progress.crossTrackNm : null

  return (
    <Card className="margin-top" title="VATSIM live" meta={<span className={`live-status is-${state.status}`}>{statusLabel}</span>}>
      <form className="form-row live-form" onSubmit={submit} noValidate aria-label="VATSIM tracking">
        <label className="visually-hidden" htmlFor={inputId}>
          VATSIM CID
        </label>
        <input
          id={inputId}
          className="id-input"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          placeholder="VATSIM CID"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            if (error) setError(null)
          }}
          aria-invalid={error !== null}
        />
        <button className="btn btn-primary" type="submit">
          {state.status === 'idle' ? 'Track' : 'Update'}
        </button>
        {state.status !== 'idle' && (
          <button className="btn btn-quiet" type="button" onClick={stop}>
            Stop
          </button>
        )}
      </form>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {state.status === 'offline' && (
        <div className="empty">CID {state.cid} isn't connected as a pilot. Checking again every few seconds.</div>
      )}
      {state.status === 'error' && <div className="form-error">{state.message}. Retrying…</div>}

      {ac && (
        <>
          {mismatch && (
            <div className="form-error">
              Live flight plan is {ac.departure} → {ac.arrival}, OFP is {ofp.origin.icao} → {ofp.destination.icao}.
            </div>
          )}
          <label className="follow-toggle">
            <input type="checkbox" checked={follow} onChange={(e) => onFollowChange(e.target.checked)} /> Follow aircraft on map
          </label>
          <DataList
            rows={[
              ['Callsign', `${ac.callsign}${ac.aircraft ? ` · ${ac.aircraft}` : ''}`],
              [
                'Altitude',
                <>
                  {formatAltitude(ac.altitudeFt)}
                  {altDev !== null && (
                    <span className={Math.abs(altDev) > 1000 ? 'dev is-off' : 'dev'}>
                      {' '}
                      ({altDev >= 0 ? '+' : '−'}
                      {formatNumber(Math.abs(altDev))} ft vs plan {formatAltitude(progress!.plannedAltitudeFt)})
                    </span>
                  )}
                </>,
              ],
              ['Ground speed', `${formatNumber(ac.groundspeedKt)} kt`],
              ['Heading', `${String(Math.round(ac.headingDeg) % 360).padStart(3, '0')}°`],
              ['Squawk', ac.squawk || PLACEHOLDER],
              [
                'Next fix',
                progress
                  ? `${progress.nextFix} · ${formatNumber(progress.distToNextNm)} nm${progress.eteNextSec !== null ? ` · ${formatDuration(progress.eteNextSec)}` : ''}`
                  : PLACEHOLDER,
              ],
              [
                'Cross track',
                xtk !== null ? `${Math.abs(xtk) < 0.1 ? '0.0' : Math.abs(xtk).toFixed(1)} nm ${xtk > 0.1 ? 'R' : xtk < -0.1 ? 'L' : ''}` : PLACEHOLDER,
              ],
              [
                'To destination',
                progress
                  ? `${formatNumber(progress.remainingNm)} nm${progress.eteDestSec !== null ? ` · ETE ${formatDuration(progress.eteDestSec)}` : ''}`
                  : PLACEHOLDER,
              ],
              ['Flown', progress ? `${formatNumber(progress.flownNm)} nm` : PLACEHOLDER],
              ['Position update', `${formatUtcClock(ac.updatedAt)}Z`],
            ]}
          />
        </>
      )}
    </Card>
  )
}
