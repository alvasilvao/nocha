import { Fragment } from 'react'
import type { Bit } from '#/lib/note-diff'

/** A line, its changed words darker. */
export const DiffBits = ({ bits }: { bits: Bit[] }) => bits.map((b, i) => (b.hot ? <span key={i} className="rounded-sm bg-primary/15 text-foreground">{b.t}</span> : <Fragment key={i}>{b.t}</Fragment>))
