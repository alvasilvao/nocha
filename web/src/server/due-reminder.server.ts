// Which posts' reminders are due, for the queries that count them as unread. Apart from
// reminders.server.ts, which sends pushes: a push counts them too (its badge). Server only.

/** SQL: reminder `rm` of a visible post is due (to count it as unread). */
export const DUE_REMINDER = `rm.due_at <= CAST(unixepoch('subsec') * 1000 AS INTEGER)
  AND EXISTS (SELECT 1 FROM messages p WHERE p.id = rm.message_id AND p.hidden_at IS NULL)`
