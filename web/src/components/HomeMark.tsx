// The mark of Home, in the rail and the tab bar: Nocha's own : ~ @ (lib/nocha-mark.ts), in one colour, as the other places' signs are:
// an orange : there would read as something unread. Wider than an icon, so it sets its own size over the box's; overflow: its height is a fraction of a pixel, and the @ would be cut.
import { MARK_BOX, MARK_SHAPES } from '#/lib/nocha-mark'

const LOOK = { width: 28, height: 'auto', overflow: 'visible', '--logo-colon': 'currentColor' } as React.CSSProperties
const SHAPES = { __html: MARK_SHAPES }

export const HomeMark = () => <svg viewBox={MARK_BOX} aria-hidden="true" style={LOOK} dangerouslySetInnerHTML={SHAPES} />
