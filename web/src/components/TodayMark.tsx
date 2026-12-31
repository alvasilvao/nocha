// The mark of Calendar, in the rail and the tab bar: today's number and short month. The page's own title keeps the calendar icon: a number beside
// "May 2027" would read as a date in it.
import { useEffect, useRef, useState } from 'react'

function today() {
  const date = new Date()
  return { day: String(date.getDate()), month: date.toLocaleString('en-US', { month: 'short' }) }
}

export function TodayMark({ navIcon }: { navIcon?: string }) {
  const ref = useRef<SVGTextElement>(null)
  const month = useRef<HTMLSpanElement>(null)
  // Put there by hand after the first time: the page the server sent (or a copy kept offline) can have another day's.
  const [first] = useState(() => today())
  useEffect(() => {
    const look = () => {
      const now = today()
      if (ref.current && ref.current.textContent !== now.day) ref.current.textContent = now.day
      if (month.current && month.current.textContent !== now.month) month.current.textContent = now.month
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
  const number = (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="overflow-visible">
      <text ref={ref} x="12" y="19" textAnchor="middle" fontSize="20" fontWeight="700" fill="currentColor" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: first.day }} />
    </svg>
  )
  if (!navIcon) return number
  return (
    <>
      <span className={navIcon}>{number}</span>
      <span ref={month} suppressHydrationWarning>{first.month}</span>
    </>
  )
}
