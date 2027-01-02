// SQLite database: state/nocha.db in the data folder (ROOT: NOCHA_HOME, paths.server.ts). Server only.
import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'

import { ROOT, folders } from './paths.server'

export { ROOT }
const DB_PATH = path.join(ROOT, 'state', 'nocha.db')

const PROJECT_REFS = `ALTER TABLE projects ADD COLUMN ref TEXT;
   CREATE UNIQUE INDEX project_reference ON projects(ref);`

export const MIGRATIONS: string[] = [
  `
  CREATE TABLE channels (
    id         TEXT PRIMARY KEY,           -- job name or a fixed id like 'alerts'
    name       TEXT NOT NULL,              -- shown as #name
    icon       TEXT NOT NULL DEFAULT '#',
    label      TEXT NOT NULL,              -- bot display name, e.g. '⚽ Football'
    kind       TEXT NOT NULL DEFAULT 'job',
    created_at INTEGER NOT NULL
  );
  CREATE TABLE messages (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id   TEXT NOT NULL REFERENCES channels(id),
    thread_id    INTEGER REFERENCES messages(id),   -- set on replies
    author       TEXT NOT NULL,                     -- 'me' or a bot id
    author_name  TEXT NOT NULL,
    author_icon  TEXT,
    body         TEXT NOT NULL,                     -- markdown
    created_at   INTEGER NOT NULL,                  -- ms
    source       TEXT UNIQUE,                       -- poster's dedupe key, opaque to Nocha
    source_mtime INTEGER
  );
  CREATE INDEX messages_channel ON messages(channel_id, thread_id, id);
  CREATE TABLE reads (
    channel_id   TEXT PRIMARY KEY REFERENCES channels(id),
    last_read_id INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO channels (id, name, icon, label, kind, created_at)
    VALUES ('general', 'general', '💬', 'General', 'general', unixepoch() * 1000);
  `,
  // 2: extra data per message, e.g. the Claude session a bot's result came from.
  `ALTER TABLE messages ADD COLUMN meta TEXT;`,
  // 3: the poster names the version of a source (Nocha no longer reads job files itself).
  `ALTER TABLE messages ADD COLUMN source_version TEXT;
   UPDATE messages SET source_version = CAST(source_mtime AS TEXT) WHERE source_mtime IS NOT NULL;`,
  // 4: drop what only the old job-file sync used.
  `ALTER TABLE messages DROP COLUMN source_mtime;
   ALTER TABLE channels DROP COLUMN kind;`,
  // 5: appearance and other preferences from the Settings page, as key/value pairs.
  `CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );`,
  // 6: To-do (saved messages) and Read later (saved links). A to-do keeps a copy of the
  // message, so it still shows what you saved if a bot posts a new version.
  `CREATE TABLE saved (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    kind        TEXT NOT NULL CHECK (kind IN ('todo', 'read')),
    message_id  INTEGER REFERENCES messages(id) ON DELETE SET NULL,
    channel_id  TEXT NOT NULL REFERENCES channels(id),
    body        TEXT,               -- todo: the message's markdown when saved
    url         TEXT,               -- read: the link
    title       TEXT,               -- read: the link text
    created_at  INTEGER NOT NULL,
    done_at     INTEGER             -- NULL = open
  );
  CREATE UNIQUE INDEX saved_todo ON saved(message_id) WHERE kind = 'todo';
  CREATE UNIQUE INDEX saved_read ON saved(url) WHERE kind = 'read';
  CREATE INDEX saved_kind ON saved(kind, done_at, created_at);`,
  // 7: pinned and muted channels; hidden messages; full-text search over message bodies.
  // A hidden message stays as a row, so a poster re-sending the same source+version doesn't
  // bring it back (a new version does, since that's new content).
  `ALTER TABLE channels ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE channels ADD COLUMN muted INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE messages ADD COLUMN hidden_at INTEGER;
   CREATE VIRTUAL TABLE messages_fts USING fts5(
     body, content='messages', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
   );
   CREATE TRIGGER messages_fts_ai AFTER INSERT ON messages BEGIN
     INSERT INTO messages_fts(rowid, body) VALUES (new.id, new.body);
   END;
   CREATE TRIGGER messages_fts_ad AFTER DELETE ON messages BEGIN
     INSERT INTO messages_fts(messages_fts, rowid, body) VALUES ('delete', old.id, old.body);
   END;
   CREATE TRIGGER messages_fts_au AFTER UPDATE OF body ON messages BEGIN
     INSERT INTO messages_fts(messages_fts, rowid, body) VALUES ('delete', old.id, old.body);
     INSERT INTO messages_fts(rowid, body) VALUES (new.id, new.body);
   END;
   INSERT INTO messages_fts(messages_fts) VALUES ('rebuild');`,
  // 8: a channel's URL is its name (/channels/football), so names are unique. Any duplicate gets a suffix.
  `UPDATE channels SET name = name || '-' || rowid
     WHERE rowid NOT IN (SELECT MIN(rowid) FROM channels GROUP BY name);
   CREATE UNIQUE INDEX channels_name ON channels(name);`,
  // 9: voice → text requests (Muse), for the usage line on /settings. No text or audio is kept.
  `CREATE TABLE transcriptions (
     id         INTEGER PRIMARY KEY AUTOINCREMENT,
     created_at INTEGER NOT NULL,
     audio_ms   INTEGER NOT NULL,
     mode       TEXT NOT NULL,        -- 'note' | 'capture'
     ok         INTEGER NOT NULL,
     error      TEXT
   );
   CREATE INDEX transcriptions_time ON transcriptions(created_at);`,
  // 10: a message replaced by a new version (postMessage) leaves its id here, so a link to it
  // (/messages/<id>, e.g. from a to-do in a note) still finds the message it became.
  `CREATE TABLE message_moves (
     old_id INTEGER PRIMARY KEY,
     new_id INTEGER NOT NULL
   );`,
  // 11: #general was never used; drop it (a post to 'general' would create it again).
  `DELETE FROM reads WHERE channel_id = 'general';
   DELETE FROM channels WHERE id = 'general'
     AND NOT EXISTS (SELECT 1 FROM messages WHERE channel_id = 'general')
     AND NOT EXISTS (SELECT 1 FROM saved WHERE channel_id = 'general');`,
  // 12: a channel is a folder of notes (Feeds/<folder>/ in the notes vault); a post in it is a note
  // file, and its message row is that file's entry: note_id is the note ('Feeds/Football/2026-12-14'),
  // job_hash the hash of the text its job last wrote there, to tell my edits from the job's
  // (server/feeds.server.ts).
  `ALTER TABLE channels ADD COLUMN folder TEXT;
   CREATE UNIQUE INDEX channels_folder ON channels(folder) WHERE folder IS NOT NULL;
   ALTER TABLE messages ADD COLUMN note_id TEXT;
   ALTER TABLE messages ADD COLUMN job_hash TEXT;
   CREATE UNIQUE INDEX messages_note ON messages(note_id) WHERE note_id IS NOT NULL;`,
  // 13: a channel's folder is its full path in the vault ('Feeds/Football'), since Daily/ is a
  // channel too (#daily, my daily notes).
  `UPDATE channels SET folder = 'Feeds/' || folder WHERE folder IS NOT NULL;
   INSERT INTO channels (id, name, icon, label, folder, created_at)
     VALUES ('daily', 'daily', '📅', 'Daily', 'Daily', unixepoch() * 1000)
     ON CONFLICT(id) DO UPDATE SET folder = 'Daily';`,
  // 14: push notifications (server/push.server.ts): the devices that asked for them, and a 🔔 per
  // channel (on by default; #daily off: it's only my own posts).
  `CREATE TABLE push_subscriptions (
     id         INTEGER PRIMARY KEY,
     endpoint   TEXT NOT NULL UNIQUE,
     p256dh     TEXT NOT NULL,
     auth       TEXT NOT NULL,
     label      TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL,
     last_ok_at INTEGER,
     last_error TEXT,
     errors     INTEGER NOT NULL DEFAULT 0
   );
   ALTER TABLE channels ADD COLUMN push INTEGER NOT NULL DEFAULT 1;
   UPDATE channels SET push = 0 WHERE id = 'daily';`,
  // 15: threads (server/threads.server.ts): each thread's read marker, apart from its channel's.
  `CREATE TABLE thread_reads (
     thread_id    INTEGER PRIMARY KEY,
     last_read_id INTEGER NOT NULL DEFAULT 0
   );`,
  // 16: emoji reactions on messages (mine: one of each emoji per message), and reminders: a post
  // snoozed until due_at comes back unread then, with a push (server/reminders.server.ts). Both
  // move to a new version of their message (postMessage).
  `CREATE TABLE reactions (
     message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
     emoji      TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     PRIMARY KEY (message_id, emoji)
   );
   CREATE TABLE reminders (
     message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
     due_at     INTEGER NOT NULL,
     fired_at   INTEGER,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX reminders_due ON reminders(due_at);`,
  // 17: drafts (server/drafts.server.ts): a reply typed in a thread and not sent yet, one per
  // thread, kept here so every device sees it (Drafts in the sidebar). Moves to a new version of
  // the post (postMessage).
  `CREATE TABLE drafts (
     thread_id  INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
     body       TEXT NOT NULL,
     updated_at INTEGER NOT NULL
   );`,
  // 18: Read later titles from the page (server/link-titles.server.ts): page_title is the page's own
  // title (og:title, <title>, YouTube oEmbed), shown over the guessed title; title_checked_at says
  // the page was looked up (a failed lookup isn't repeated).
  `ALTER TABLE saved ADD COLUMN page_title TEXT;
   ALTER TABLE saved ADD COLUMN title_checked_at INTEGER;`,
  // 19: each channel's avatar tint (lib/avatar-hue.ts), shared by its bot's avatar. The channels so far
  // are spread evenly round the wheel by age; a new one takes the widest gap left (messages.server.ts).
  `ALTER TABLE channels ADD COLUMN hue INTEGER;
   UPDATE channels SET hue = (
     SELECT (r.rn - 1) * 360 / r.n FROM (
       SELECT id, ROW_NUMBER() OVER (ORDER BY created_at, rowid) AS rn, COUNT(*) OVER () AS n FROM channels
     ) r WHERE r.id = channels.id
   );`,
  // 20: timed to-dos' notifications already sent (server/todo-alerts.server.ts), so each goes once.
  // The key is the to-do's day, time, lead and words: moved to another time, it notifies again.
  `CREATE TABLE todo_alerts (
     key     TEXT PRIMARY KEY,
     sent_at INTEGER NOT NULL
   );`,
  // 21: the side panel's order (server/stars.server.ts). channels.position: where a channel sits in
  // Channels, set when you drag one or move it to the top; NULL (a channel made since) goes after the
  // placed ones, by age. stars: the Starred section on top, channels (by id), folders and notes (by
  // path), in the order dragged. Pinned channels become the first stars; channels.pinned is left unused.
  `ALTER TABLE channels ADD COLUMN position INTEGER;
   UPDATE channels SET position = (
     SELECT r.rn FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY created_at, rowid) AS rn FROM channels) r
     WHERE r.id = channels.id
   );
   CREATE TABLE stars (
     kind     TEXT NOT NULL CHECK (kind IN ('channel', 'folder', 'note')),
     ref      TEXT NOT NULL,
     position INTEGER NOT NULL,
     PRIMARY KEY (kind, ref)
   );
   INSERT INTO stars (kind, ref, position)
     SELECT 'channel', id, ROW_NUMBER() OVER (ORDER BY created_at, rowid) FROM channels WHERE pinned = 1;`,
  // 22: who changed each note (server/note-changes.server.ts). note_state: the hash last seen of each
  // note, what the index walk compares with (so a change while Nocha was down is found). note_changes:
  // one row a change, put down to a writer. writer_sessions: what outside writers (job runs, replies,
  // Claude in Nocha) said they'd write, and when (POST /api/writers).
  `CREATE TABLE note_state (
     note_id TEXT PRIMARY KEY,
     hash    TEXT NOT NULL
   );
   CREATE TABLE note_changes (
     id      INTEGER PRIMARY KEY AUTOINCREMENT,
     note_id TEXT NOT NULL,
     author  TEXT NOT NULL,
     via     TEXT NOT NULL,
     at      INTEGER NOT NULL,
     summary TEXT NOT NULL
   );
   CREATE INDEX note_changes_note ON note_changes (note_id, at);
   CREATE TABLE writer_sessions (
     id         INTEGER PRIMARY KEY AUTOINCREMENT,
     author     TEXT NOT NULL,
     via        TEXT NOT NULL,
     places     TEXT NOT NULL,
     started_at INTEGER NOT NULL,
     ended_at   INTEGER
   );
   CREATE INDEX writer_sessions_time ON writer_sessions (started_at);`,
  // 23: the version of each note I last saw (server/notes-new.server.ts): opened, written by me, or
  // marked read in Catch up. Its text too, to show the lines added since. A note someone else changed
  // after that is new (a Catch up card for its folder).
  `CREATE TABLE note_seen (
     note_id TEXT PRIMARY KEY,
     hash    TEXT NOT NULL,
     body    TEXT NOT NULL,
     seen_at INTEGER NOT NULL
   );`,
  // 24: the notifications Nocha sent that have nowhere else to live: to-do alerts, reminders, tests
  // (server/notifications.server.ts), for the /notifications page. ref: the to-do's note and words
  // (JSON), to tell later whether it's still open; seen_at: when the page was opened after it.
  `CREATE TABLE notifications (
     id      INTEGER PRIMARY KEY AUTOINCREMENT,
     kind    TEXT NOT NULL CHECK (kind IN ('todo', 'reminder', 'test')),
     title   TEXT NOT NULL,
     body    TEXT NOT NULL,
     url     TEXT NOT NULL,
     ref     TEXT,
     sent_at INTEGER NOT NULL,
     seen_at INTEGER
   );
   CREATE INDEX notifications_sent ON notifications (sent_at);`,
  // 25: link previews (server/link-previews.server.ts): what each page says it is (its og: title,
  // description, picture and site), fetched once in the background; ok = 0 for a page that gave
  // nothing (tried again after a week).
  `CREATE TABLE link_previews (
     url         TEXT PRIMARY KEY,
     ok          INTEGER NOT NULL,
     title       TEXT,
     description TEXT,
     image       TEXT,
     site        TEXT,
     fetched_at  INTEGER NOT NULL
   );`,
  // 26: Read later's states: archived (put away without reading) and a reminder
  // (the link comes back on top, with a push, at remind_at; reminded_at: the push went).
  `ALTER TABLE saved ADD COLUMN archived_at INTEGER;
   ALTER TABLE saved ADD COLUMN remind_at INTEGER;
   ALTER TABLE saved ADD COLUMN reminded_at INTEGER;`,
  // 27: notifications read one by one (server/notifications.server.ts), as an inbox: read_at, set by a
  // tap, the page's menu or Mark all read, or by reading what it was about (target: m:<post id>,
  // later:<saved id>, note:<note id>). The ones the page had already shown count as read.
  `ALTER TABLE notifications ADD COLUMN target TEXT;
   ALTER TABLE notifications ADD COLUMN read_at INTEGER;
   UPDATE notifications SET read_at = seen_at;
   UPDATE notifications SET target = 'm:' || substr(url, 4) WHERE kind = 'reminder' AND url LIKE '/m/%';
   UPDATE notifications SET target = 'note:' || json_extract(ref, '$.noteId') WHERE kind = 'todo' AND ref IS NOT NULL;
   CREATE INDEX notifications_target ON notifications (target);`,
  // 28: a post by its note, as links write it (any case: todos.server.ts messageOfNote); the index
  // above is by exact name, which a NOCASE lookup can't use.
  `CREATE INDEX messages_note_nocase ON messages (note_id COLLATE NOCASE) WHERE note_id IS NOT NULL;`,
  // 29: the app's own writer was called 'hub' before it was named Nocha.
  `UPDATE note_changes SET via = 'nocha' WHERE via = 'hub';
   UPDATE note_changes SET author = 'nocha' WHERE author = 'hub';
   UPDATE writer_sessions SET via = 'nocha' WHERE via = 'hub';
   UPDATE writer_sessions SET author = 'nocha' WHERE author = 'hub';`,
  // 30: thread replies kept too (kind 'reply', target thread:<post id>): a reply's push swiped away
  // left only the Threads row's count. SQLite can't change a CHECK, so the table is rebuilt.
  `CREATE TABLE notifications_new (
     id      INTEGER PRIMARY KEY AUTOINCREMENT,
     kind    TEXT NOT NULL CHECK (kind IN ('todo', 'reminder', 'test', 'reply')),
     title   TEXT NOT NULL,
     body    TEXT NOT NULL,
     url     TEXT NOT NULL,
     ref     TEXT,
     sent_at INTEGER NOT NULL,
     seen_at INTEGER,
     target  TEXT,
     read_at INTEGER
   );
   INSERT INTO notifications_new (id, kind, title, body, url, ref, sent_at, seen_at, target, read_at)
     SELECT id, kind, title, body, url, ref, sent_at, seen_at, target, read_at FROM notifications;
   DROP TABLE notifications;
   ALTER TABLE notifications_new RENAME TO notifications;
   CREATE INDEX notifications_sent ON notifications (sent_at);
   CREATE INDEX notifications_target ON notifications (target);`,
  // 31: when Nocha stored each message, which created_at isn't (a job may date its post earlier): a
  // Mark all read sent late (server/late.server.ts) leaves what was stored after it was asked for.
  // Older messages have none: their created_at stands in.
  `ALTER TABLE messages ADD COLUMN stored_at INTEGER;`,
  // 32: who posts in a channel, when it isn't the channel itself: a job's agent (lib/jobs.py), sent
  // as channelInfo.bot. Its posts and answers are shown as the agent; null: as the channel.
  `ALTER TABLE channels ADD COLUMN bot_label TEXT;
   ALTER TABLE channels ADD COLUMN bot_icon TEXT;`,
  // 33: signing in from outside (Funnel) with a passkey: server/auth.server.ts. A session and a pairing
  // code are kept as the hash of their token, never the token.
  `CREATE TABLE passkeys (
     id           TEXT PRIMARY KEY,     -- the credential's id (base64url)
     public_key   BLOB NOT NULL,
     counter      INTEGER NOT NULL DEFAULT 0,
     transports   TEXT NOT NULL DEFAULT '[]',
     rp_id        TEXT NOT NULL,        -- the name it was made at: nocha.tail1234.ts.net
     name         TEXT NOT NULL,        -- the device's, e.g. iPhone
     created_at   INTEGER NOT NULL,
     last_used_at INTEGER
   );
   CREATE TABLE sessions (
     token_hash   TEXT PRIMARY KEY,
     passkey_id   TEXT NOT NULL REFERENCES passkeys(id) ON DELETE CASCADE,
     created_at   INTEGER NOT NULL,
     last_seen_at INTEGER NOT NULL,
     expires_at   INTEGER NOT NULL
   );
   CREATE INDEX sessions_passkey ON sessions (passkey_id);
   CREATE TABLE pair_codes (
     code_hash  TEXT PRIMARY KEY,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL,
     used_at    INTEGER
   );`,
  // The sign-in a device's notifications belong to (sessions.token_hash; null: this computer, which needs
  // none): they stop with it (push.server.ts). From before: unknown ('', so silent) until the device opens
  // Nocha again and says so (lib/push.ts syncPush).
  `ALTER TABLE push_subscriptions ADD COLUMN session_hash TEXT;
   UPDATE push_subscriptions SET session_hash = '';`,
  // A device is a sign-in, with a name of its own: several can share one passkey (iCloud syncs them).
  `ALTER TABLE sessions ADD COLUMN name TEXT NOT NULL DEFAULT '';
   UPDATE sessions SET name = COALESCE((SELECT p.name FROM passkeys p WHERE p.id = passkey_id), '');`,
  // A channel's newest post (the sidebar asks for every channel, on each load), without reading its posts.
  `CREATE INDEX messages_channel_newest ON messages (channel_id, created_at) WHERE thread_id IS NULL AND hidden_at IS NULL;`,
  // #daily notifies like any channel: your own posts never do, but an agent's answer under a day should.
  `UPDATE channels SET push = 1 WHERE id = 'daily';`,
  // The DM with the default agent was the channel 'claude': dm-nocha now, as every agent's is
  // dm-<agent> (lib/dm.ts). Its folder moves after, on start (agent.server.ts moveOldDmFolder).
  // Message meta.agent 'claude' stays: it says who answers, not where.
  `PRAGMA defer_foreign_keys = ON;
   UPDATE channels SET id = 'dm-nocha', name = 'dm-nocha', label = 'Assistant', icon = '🤖' WHERE id = 'claude';
   UPDATE messages SET channel_id = 'dm-nocha' WHERE channel_id = 'claude';
   UPDATE messages SET author = 'dm-nocha' WHERE author = 'claude';
   UPDATE reads SET channel_id = 'dm-nocha' WHERE channel_id = 'claude';
   UPDATE saved SET channel_id = 'dm-nocha' WHERE channel_id = 'claude';
   UPDATE stars SET ref = 'dm-nocha' WHERE kind = 'channel' AND ref = 'claude';
   UPDATE note_changes SET author = 'dm-nocha' WHERE author = 'claude';
   UPDATE writer_sessions SET author = 'dm-nocha' WHERE author = 'claude';`,
  // A notification I marked unread myself (server/notifications.server.ts): a to-do alert whose
  // to-do is settled isn't read again on its own.
  `ALTER TABLE notifications ADD COLUMN kept_unread INTEGER NOT NULL DEFAULT 0;`,
  // 31: what an hour cost with the provider that wrote it out (USD), now that there's a choice.
  `ALTER TABLE transcriptions ADD COLUMN price REAL;`,
  // What Nocha moved to the notes' .trash/ (server/trash.server.ts): where it was, and its posts and
  // stars (JSON), to restore it as it was.
  `CREATE TABLE trash (
     name       TEXT PRIMARY KEY,
     from_path  TEXT NOT NULL,
     deleted_at INTEGER NOT NULL,
     posts      TEXT NOT NULL,
     stars      TEXT NOT NULL
   );`,
  // Next: #daily is the Journal. Its id stays (jobs post to it); a channel that had the name moves over.
  `UPDATE channels SET name = 'journal-' || abs(random() % 100000) WHERE name = 'journal' AND id != 'daily';
   UPDATE channels SET name = 'journal', label = 'Journal' WHERE id = 'daily';`,
  // One notification per thread for its replies (server/notifications.server.ts): the older rows go.
  `DELETE FROM notifications WHERE kind = 'reply' AND id NOT IN
     (SELECT MAX(id) FROM notifications WHERE kind = 'reply' GROUP BY target);`,
  // "Remind me" on a note that isn't a post (server/reminders.server.ts), by its path.
  `CREATE TABLE note_reminders (
     note_id  TEXT PRIMARY KEY,
     due_at   INTEGER NOT NULL,
     fired_at INTEGER
   );`,
  // Link previews taken off a message with their ✕ (server/link-previews.server.ts). Moves to a new
  // version of its message (postMessage).
  `CREATE TABLE hidden_previews (
     message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
     url        TEXT NOT NULL,
     PRIMARY KEY (message_id, url)
   );`,
  // A link shared from another app (server/later.server.ts saveLink) is on Read later with no channel.
  `CREATE TABLE saved_new (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     kind        TEXT NOT NULL CHECK (kind IN ('todo', 'read')),
     message_id  INTEGER REFERENCES messages(id) ON DELETE SET NULL,
     channel_id  TEXT REFERENCES channels(id),
     body        TEXT,
     url         TEXT,
     title       TEXT,
     created_at  INTEGER NOT NULL,
     done_at     INTEGER,
     page_title  TEXT,
     title_checked_at INTEGER,
     archived_at INTEGER,
     remind_at   INTEGER,
     reminded_at INTEGER
   );
   INSERT INTO saved_new SELECT id, kind, message_id, channel_id, body, url, title, created_at, done_at,
     page_title, title_checked_at, archived_at, remind_at, reminded_at FROM saved;
   DROP TABLE saved;
   ALTER TABLE saved_new RENAME TO saved;
   CREATE UNIQUE INDEX saved_todo ON saved(message_id) WHERE kind = 'todo';
   CREATE UNIQUE INDEX saved_read ON saved(url) WHERE kind = 'read';
   CREATE INDEX saved_kind ON saved(kind, done_at, created_at);`,
  // A saved link's text, kept as a note (server/article.server.ts): that note's id.
  'ALTER TABLE saved ADD COLUMN article TEXT;',
  // Notes and channel folders that went missing outside Nocha (server/feeds.server.ts): the post of each, to
  // come back with it (hidden_at: as it was before), and the channels not listed meanwhile.
  `CREATE TABLE gone_posts (
     note_id    TEXT PRIMARY KEY,
     message_id INTEGER NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
     hidden_at  INTEGER
   );
   CREATE TABLE gone_channels (
     channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
     gone_at    INTEGER NOT NULL
   );`,
  // What Nocha renamed notes to (server/note-moves.server.ts).
  'CREATE TABLE note_moves (from_id TEXT PRIMARY KEY, to_id TEXT NOT NULL); CREATE INDEX note_moves_to ON note_moves (to_id);',
  // Changes the page may send twice, by their key (server/once.server.ts).
  'CREATE TABLE sent_changes (key TEXT PRIMARY KEY, at INTEGER NOT NULL, result TEXT NOT NULL); CREATE INDEX sent_changes_at ON sent_changes (at);',
  // To-do alerts already sent, at the calendar's address since its view and day are in the path (lib/calendar-link.ts).
  `UPDATE notifications SET url = '/calendar/day/' || substr(url, 25, 10) || '?open=' || substr(url, 41)
   WHERE url LIKE '/calendar?view=day&date=____-__-__&open=%';`,
  // #general, which several jobs shared, is gone: what was saved from a post that left it goes with the post,
  // and the channel goes unless something is still in it.
  `UPDATE saved SET channel_id = (SELECT channel_id FROM messages WHERE id = saved.message_id)
     WHERE channel_id = 'general' AND message_id IS NOT NULL;
   DELETE FROM stars WHERE kind = 'channel' AND ref = 'general'
     AND NOT EXISTS (SELECT 1 FROM messages WHERE channel_id = 'general')
     AND NOT EXISTS (SELECT 1 FROM saved WHERE channel_id = 'general');
   DELETE FROM reads WHERE channel_id = 'general'
     AND NOT EXISTS (SELECT 1 FROM messages WHERE channel_id = 'general')
     AND NOT EXISTS (SELECT 1 FROM saved WHERE channel_id = 'general');
   DELETE FROM channels WHERE id = 'general'
     AND NOT EXISTS (SELECT 1 FROM messages WHERE channel_id = 'general')
     AND NOT EXISTS (SELECT 1 FROM saved WHERE channel_id = 'general');`,
  // Notes I opened, for Recent (server/recent-notes.server.ts); to start with, those I last wrote in. And who
  // changed what lately, without reading every change.
  `CREATE TABLE note_opened (
     note_id   TEXT PRIMARY KEY,
     opened_at INTEGER NOT NULL
   );
   INSERT INTO note_opened (note_id, opened_at)
     SELECT note_id, MAX(at) FROM note_changes WHERE author = 'me' AND note_id NOT LIKE '%/Threads/%' GROUP BY note_id ORDER BY MAX(at) DESC LIMIT 200;
   CREATE INDEX note_changes_at ON note_changes (at);`,
  // My own sections in the side panel, and what's in each (server/sections.server.ts).
  `CREATE TABLE sections (
     id       INTEGER PRIMARY KEY AUTOINCREMENT,
     name     TEXT NOT NULL,
     position INTEGER NOT NULL
   );
   CREATE TABLE section_items (
     section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
     kind       TEXT NOT NULL CHECK (kind IN ('channel', 'folder', 'note')),
     ref        TEXT NOT NULL,
     position   INTEGER NOT NULL,
     PRIMARY KEY (section_id, kind, ref)
   );`,
  // Links tagged #later in the Journal (server/later-tags.server.ts); added: the tag put it on Read later.
  `CREATE TABLE later_tags (
     note_id TEXT NOT NULL,
     url     TEXT NOT NULL,
     added   INTEGER NOT NULL,
     PRIMARY KEY (note_id, url)
   );`,
  // The lines with a link tagged #later as a change left the note (JSON), so each is put down to who wrote it. Null: from before.
  `ALTER TABLE note_changes ADD COLUMN later TEXT;`,
  // Notifications kept are what came due (the Reminders page): thread replies are on Threads & DMs only, and a test says nothing.
  `DELETE FROM notifications WHERE kind IN ('reply', 'test');`,
  // What I wrote in each note, by day, for Activity (server/activity.server.ts); kept for good. words: added less
  // taken away; null: from before they were counted, when only which notes I changed is known (not my questions to
  // an agent, which are messages).
  `CREATE TABLE written (
     day     TEXT NOT NULL,
     note_id TEXT NOT NULL,
     words   INTEGER,
     pasted  INTEGER NOT NULL DEFAULT 0,
     at      INTEGER NOT NULL,
     PRIMARY KEY (day, note_id)
   );
   INSERT INTO written (day, note_id, at)
     SELECT date(at / 1000, 'unixepoch', 'localtime') AS day, note_id, MAX(at) FROM note_changes
     WHERE author = 'me' AND via != 'tidy' AND note_id NOT LIKE '%/Threads/%'
       AND summary NOT IN ('deleted', 'changed spacing') AND summary NOT LIKE 'moved from %'
       AND note_id NOT IN (SELECT note_id FROM messages WHERE note_id IS NOT NULL AND author = 'me' AND json_extract(meta, '$.agent') IS NOT NULL)
     GROUP BY day, note_id;`,
  // Posts read, or unread again, one by one (Catch up's list), where that isn't what their channel's cursor (reads) says.
  `CREATE TABLE post_reads (
     message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
     read       INTEGER NOT NULL
   );`,
  // A project's identity survives changes to the sidebar. Folder paths are also the agent's grants.
  `CREATE TABLE projects (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     folder TEXT NOT NULL UNIQUE COLLATE NOCASE,
     overview TEXT NOT NULL,
     channel TEXT NOT NULL UNIQUE REFERENCES channels(id) ON DELETE CASCADE,
     section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL
   );`,
  // NULL while active. An archived project remembers only jobs it paused.
  `ALTER TABLE projects ADD COLUMN archived_jobs TEXT;`,
  // Turning memory off keeps the note and its location. Existing projects start with it off.
  `ALTER TABLE projects ADD COLUMN memory TEXT;
   ALTER TABLE projects ADD COLUMN remember INTEGER NOT NULL DEFAULT 0;`,
  // Hiding a project section preserves its contents independently of archiving.
  `ALTER TABLE projects ADD COLUMN in_sidebar INTEGER NOT NULL DEFAULT 1;`,
  `ALTER TABLE projects ADD COLUMN description TEXT NOT NULL DEFAULT '';`,
  PROJECT_REFS,
  // The text of notes as I last saw them is in a database of its own now (openSeen, below).
  `DROP TABLE note_seen;`,
]

