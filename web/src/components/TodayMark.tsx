// The mark of Calendar, in the rail and the tab bar: today's number. The page's own title keeps the calendar icon: a number beside
// "May 2027" would read as a date in it.
import { useEffect, useRef, useState } from 'react'

const today = () => String(new Date().getDate())

export function TodayMark() {
  const ref = useRef<SVGTextElement>(null)
  // Put there by hand after the first time: the page the server sent (or a copy kept offline) can have another day's.
  const [first] = useState(() => ({ __html: today() }))
  useEffect(() => {
    const look = () => {
      if (ref.current && ref.current.textContent !== today()) ref.current.textContent = today()
    }
    look()
    const t = setInterval(look, 60_000)
    // Timers stop while a phone sleeps.
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', look)
    }
  }, [])
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="overflow-visible">
      <text ref={ref} x="12" y="19" textAnchor="middle" fontSize="20" fontWeight="700" fill="currentColor" suppressHydrationWarning dangerouslySetInnerHTML={first} />
    </svg>
  )
}
