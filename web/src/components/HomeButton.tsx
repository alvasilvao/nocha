// On a phone, Home in one tap from a page with no tab bar: left of its ‹, which goes back one page at a time.
import { Link } from '@tanstack/react-router'
import { HomeMark } from '#/components/HomeMark'

export const HomeButton = () => (
  <Link
    to="/"
    aria-label="Home"
    className="-ml-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
  >
    <HomeMark />
  </Link>
)
