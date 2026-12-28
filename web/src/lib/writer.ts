// Who changed a note, as New in notes shows them: "🗒 Daily review" (server/notes-new.server.ts) as an icon and a name.

/** "🗒 Daily review" → 🗒; a writer without an emoji gets 📝. */
export const writerIcon = (who: string) => who.match(/^\p{Extended_Pictographic}\uFE0F?/u)?.[0] ?? '📝'

/** "🗒 Daily review" → Daily review. */
export const writerName = (who: string) => {
  const icon = writerIcon(who)
  return who.startsWith(icon) ? who.slice(icon.length).trim() : who
}
