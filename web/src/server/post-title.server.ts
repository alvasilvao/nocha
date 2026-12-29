// What a post is called in a list or a notification: the one rule, for Catch up, Threads, Drafts, the Calendar,
// Activity and pushes. (A note's name: noteName in lib/post-title.ts.) Server only.
import { preview } from './markdown.server'

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const WEEKDAY = '(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\\b\\.?'
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?'
const DAY = `(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2} ${MONTH}(?: \\d{4})?|${MONTH} \\d{1,2}(?:,? \\d{4})?)`
/** "Tuesday", "Tuesday 2026-12-15", "Tue 15 Dec 12:00": a date and nothing else, so "Tuesday: showers" isn't one. */
const DATE = `(?:${WEEKDAY}(?:,? ${DAY})?|${DAY})(?:,? \\d{1,2}:\\d{2})?`
const TRAILING_DATE = new RegExp(`(?:\\s*[—–]|\\s+-)\\s*${DATE}$`, 'iu')
const ONLY_DATE = new RegExp(`^${DATE}$`, 'iu')

/**
 * A post's heading (or its first line) without what's beside it in every list: its channel's emoji and name, and the
 * date. If nothing is left, as in a daily digest headed "⚽ Football — Monday 14 December", the line after the
 * heading (its summary) instead. '' for a post with no words.
 */
export function postTitle(md: string, channel: { icon?: string | null; label?: string | null } = {}) {
  let text = preview(md)
  if (channel.icon) text = text.replace(new RegExp(`^${escape(channel.icon)}\\s*`, 'u'), '')
  if (channel.label) text = text.replace(new RegExp(`^${escape(channel.label)}(?=$|\\s*[—–:·-])`, 'iu'), '')
  text = text.replace(/^[\s—–:·-]+/u, '').trimEnd().replace(TRAILING_DATE, '')
  if (ONLY_DATE.test(text)) text = ''
  return text || summaryOf(md) || preview(md)
}

/** A digest's summary: the first line after the heading that isn't a heading itself ('' if none). */
export function summaryOf(md: string) {
  const lines = md.split('\n').map((l) => l.trim()).filter(Boolean)
  const after = lines.slice(lines.findIndex((l) => l.startsWith('# ')) + 1).find((l) => !/^#{1,6}\s/.test(l))
  return after ? preview(after) : ''
}
