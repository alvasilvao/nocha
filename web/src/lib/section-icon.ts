// A section's icon is the emoji its name starts with ("🚴 Cycling"): picked in components/IconPick.tsx, or typed.

/** The one emoji at the end of what's typed (typing after the one that's there replaces it), or ''. */
export function lastEmoji(text: string) {
  const last = [...new Intl.Segmenter().segment(text.trim())].at(-1)?.segment ?? ''
  // \u20e3: the keycaps, 1️⃣.
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(last) ? last : ''
}

/** The same one, with or without the mark that asks for its colour picture. */
export const sameEmoji = (a: string, b: string) => a.replaceAll('\ufe0f', '') === b.replaceAll('\ufe0f', '')

/** "🚴 Cycling" → its icon and the rest. A name that's only an emoji has no icon: it's the name. */
export function splitIcon(text: string) {
  const name = text.trim()
  const [first] = new Intl.Segmenter().segment(name)
  const icon = name && lastEmoji(first.segment)
  const rest = name.slice(icon.length).trim()
  return icon && rest ? { icon, name: rest } : { icon: '', name }
}

/** The two as one name. An emoji typed in front of the name goes before the one picked. */
export function joinIcon(icon: string, text: string) {
  const typed = splitIcon(text)
  return [typed.icon || icon, typed.name].filter(Boolean).join(' ')
}
