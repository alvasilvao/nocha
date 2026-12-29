# Nocha

How to install and run it: [docs/install.md](../docs/install.md).

- `src/server/*.server.ts`: database, posting + outbox, markdown (server only)
- `src/functions/*.ts`: server functions the pages call, a file per feature (`channels.ts`, `notes.ts`, `threads.ts`, ...). They
  check what they're given and call `src/server/`, which has the logic and the database (lint keeps it there, and `tests/import-loops.test.ts` its modules from importing each other in a circle). `src/lib/`: code that runs in the page or anywhere (no server functions)
- `src/routes/`: `__root.tsx` (layout + channel list), `index.tsx`, `channels.$channel.{-$thread}.tsx`, `dms.$agent.{-$thread}.tsx`, `notes.$.tsx`, `api/post.ts`, `api/upload.ts` and `api/file.$.ts` (pictures and files in the vault), `help.tsx` (every feature, explained: keep it up to date) (search, SQLite FTS5: `components/SidebarSearch.tsx`, `server/search.server.ts`)

## Message format (Nocha's only input)

Nocha knows nothing about jobs, their folders or their files. Anything that wants to appear
in Nocha sends messages in this format; producing it is the poster's job
(jobs do it in `lib/nocha_client.py`).

`POST /api/post` with `Content-Type: application/json`, or a `.json` file in `state/outbox/`
(delivered within 15 s while Nocha runs):

| Field | Type | |
|---|---|---|
| `channel` | string, **required** | Channel id. Created if missing. |
| `body` | string, **required** | Markdown. Raw HTML is shown as text; only http(s)/mailto links work. The first `# heading` is the preview line. |
| `channelInfo` | `{name?, icon?, label?, bot?}` | How the channel is shown: `~name`, emoji `icon`, bot display name `label`; `bot: {label?, icon?}`, who posts in it when not the channel itself (a job's agent): its posts and answers are shown as that. Updates the channel each time it's sent. |
| `author` | string | `me` or a bot id. Default: the channel id (the channel's own bot, shown with the channel's label and icon). |
| `authorName`, `authorIcon` | string | Override the author's name and avatar. |
| `threadId` | number | Reply in the thread of that message (its newest version, if a new one replaced it; a reply's own thread, if it's a reply). Must be a message in the same channel, else `400`. |
| `threadNote` | string | Or reply in the thread of the post that is this note (`Daily/2026-12-15`). Must be a post in the same channel, else `400`. Not with `threadId`. |
| `source` | string | Dedupe key, opaque to Nocha: one message per source. |
| `version` | string (or number) | Version of `source`. Same source + same version: nothing new (only `meta` is merged). New version: replaces the old message, as unread; its thread moves over. Needs `source`. |
| `meta` | object | Extra data kept with the message, e.g. `{"claudeSession": "<id>"}`. `{"web": true}`: its pictures from the web and link previews load by themselves; without it a picture waits for a tap and a link has no preview. |
| `createdAt` | number | Time in ms. Default: now. |
| `note` | string | Keep the post as a note: `<channel's folder>/<note>.md` in the notes vault (`Jobs/Football/2026-12-14.md`) (see below). A note's name can't hold `\ / : * ? " < > \| # ^ [ ]`. Not in a thread. |

### Channels are folders

Every folder of the notes vault starts as a plain folder. One shown as a channel is
tagged: a hidden `.channel` file in it, holding its channel's id (`channel: football-highlights`).
A tagged folder is a channel, and every note directly in it a post there (`server/feeds.server.ts`).
The daily notes' folder is the Journal (its channel's id is `daily`), tagged or not. A job's channel gets its folder in `Jobs/`, named after its label
(`Jobs/Football`) and tagged, with its first `note` post. Any other folder can be tagged: when it's
from its menu ("Show as channel", "Show as folder"). A channel can hold any number of posts a day.
A folder inside a channel's folder (its `Threads/`) is part of that channel, never a channel itself.
The files are the truth; their message rows are an index, so unread, threads, Catch up and search
work as for any message. Plain folders are notes only.

- Posts by jobs are read-only in channels; your own (the Journal) are edited in place, as on a note page.
- Edits to a post's note (yours in the channel, or any in Obsidian) change it in place and
  leave it read. A note you add to the folder is a post from you; deleting it takes it out of the
  channel; moving or renaming notes and folders keeps their posts, read state and threads.
- A folder you tag is a new channel (📁, named after the folder). Moved or renamed, it keeps its
  channel (the tag names it). Untagged, its notes stay and its channel goes; a job's channel and
  the Journal can't be untagged.
- A note in a channel's folder not named by a date (`Training plan`, not `2026-12-14`) is a standing
  note: pinned at the top of the channel, out of the timeline.
- All notes shows every folder; a channel's folder has a `~`, any other a `/`, and its notes open beside
  the list on a computer, as posts in the channel on a phone ("Open as note" for the note page, which links
  back: "Post in ~football").
- A new version of a post whose note you edited rewrites it, with your text kept folded at the end
  (`> [!quote]- Earlier version …`, newest first, at most 3) and `> [!info] Rewritten by …` on
  top. If you didn't edit it, it's simply replaced. Callouts show as in Obsidian.
- Posts without `note` (alerts) are messages only, as before.
- Replies in a thread on a post that's a note are also appended to `<folder>/Threads/<note>.md`
  (`server/thread-notes.server.ts`): a subfolder, so not a post. Nocha only appends to it.

Unknown fields or wrong types are rejected with `400 {"error": "..."}`, so a poster that
drifts from the format fails loudly instead of showing something odd.
Reply: `{"id": <message id>}`.

### [[Links]] open beside you

A `[[link]]` works wherever text is shown: in posts and thread replies (rendered as links by
`server/markdown.server.ts`, found by name anywhere in the vault, as Obsidian does), in to-dos, and
in the note editor. One rule for all of them (`hooks/use-open-note.ts`):
- On a computer (from 1024 px wide) the note opens in a pane beside the page (`?side=<slug>` on any
  page, `components/NoteSidePane.tsx`), editable, so you keep your place. It's the thread pane's
  slot: it replaces an open thread, and a thread replaces it. Links in it open in it, and ‹ steps
  back. "Open full" makes it the page; ✕ or Esc closes it.
- A link to a message (`/messages/<id>`, as a quote's last line has) opens its thread there too, at the line quoted
  (`?side=thread:<post id>#m<id>/<line>`, `components/ThreadSidePane.tsx`). On a phone, the message in its channel.
- On a phone, a link opens the note's page (‹ comes back). Cmd/Ctrl-click: the page (in a note's
  editor) or a new tab (a rendered link), as browsers do.
- A link to a note not written yet is dashed; clicking it makes the note, then opens it.

## Look and feel

Tailwind v4 + shadcn/ui (`src/components/ui`, add more with `npx shadcn@latest add <name>`).
Colours live only in `src/styles.css`: one block of variables per palette (`data-palette` on `<html>`),
with light and dark values via `light-dark()`. Components use the tokens (`bg-primary`,
`text-muted-foreground`, ...), never raw colours. Palette and mode are chosen in Settings → Appearance and stored
in the `settings` table, so the server renders them with the page. To add a palette: copy a block in
`styles.css`, add it to `PALETTES` in `src/lib/settings.ts` (and `THEME_COLOR`) and to `COLOURS` in
`scripts/make-icons.mjs`, and run that: each palette has its own icon.
