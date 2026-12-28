import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchVatsimPilot, type LiveAircraft } from '../api/vatsim'
import { clearVatsimCid, loadVatsimCid, saveVatsimCid } from '../lib/storage'
import type { LatLon } from '../types/ofp'

// the feed itself only refreshes every ~15s so going faster than this just
// burns data for no new positions
export const POLL_MS = 5_000
const TRAIL_MAX = 400

export type VatsimLiveState =
  | { status: 'idle' }
  | { status: 'connecting'; cid: string }
  | { status: 'live'; cid: string; aircraft: LiveAircraft; trail: LatLon[]; fetchedAt: Date }
  | { status: 'offline'; cid: string; fetchedAt: Date }
  | { status: 'error'; cid: string; message: string }

export function useVatsimLive() {
  const [savedCid] = useState(loadVatsimCid)
  const [state, setState] = useState<VatsimLiveState>(() =>
    savedCid ? { status: 'connecting', cid: savedCid } : { status: 'idle' },
  )
  const cidRef = useRef<string | null>(savedCid)
  const trailRef = useRef<LatLon[]>([])

  const start = useCallback((cid: string) => {
    saveVatsimCid(cid)
    cidRef.current = cid
    trailRef.current = []
    setState({ status: 'connecting', cid })
  }, [])

  const stop = useCallback(() => {
    clearVatsimCid()
    cidRef.current = null
    trailRef.current = []
    setState({ status: 'idle' })
  }, [])

  const activeCid = state.status === 'idle' ? null : state.cid

  useEffect(() => {
    if (!activeCid) return
    const cid = activeCid
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined

    async function tick() {
      // dont poll a background tab, picks straight back up on visibilitychange
      if (document.hidden) return
      try {
        const snap = await fetchVatsimPilot(Number(cid), controller.signal)
        if (controller.signal.aborted || cidRef.current !== cid) return
        if (!snap.aircraft) {
          setState({ status: 'offline', cid, fetchedAt: new Date() })
        } else {
          const ac = snap.aircraft
          const last = trailRef.current.at(-1)
          if (!last || last.lat !== ac.position.lat || last.lon !== ac.position.lon) {
            trailRef.current = [...trailRef.current, ac.position].slice(-TRAIL_MAX)
          }
          setState({ status: 'live', cid, aircraft: ac, trail: trailRef.current, fetchedAt: new Date() })
        }
      } catch (error) {
        if (controller.signal.aborted) return
        setState({ status: 'error', cid, message: error instanceof Error ? error.message : 'VATSIM feed failed' })
      }
      if (!controller.signal.aborted) timer = setTimeout(() => void tick(), POLL_MS)
    }

    const onVisible = () => {
      if (!document.hidden) {
        clearTimeout(timer)
        void tick()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    void tick()

    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [activeCid])

  return { state, start, stop, savedCid }
}

export type VatsimLive = ReturnType<typeof useVatsimLive>