/** The tables as they are: what bin/nocha's rollback compares too (same_tables). */
const tablesOf = (db: Database.Database) =>
  JSON.stringify(db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all())

/**
 * Brings the database up to this code's version. One made by a newer Nocha is opened only if that one
 * changed no tables since (as after a rollback): each migration that does is noted in the settings
 * (tables_changed), so older code knows to stop instead of writing to tables it doesn't understand.
 */
export function migrate(db: Database.Database, migrations: readonly string[] = MIGRATIONS) {
  const version = db.pragma('user_version', { simple: true }) as number
  const noted = () => Number(db.prepare("SELECT value FROM settings WHERE key = 'tables_changed'").pluck().get() ?? 0)
  if (version > migrations.length && noted() > migrations.length)
    throw new Error(
      `This database was made by a newer Nocha (version ${version}; this one knows ${migrations.length}). Update Nocha: it is left as it is.`,
    )
  let changed = 0
  for (let v = version; v < migrations.length; v++) {
    db.transaction(() => {
      const before = tablesOf(db)
      db.exec(migrations[v])
      if (migrations[v] === PROJECT_REFS) {
        const rows = db.prepare('SELECT id, name FROM projects ORDER BY id').all() as { id: number; name: string }[]
        const assign = db.prepare('UPDATE projects SET ref = ? WHERE id = ?')
        for (const p of rows) assign.run(freeProjectRef(db, p.name), p.id)
      }
      db.pragma(`user_version = ${v + 1}`)
      if (tablesOf(db) !== before) changed = v + 1
    })()
  }
  if (changed)
    db.prepare("INSERT INTO settings (key, value) VALUES ('tables_changed', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(changed))
}

// A reference is permanent. Renaming a project, its agent or its folder must not break old links.
// Nor may a new project take a deleted one's, unless it's the same folder's again.
export const GONE_REFS = 'project_refs_gone'
export const goneRefs = (db: Database.Database) =>
  JSON.parse((db.prepare('SELECT value FROM settings WHERE key = ?').pluck().get(GONE_REFS) as string | undefined) ?? '{}') as Record<string, string>

export function freeProjectRef(db: Database.Database, name: string, folder = '') {
  const gone = new Map(Object.entries(goneRefs(db)))
  const base = name.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'project'
  const used = db.prepare('SELECT 1 FROM projects WHERE ref = ?')
  let ref = base
  const kept = () => gone.has(ref) && gone.get(ref)!.toLowerCase() !== folder.toLowerCase()
  for (let n = 2; used.get(ref) || kept(); n++) ref = base + '-' + n
  return ref
}

/**
 * note_seen, each note as I last saw it, with its text: in state/notes-seen.db, attached, so a query here names it as any
 * other table. Apart, because scripts of jobs with the web may read nocha.db, but never the notes (lib/prepare.py), and
 * so the nightly dump has no copy of them. Gone (a restored space)? Every note counts as seen as it is then
 * (notes-new.server.ts seedOnce). True when it took the rows from nocha.db, where they were before.
 */
export function openSeen(db: Database.Database, file = path.join(ROOT, 'state', 'notes-seen.db')) {
  db.prepare('ATTACH ? AS seen').run(file)
  db.pragma('seen.journal_mode = WAL')
  const has = (schema: string, table: string) => db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE type = 'table' AND name = ?`).get(table) !== undefined
  const fresh = !has('seen', 'note_seen')
  db.exec('CREATE TABLE IF NOT EXISTS seen.note_seen (note_id TEXT PRIMARY KEY, hash TEXT NOT NULL, body TEXT NOT NULL, seen_at INTEGER NOT NULL)')
  if (has('main', 'note_seen')) {
    db.exec('INSERT OR REPLACE INTO seen.note_seen (note_id, hash, body, seen_at) SELECT note_id, hash, body, seen_at FROM main.note_seen')
    return true
  }
  if (fresh && has('main', 'settings')) db.exec("DELETE FROM main.settings WHERE key = 'note_seen_seeded'")
  return false
}

function open() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
  const db = new Database(DB_PATH)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  const moved = openSeen(db)
  migrate(db)
  // What was deleted stays in the file's free pages until then.
  if (moved) db.exec('VACUUM')
  // The Journal's folder is the daily notes' (nocha.toml's [folders]; migration 13 wrote the default, Daily).
  // A channel that folder had already leaves it, and its posts go to the Journal (feeds.server.ts syncFeeds).
  db.transaction(() => {
    db.prepare("UPDATE channels SET folder = NULL WHERE folder = ? COLLATE NOCASE AND id != 'daily'").run(folders().daily)
    db.prepare("UPDATE channels SET folder = ? WHERE id = 'daily'").run(folders().daily)
  })()
  return db
}

const g = globalThis as unknown as { __nochaDb?: Database.Database; __nochaStmts?: Map<string, Database.Statement>; __nochaExit?: boolean }
export const db = (g.__nochaDb ??= open())

/**
 * On SIGTERM/SIGINT the server stops taking requests and closes its connections within ~5 s, but
 * something may still keep Node running (a watcher, a socket), which made every stop wait for the
 * SIGKILL (docker stop's, after 10 s). So: exit once that's done, closing the database first. (Unref'd: it never delays an exit.)
 */
const EXIT_AFTER_MS = 7_000
if (!g.__nochaExit) {
  g.__nochaExit = true
  for (const sig of ['SIGTERM', 'SIGINT'] as const)
    process.once(sig, () =>
      setTimeout(() => {
        try {
          db.close()
        } catch {}
        process.exit(0)
      }, EXIT_AFTER_MS).unref(),
    )
}

/**
 * A prepared statement, made once per SQL text and reused (for queries run in loops). Don't call
 * .pluck()/.raw() on one: that would change it for every other use; write `stmt(sql, true)` instead.
 */
export function stmt(sql: string, pluck = false) {
  const key = (pluck ? 'pluck:' : '') + sql
  const stmts = (g.__nochaStmts ??= new Map())
  let s = stmts.get(key)
  if (!s) stmts.set(key, (s = pluck ? db.prepare(sql).pluck() : db.prepare(sql)))
  return s
}

/** A text's length as SQLite's substr counts it: an emoji is one, not two. */
export const sqlLength = (s: string) => [...s].length
