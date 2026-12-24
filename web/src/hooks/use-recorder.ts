// The microphone as React state: idle → starting → recording → idle. A timer and a level meter
// while recording, a stop at Muse's 10-minute limit, and the page going to the background stops it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { MAX_MS, MicError, startRecording } from '#/lib/recorder'
import type { Recording } from '#/lib/recorder'
import { errorText } from '#/lib/errors'

type RecorderPhase = 'idle' | 'starting' | 'recording'

export function useRecorder({
  onStop,
  onUnmount,
}: {
  /** The recording ended by itself (time limit, page hidden). */
  onStop: (wav: Blob) => void
  /** The component went away mid-recording: what to do with the audio so far. */
  onUnmount?: (wav: Blob) => void
}) {
  const [phase, setPhase] = useState<RecorderPhase>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [level, setLevel] = useState(0)
  const rec = useRef<Recording | null>(null)
  // Bumped by cancel: a start still opening the mic then closes it instead of recording.
  const gen = useRef(0)
  const latest = useRef({ onStop, onUnmount })
  latest.current = { onStop, onUnmount }

  const finish = useCallback((): Blob | null => {
    const r = rec.current
    rec.current = null
    setPhase('idle')
    setElapsed(0)
    setLevel(0)
    return r ? r.stop() : null
  }, [])

  const start = useCallback(async (opts?: Parameters<typeof startRecording>[0]) => {
    if (rec.current) return
    const mine = ++gen.current
    setPhase('starting')
    try {
      const r = await startRecording(opts)
      if (mine !== gen.current) return r.cancel()
      rec.current = r
      setPhase('recording')
    } catch (e) {
      if (mine !== gen.current) return
      setPhase('idle')
      throw e instanceof MicError ? e : new MicError(errorText(e))
    }
  }, [])

  const cancel = useCallback(() => {
    gen.current++
    rec.current?.cancel()
    rec.current = null
    setPhase('idle')
    setElapsed(0)
    setLevel(0)
  }, [])

  // Timer and meter; stop at the limit.
  useEffect(() => {
    if (phase !== 'recording') return
    const id = setInterval(() => {
      const r = rec.current
      if (!r) return
      const ms = Date.now() - r.startedAt
      setElapsed(ms)
      setLevel(r.level())
      if (ms >= MAX_MS) {
        const wav = finish()
        if (wav) latest.current.onStop(wav)
      }
    }, 100)
    return () => clearInterval(id)
  }, [phase, finish])

  // Phone locked or app switched: stop and keep what was said.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || !rec.current) return
      const wav = finish()
      if (wav) latest.current.onStop(wav)
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [finish])

  // Never leave the mic open.
  useEffect(
    () => () => {
      gen.current++ // one still opening closes itself
      const r = rec.current
      rec.current = null
      if (!r) return
      if (latest.current.onUnmount) latest.current.onUnmount(r.stop())
      else r.cancel()
    },
    [],
  )

  return { phase, elapsed, level, start, stop: finish, cancel }
}

