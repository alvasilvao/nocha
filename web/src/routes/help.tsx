import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { CircleHelp } from 'lucide-react'
import { Fragment, useEffect } from 'react'
import { OpenGettingStarted } from '#/components/GettingStarted'
import { LookAround } from '#/components/LookAround'
import { PaneHeader } from '#/components/PaneHeader'
import { SHORTCUTS, goShortcuts } from '#/components/QuickSwitcher'
import { COMMANDS } from '#/lib/commands'
import { CALENDAR_KEYS } from '#/lib/go-keys'
import { SEARCH_TIPS } from '#/lib/search-query'

// Help: what Nocha does and where to find it, one section per part. Opened from the logo's menu, the rail's ? (computer), Settings, the
// quick switcher ("Help"), ⌘/Ctrl+/ and /help. Keep it in step with what's built: a new feature
// gets its lines here (the shortcuts, commands and search filters come from their own lists). Agents read it as
// lib/help.md: after a change, `npm run help` writes that again (tests/help-text.test.tsx checks it).
export const Route = createFileRoute('/help')({
  head: () => ({ meta: [{ title: 'Help · Nocha' }] }),
  component: HelpPage,
})

type Section = { id: string; title: string; icon: string; body: React.ReactNode }

const K = ({ children }: { children: React.ReactNode }) => (
  <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs whitespace-nowrap">{children}</kbd>
)
const C = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded bg-muted px-1 py-0.5 text-[0.9em]">{children}</code>
)

const SECTIONS: Section[] = [
  {
    id: 'around',
    title: 'Getting around',
    icon: '🧭',
    body: (
      <ul>
        <li>
          New here? <Link to="/settings/{-$section}" params={{ section: 'welcome' }}>Welcome</Link> says what Nocha is, in a few lines (in Settings and the logo's menu, and on top of <b>Finish setting up</b>).
        </li>
        <li>
          <b>Getting started</b> is a channel with five short posts, each with something to try: reactions, to-dos, replies,
          your notes and the Journal. A new Nocha has it, with steps that go through it under <b>When you want</b> in Finish setting up, where each can be
          skipped. To remove it, hold it in the side panel (right-click on a computer). To have it (again), as a folder in your notes:
          <span className="mt-1.5 block"><OpenGettingStarted /></span>
        </li>
        <li>
          <b>Home</b> is the side panel: Threads &amp; DMs, Catch up, New in notes, Reminders, Drafts, the Journal, <b>Notes</b> (Starred, All notes), sections of your own, your <b>Starred</b> channels, then{' '}
          <b>Channels</b> and DM agents, until you put them in another order. On a phone it's the first tab; on a computer it's always on the left.
        </li>
        <li>
          <b>The signs:</b> <C>:</C> is a note (<C>::</C> is All notes), <C>/</C> a folder, <C>/:</C> a project, <C>~</C> a channel, <C>≈</C> a thread, <C>@</C> an agent and{' '}
          <C>_</C> the Journal and its days. <C>#</C> is only ever a tag. A page that lists one kind of thing has its sign: Catch up <C>~</C>, New in notes <C>:</C>, Threads &amp; DMs <C>≈@</C>. Nocha's logo
          is three of them, <C>: ~ @</C>.
        </li>
        <li>
          <b>Sections of your own:</b> <b>New section</b>, at the end of the side panel, puts the channels, folders and notes
          you want together under a name you choose. <b>Add to section…</b>, in the menu of any of them, does it from there.
          A channel shows only in its section; a DM, note or folder can be in several, and <b>DM agents</b> always has every agent. The section's <b>⋯</b> adds to it, orders
          it, renames it or deletes it, never what's in it.
        </li>
        <li>
          <b>Projects</b>, below the Journal, lists active and archived projects. Choose <b>New project</b> there, or <b>Create project…</b> in a folder’s menu, and tell Nocha what you’re working on. You can also describe a project in Nocha’s DM. Nocha can ask follow-up questions and propose an agent, an overview, notes and scheduled jobs. Reply with changes, or choose <b>Create project</b> under the latest plan to accept it. To fill in a form instead, choose <b>Set up by hand</b> on Projects or above the message. Without an AI to answer, <b>New project</b> opens the form.
          Each project has an agent, an overview and a folder. An existing folder keeps its notes and README.
          Agent names are unique across Nocha. The name is also its @mention. You can change it separately from the project name. The default agent is <C>@nocha</C>.
          The agent knows which folder is the project’s and works there. Like every agent, it can also use the rest of your notes and the web.
          Ask from a note in the folder to start a thread with that agent. Use <b>Rename or move…</b> in Nocha so the agent knows where the folder went.
        </li>
        <li>
          Type <C>/:</C> in a note or message to choose a project. Select a reference like <C>/:balcony-garden</C> to open it.
          In a question or reply, the answering agent uses the project README as background.
          Use <C>@</C> to ask an agent. The project reference stays the same when you rename the project.
        </li>
        <li>
          Select a project’s name, first in its section or on <b>Projects</b>, or choose <b>Open project</b> in its section menu to see the README and recent activity.
          Search <b>Conversations</b> for messages and replies. <b>Jobs</b> has what its agent does on a schedule, when each job runs next and its latest posts. The <b>To-dos</b> tab collects open checkboxes from the folder and its subfolders.
          Checking one updates its original note. In <b>Settings</b>, edit the project name and instructions without moving the folder or rewriting the README.
          If you move the folder outside Nocha, the project page asks where it is now. It can also make a deleted agent again, and <b>Overview note</b> in <b>Settings</b> chooses another overview.
        </li>
        <li>
          <b>Remove from sidebar</b> hides just the project section. You can still open the project from <b>Projects</b>. To bring the section back, turn on <b>Show in sidebar</b> in the project’s <b>Settings</b>.
        </li>
        <li>
          <b>Automatic memory</b> asks the agent to read an editable note in project chats and record confirmed decisions and preferences there.
          Turn it off in the project’s <b>Settings</b> to keep the note without automatic updates.
        </li>
        <li>
          <b>Archive project…</b> in the menu of the section or the project (long-press or right-click it, there or on <b>Projects</b>) hides the section and pauses its agent’s jobs. Your notes and conversations stay in place.{' '}
          To bring it back, choose <b>Restore project…</b> in its menu on <b>Projects</b>. Jobs you give its agent meanwhile wait too. Only jobs paused by archiving resume.
        </li>
        <li>
          <b>Delete project…</b>, in the project’s menu, removes a project’s page and sidebar section. Its notes, conversations, agent and jobs stay.
        </li>
        <li>
          <b>Your own order:</b> on a computer, drag a row of Channels, Starred or a section to where you want it, also into another section, and a
          section, or Starred, Channels or DM agents, by its name. A channel, agent, folder or note dropped on <b>Starred</b> is starred. On a phone, use <b>Edit order</b>, beside the list's name or in the section's <b>⋯</b>, and{' '}
          <b>Move sections</b>, in the <b>⋯</b> or on holding the name of Starred or Channels.
        </li>
        <li>
          The tabs (Home, Journal, Projects, Agents, Calendar, To-do, Read later, Search) can be put in any order, and all but Home taken out, in <Link to="/settings/{-$section}" params={{ section: 'appearance' }} hash="tab-bar">Settings → Appearance</Link>:
          long-press one (right-click on a computer) and pick <b>Reorder tabs</b>.
          On a phone, swipe sideways to go to the tab beside this one, and swipe in from the left edge to go back. The Nocha sign left of the back arrow goes straight to Home.
          Tapping the tab you're already on scrolls back to the top (Journal: to today; Search: to its box, with the keyboard open).
        </li>
        <li>
          Two menus: <b>Nocha's logo</b> is how this Nocha runs (phone and devices, AI, voice, housekeeping, Help), and{' '}
          <b>your emoji</b> is you (profile, appearance, notifications).
        </li>
        <li>
          <b>Jump to anything:</b> <K>⌘/Ctrl K</K> opens the quick switcher. Type a few letters of a channel, folder, note or
          place (letters in order work too: <C>fbh</C> finds football-highlights), then ↑↓ and ↵. Nocha’s own places, like Reminders and Read later, come first.{' '}
          <b>Write</b> and <b>Speak</b> are there too: the + box, or recording at once.
        </li>
        <li>
          The round <b>+</b> (bottom right on a phone, in the rail on a computer) adds a note or a to-do, typed or spoken.
        </li>
      </ul>
    ),
  },
  {
    id: 'channels',
    title: 'Channels and posts',
    icon: '~',
    body: (
      <ul>
        <li>
          Every job posts in its own channel, and the <b>Journal</b> holds your daily notes, in the folder and with the names your Obsidian gives them (or as you choose in Settings → Notes). A channel is a folder in your
          notes and each post is a note in it. Any folder can become a channel from its menu (“Show as channel”).
        </li>
        <li>
          Make a channel for things that <b>arrive over time</b> and that you want to catch up on or answer: a job’s
          results, meeting notes, a journal, clippings. What you keep coming back to and rewriting (a person, a project
          plan, a list) works better as a plain note, linked with <C>[[…]]</C>. A job keeps its own such notes in{' '}
          <C>Notes/</C> inside its channel’s folder.
        </li>
        <li>
          Unread channels are bold, with a count when there's more than one new post. A line marks where the new posts start. Opening a channel marks it
          read. Long-press a channel (right-click on a computer) for <b>Mark read / Mark unread</b>, <b>Star</b>,
          <b> Move to top</b>, mute 🔕 (counted apart, left out of Catch up and the app badge) and its 🔔 push notifications.
          Its agents and jobs are there too: each opens on the Agents page. The panel’s other rows and headings have a menu the same way, and so do the places down the left on a computer and the rows of every list: Catch up, Reminders, Drafts, Trash.
        </li>
        <li>
          <b>Catch up</b> shows what’s new a channel at a time, as cards: <b>Mark read</b> or <b>Keep unread</b>, or swipe the card right or left. <b>Undo</b> goes back a card and makes it
          unread again. After the last one, or with nothing new, comes the list (<b>See all posts</b> gets there sooner): the posts of every channel that isn’t muted, by day, for 30 days,
          new ones bold with a dot. Open one there to read it and its thread beside the list, which marks just that one read; or use the button on its row. On a card with one new post, the reply box is right
          there; with several, <b>Reply</b> under each opens it; the answer comes in Threads &amp; DMs. A tap on the post opens its thread, and leaves the channel unread.
        </li>
        <li>
          On a phone, drag down from the reply box, or tap a post, to put the keyboard away. What you typed stays there.
        </li>
        <li>
          <b>New in notes</b> shows notes someone else changed (a job, an agent, Obsidian), one run at a time: who, when, what it did in a sentence, and
          each note's lines that are new, gone or reworded (before and after). What a post already told you isn't repeated there (a lesson's topic note updated with it), nor
          the copies in Archive/. It has the same <b>Undo</b>, and then its own list (<b>See all updates</b>): 30 days of runs, those
          with something you haven’t seen bold with a dot. A run of several notes unfolds to them, and opening a note marks it seen.
        </li>
        <li>
          The box under a channel’s last post replies to that post, in its thread. For an older one, tap it to open its thread.
        </li>
        <li>A note in a channel's folder that isn't named by a date (“Training plan”) is pinned at the top of the channel.</li>
        <li>
          Your own days in the Journal can be edited right there, like a note. Posts by jobs can't be edited. When a job
          writes a new version of a post you edited, your text is kept, folded, at the end.
        </li>
        <li>
          <b>Link previews:</b> a post with one or two links shows a card for each (the page's title, a line about it,
          its picture); ✕ takes one off. A post with more links is left as it is.
        </li>
      </ul>
    ),
  },
  {
    id: 'menu',
    title: 'The message menu',
    icon: '👆',
    body: (
      <ul>
        <li>
          Long-press a message (right-click on a computer) for its menu: reactions on top, then <b>Reply in thread</b>,{' '}
          <b>Remind me</b>, <b>Add to To-do</b>, <b>Copy link to message</b>, <b>Copy text</b>, <b>Select text</b> and more.
          What you press on changes the menu: a link gives <b>Save to Read later</b> and <b>Copy link address</b>, and an
          item in a job's post (a <C>###</C> heading) gives <b>To-do for this item</b> and <b>Ask about this item</b>.
        </li>
        <li>
          <b>Remind me</b> snoozes a post: in 1 or 3 hours, this evening, tomorrow morning, next week, or a time you pick.
          When it's due you get a push, and the post counts as unread until you see it.
        </li>
        <li>Select some text in a post or a note and a <b>Quote</b> button appears, to quote it in another note. The quote ends with a link to where it came from, and a click anywhere on the quote goes there: on a computer it opens beside the page, at that line.</li>
      </ul>
    ),
  },
  {
    id: 'threads',
    title: 'Threads and talking to agents',
    icon: '💬',
    body: (
      <ul>
        <li>
          Any post takes replies. On a post from a job's run, its agent answers your reply: it picks up the same
          conversation the post came from. On any other, like a day of the Journal, Nocha answers. Type @ to ask another
          agent. You can stop or retry an answer.
          Your message shows how it's going: ⏳ waiting, 👀 working on it, ✅ done (nothing to add), ✋ it needs your
          answer, ⚠️ it failed (tap to try again).
        </li>
        <li>
          <b>Threads &amp; DMs</b> lists your conversations by day, new answers bold with a dot (the agent has one too); the tabs on top show only one kind, and <b>Drafts</b> lists replies you started and didn't send.
          Opening a thread marks it read. Long-press it in the list (right-click on a computer) for{' '}
          <b>Mark read / Mark unread</b>, or a reply in it for <b>Mark unread from here</b>.
          The <b>⋯</b> on top of an open thread has the same as its row in the list, and <b>Copy link</b>, the thread's own address.
          A draft follows you between devices.
        </li>
        <li>
          Under <b>DM agents</b> on Home, each agent answers anything you ask in the box at the bottom (who it is and its jobs are at the top, or tap its name):{' '}
          <b>Nocha</b> (your default agent) and every one you make. It can use all your notes, the web and your connectors,
          and knows its jobs and their latest posts; its answer comes in the thread. Ask it to change one of its jobs (what it does, its instructions,
          when it runs) and it does, as a thread under the job's post would. Its own name, icon and instructions are on the
          Agents page.
        </li>
        <li>
          <K>⌘/Ctrl Enter</K> sends. On a phone, return starts a new line and ➤ sends.
        </li>
      </ul>
    ),
  },
  {
    id: 'commands',
    title: 'Slash commands',
    icon: '/',
    body: (
      <>
        <p>
          In a reply box or the Ask Nocha box, start with <C>/</C> to pick a command (↑↓, Tab or ↵). Sending it runs
          the command instead of sending the text.
        </p>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          {COMMANDS.map((c) => (
            <div key={c.name} className="contents">
              <dt>
                <C>
                  /{c.name}
                  {c.args && ` ${c.args}`}
                </C>
              </dt>
              <dd className="text-muted-foreground">
                {c.what}
                {c.thread && ' (in a thread)'}
              </dd>
            </div>
          ))}
        </dl>
      </>
    ),
  },
  {
    id: 'notes',
    title: 'Notes',
    icon: '📝',
    body: (
      <ul>
        <li>
          Your notes are plain Markdown files, the same vault Obsidian opens, and the files are the truth. They save as
          you type. If a note changed somewhere else while you were writing, you choose which version to keep.
        </li>
        <li>
          <C>[[Another note]]</C> links to a note (type <C>[[</C> for suggestions). On a computer the note opens
          beside the page, as one picked in <b>All notes</b>, <b>Starred</b>, <b>Search</b> or a tag's page does, so the list stays.
          <b> Open full</b> there, or a double-click in the list, gives it the whole page, and <b>Exit full</b> puts it back beside the list; <K>Esc</K> closes it. A link to a note that doesn't exist yet is dashed, and clicking it makes the note.{' '}
          <C>#tags</C> have their own pages, and <b>Tags</b>, over a tag’s name there or in <C>⌘/Ctrl K</C>, lists them all.
        </li>
        <li>
          In a note or a post, an underlined link opens beside the page on a computer; one with a : before it is a note, one with a small ↗ a website, in a
          new tab. Long-press any of them (right-click on a computer) for its menu. In a saved article, a link to one of its sections goes there. A pill (a channel, a folder, or another page of Nocha, as a day of the Calendar) goes to its page. A{' '}
          <C>#tag</C> is a pill too, but its notes open beside the page.
        </li>
        <li>
          <C>~football</C> links to a channel, and <C>/projects/balcony-garden</C> to a folder, by its path with dashes for
          spaces. Type <C>~</C> or <C>/</C> and a letter for suggestions (<C>[[</C> has them too), in a note or a reply. A folder that is a channel shows as the channel. After <C>/</C>, what the editor can add comes first, then folders; a reply that starts with a command, as <C>/todo</C>, is the command. Moving a folder updates the links to it. Renaming a channel doesn’t: its old name becomes plain text.
        </li>
        <li>
          <b>Ask Nocha</b>, on top of a note, opens a thread about it beside the note (over it on a phone): talk about it, or say
          what to add or change. You can pick another agent there. The thread is in your DMs with that agent, with a link to the note.
        </li>
        <li>
          A note’s properties, over its text, open as fields when you tap them: text, lists, dates and checkboxes. <C>/properties</C> adds
          the first one. <b>Edit as text</b> shows them as they’re written in the file.
        </li>
        <li>
          <C>/template</C> in a note puts one of your templates in it: any note in your <C>Templates</C> folder, or the folder set in
          Obsidian. <C>{'{{title}}'}</C>, <C>{'{{date}}'}</C> and <C>{'{{time}}'}</C> are filled in, also as{' '}
          <C>{'{{date:D MMMM YYYY}}'}</C>. Its properties join the note’s own. To-dos in a template don’t show on To-do.
        </li>
        <li>
          Under a note, <b>Mentioned without a link</b> finds the notes that say its name, or an alias, without linking to it.{' '}
          <b>Link</b> makes it a link there.
        </li>
        <li>
          <C>![[Note#Heading]]</C> on its own line shows that part of another note, as it is now.
        </li>
        <li>
          A note's <b>⋯</b> menu has <b>Copy link</b>, its address, to open it from anywhere, and <b>Copy [[link]]</b>, to paste in
          another note.
        </li>
        <li>
          A note with three headings or more has an <b>outline</b> button on top: its headings, each a tap away.
        </li>
        <li>
          A note's page lists the notes linking to it, and who changed it (you, a job, an agent, or outside Nocha).
        </li>
        <li>
          Under the box in <b>All notes</b> and in every folder, pick what it lists: <b>Folders</b>, or the way back to a note, day by day:{' '}
          <b>Opened by you</b> has only the ones you opened last, on any device, and <b>Updated automatically</b> the ones a job, an agent or another
          app changed last, with who and what. In a folder they have its notes and those of the folders inside it.
          Search has both too, and <C>⌘/Ctrl K</C> the ones you opened.
        </li>
        <li>
          <b>All notes</b> is every note, a folder at a time, with their first lines and when they changed; in a folder or
          a tag’s page, by last changed or by name. The box on top finds a note or folder by name, anywhere inside. The folders above a
          note's title are links to the same pages.
        </li>
        <li>
          The star on a note or folder keeps it in <b>Starred</b>, under Notes, where <b>Edit order</b> lets you drag them, or pick <b>Name</b>.
        </li>
        <li>
          In these lists, <b>⋯</b> (or a long-press or right-click) on a note or folder renames, moves or deletes it, or makes a
          new note or folder in it. On a computer, ↑ and ↓ move through the rows.
        </li>
        <li>
          Deleting is at once, with Undo. Later, <b>Trash</b>, at the end of All notes, restores a note or folder; nothing leaves it
          until you empty it.
        </li>
      </ul>
    ),
  },
  {
    id: 'files',
    title: 'Pictures and files',
    icon: '📎',
    body: (
      <ul>
        <li>
          Paste a link into a note, a to-do or a reply box and it gets its page's title a moment later (undo brings the
          address back). So does one you capture, or share as a to-do.
        </li>
        <li>
          Paste or drop a picture or a file into a note or a reply box. On a phone, tap 📎 to pick from Photos, the camera
          or Files.
        </li>
        <li>
          It's saved in your notes' <b>Attachments</b> folder (set in <C>nocha.toml</C>), and <C>![[name.png]]</C> goes in
          the text, as in Obsidian. Add <C>|300</C> to make a picture 300 pixels wide. Other files show as a 📎 link that
          opens or downloads them. 25 MB at most.
        </li>
        <li>
          <C>==words==</C> are highlighted, and <C>%%words%%</C> are a comment, shown in grey: both as in Obsidian.
        </li>
        <li>
          <C>[^1]</C> is a footnote, with <C>[^1]: its words</C> on a line of their own; <C>^[its words]</C> has them right there.
          They number themselves. Click a number to go to its words, and theirs to go back. A post lists them at its end.
        </li>
        <li>
          On a computer, clicking a picture or a PDF in a note opens it beside the page. Right-click one (long-press on a
          phone) to copy, download or share it, or take it out of the note; the file itself stays.
        </li>
        <li>
          <b>All notes</b> lists each folder's files under its notes, and its box finds them by name. Click one to open it, on a computer beside the list; <b>⋯</b> (or a long-press or right-click) copies, downloads or shares it.
        </li>
      </ul>
    ),
  },
  {
    id: 'todo',
    title: 'To-do and Calendar',
    icon: '○',
    body: (
      <ul>
        <li>
          A to-do is a checkbox line in your notes (<C>- [ ] call the dentist</C>). To-do collects them from every note: Overdue and Today first, then those without a date, then the days to come. Without a date, one in a daily note is for that note's day.
          The badge counts those due today or earlier, plus those with no day.
        </li>
        <li>
          <C>- ( ) milk</C> is a checklist item: you tick it in its note, and it stays off To-do and the Calendar. Good
          for groceries, packing or the steps of one note.
        </li>
        <li>
          Give one a day and time: <C>14:00-15:00 dentist 📅 2026-12-20</C>. It shows on the Calendar and sends a notification
          before it starts (<C>🔔 30m</C>, <C>🔕</C> for none, or the default in <Link to="/settings/{-$section}" params={{ section: 'notifications' }}>Settings → Notifications</Link>). Ticking it adds <C>✅</C> and
          the day.
        </li>
        <li>
          In its editor or its menu, <b>Status</b> marks it <b>In progress</b> (<C>- [/]</C>, still on To-do) or <b>Cancelled</b> (<C>- [-]</C>, off
          it), as Obsidian's Tasks plugin writes them.
        </li>
        <li>
          In a note, tap the arrow beside <b>To do</b> or <b>Done</b> to fold that section away or open it. Done starts
          folded, with how many there are. Your choice holds in every note on that device; the file isn't changed.
        </li>
        <li>
          To repeat one, pick <b>Repeat</b> in its editor or write <C>🔁 every week</C> (or <C>every 3 days</C>,{' '}
          <C>every month</C>, <C>every Monday</C>). Ticking it adds the next one above, counted from its 📅 day; end the
          rule with <C>when done</C> to count from the day you tick it.
        </li>
        <li>
          Type a to-do on To-do and press Enter; the row under the box gives it a day, a time or a repeat, and one that starts with a time (<C>14:00 call the dentist</C>) has it already. ✕ or <C>Esc</C> drops it, and <b>Undo</b> takes back one just added. Or use <C>/todo</C> in a reply, say “task …” to the mic, or long-press a post and pick{' '}
          <b>Add to To-do</b>. Changes made offline go through when Nocha is back.
        </li>
        <li>
          Long-press a to-do (right-click on a computer) to move it to today, tomorrow or next week, set its status, edit it, open its note
          or delete it. On the calendar's hours a held finger drags it; right-click there for its menu.
        </li>
        <li>
          <b>Your own calendar</b> (Google's, Outlook's, iCloud's) shows there too, read-only: add its iCal address in{' '}
          <Link to="/settings/{-$section}" params={{ section: 'calendar' }}>Settings → Calendar</Link>. A job sees today's titles and times only if it's allowed your calendar, as Morning is.
        </li>
        <li>
          Calendar keys:{' '}
          {CALENDAR_KEYS.map(([k, what], i) => (
            <Fragment key={k}>
              {i > 0 && ', '}
              <K>{k}</K> {what}
            </Fragment>
          ))}
          .
        </li>
      </ul>
    ),
  },
  {
    id: 'later',
    title: 'Read later',
    icon: '#',
    body: (
      <ul>
        <li>
          Long-press a link in a post, a note or a saved article (right-click on a computer) and pick <b>Save to Read later</b>, or paste any link in <b>Add a link</b> at the top of the list. The list shows the page's own title and
          picture.
        </li>
        <li>
          The article’s text is kept as a note in <b>Reading</b> and opens in Nocha; ↗ opens the original page. Jobs can’t
          read that folder. For a link saved earlier, ⋯ → <b>Save the text</b>.
        </li>
        <li>
          In your Journal, <C>#later</C> on a link’s line puts it here too, in under a minute. Take the tag out and it leaves the list,
          unless you’ve read it.
        </li>
        <li>Saving a link also adds it to that day’s note, with the same <C>#later</C>. Taking it off from the link’s menu removes that line.</li>
        <li>
          ✓ marks a link read, in the list or in the article itself: at the top, or <b>Mark read</b> at its end. ⋯ sets a reminder (it comes back to the top with a push) or archives it (put away without
          reading). Archived and Read each fold away under the list.
        </li>
      </ul>
    ),
  },
  {
    id: 'search',
    title: 'Search',
    icon: '🔍',
    body: (
      <>
        <p>
          Search finds posts in every channel and your notes. A word also finds longer words that start with it. The note
          with that name comes first, then names that start with it, the ones you opened lately before the others. A note’s
          other names (<code>aliases: [Kate]</code> in its properties) find it too, here, in the quick switcher and after{' '}
          <code>[[</code>. Channels
          and folders are found by name. When nothing is found, it shows the closest names, for a typo or a word
          remembered wrong. Under the results, <b>Ask</b> sends what you typed to your default agent, which looks in your notes
          and answers in a thread (only when you tap it). Narrow it down with:
        </p>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          {SEARCH_TIPS.map(([f, what]) => (
            <div key={f} className="contents">
              <dt>
                <C>{f}</C>
              </dt>
              <dd className="text-muted-foreground">{what}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2">
          Filters work without words too: <C>in:~football has:link</C> lists the newest posts there with a link.
        </p>
      </>
    ),
  },
  {
    id: 'voice',
    title: 'Voice',
    icon: '🎤',
    body: (
      <ul>
        <li>
          The 🎤 dictates into the note or box you're in, or into today's note from the +. In today's note it
          gets its time (<C>- 15:32 …</C>), and words starting with a to-do word (“task”, set in <C>nocha.toml</C>) become a to-do.
        </li>
        <li>
          On a computer, <K>⌃⌘ K</K> (Mac) or <K>Ctrl Alt K</K> (Windows, Linux) starts recording from anywhere, even while
          you write a note; again, it stops and saves: at the cursor of the note you're in, or else in today's.
        </li>
        <li>
          In the + box, <b>DM</b> lists your agents: tap one and what you typed or said is sent to it, and its
          thread opens for the answer.
        </li>
        <li>
          A recording made offline waits and is sent later. Voice needs a speech-to-text provider (Meta, OpenAI,
          Groq, ElevenLabs, Mistral, Deepgram or your own server; your recordings go there to be written out): add its key in{' '}
          <Link to="/settings/{-$section}" params={{ section: 'voice' }}>Settings → Voice</Link>, which also shows what it cost this month.
        </li>
      </ul>
    ),
  },
  {
    id: 'notifications',
    title: 'Notifications',
    icon: '🔔',
    body: (
      <ul>
        <li>
          On an iPhone, add Nocha to the Home Screen first, then turn on notifications in{' '}
          <Link to="/settings/{-$section}" params={{ section: 'notifications' }}>Settings → Notifications</Link>. Each channel's 🔔 decides whether its
          posts notify you.
        </li>
        <li>
          Quiet hours keep posts silent at night. Reminders and timed to-dos still come, since you asked for those.
        </li>
        <li>
          Each says what it is by its title: an agent's name for a DM, <b>replied to you</b> for a thread, the channel's name for a
          new post, ⏰ for a to-do or a reminder, 🚨 for something that broke.
        </li>
        <li>
          <b>Reminders</b>, on Home, lists what came due: to-dos with a time, and the posts, notes and links you asked to be
          reminded of. So you can find one you swiped away. On a computer, a to-do, post or note opens beside the list. New posts are in Catch up, and answers in Threads &amp; DMs.
        </li>
        <li>
          Each stays unread (bold, with a dot) until you open it, or read what it was about: the post, the to-do's note, Read
          later. A to-do you ticked or moved counts as read. The button on
          each marks it read or unread; Mark all read is at the top.
        </li>
      </ul>
    ),
  },
  {
    id: 'jobs',
    title: 'Agents and jobs',
    icon: '@',
    body: (
      <ul>
        <li>
          A job is what an agent does on a schedule: its instructions and its times. It posts its result in its channel,
          whose ⓘ shows the job and when it runs.
        </li>
        <li>
          Every job belongs to an <b>agent</b>: a Tutor for your lessons, a Journal for your daily notes. Its posts and
          answers are the agent's, and the agent's standing instructions go to every job of it, before the job's own.
          A new job goes to <b>Nocha</b>, the default agent, unless you pick another.
        </li>
        <li>
          Every agent can read and write all your notes, search the web and use your connectors, when you talk to it and in its jobs.
          None can reach your keys, Nocha’s own files or anything else on the computer.{' '}
          <Link to="/permissions">What agents can reach</Link> has all of it, and the risk.
        </li>
        <li>
          <Link to="/agents">Agents</Link> lists your agents, each with <b>DM</b>, and more in its ⋯ menu. Click one (or{' '}
          <b>Show all jobs</b>) for its jobs: when each runs next, how the last run went, its log and prompt. Pause a job, change its times, move it to another agent, or <b>Run now</b> (or type{' '}
          <C>/run &lt;job&gt;</C>{' '}in any box). For something new, <b>Ask Nocha</b>, above the list: it opens a thread beside it.
         
          What Nocha runs on its own (posting results, committing notes, the backup) is in <Link to="/settings/{-$section}" params={{ section: 'housekeeping' }}>Settings → Housekeeping</Link>.
          What each agent and job uses, how many notes you have and the space everything takes: <Link to="/settings/{-$section}" params={{ section: 'stats' }}>Settings → Stats</Link>.
        </li>
        <li>
          <b>Something new</b>: tell Nocha in its DM what you want done and when (<b>Ask Nocha</b> on Agents, <b>New job</b> in an agent’s ⋯ menu, or{' '}
          <C>/new &lt;what it should do&gt;</C>). It works out whether an agent you have can do it, and in how many jobs. One job
          it makes at once; for a new agent or several jobs, it says what it would make and waits
          for your yes. Or pick from <Link to="/new-job">ideas and templates</Link>, or write one yourself there.
        </li>
        <li>
          <b>A job with a script</b>: when a step is the same every run (fetch a page, keep only what’s new), an agent may propose a small script that runs before the AI.
          You see all of it, with what it can reach: the web or your notes, never both. <b>Create job</b> or <b>Use script</b> makes it, and it’s tried once before it counts.
          To change it, ask in the job’s thread.
        </li>
      </ul>
    ),
  },
  {
    id: 'offline',
    title: 'Offline',
    icon: '📶',
    body: (
      <ul>
        <li>
          The app keeps what you've opened on this device. When you’re offline, it shows the saved copy. A crossed-out cloud
          appears beside the Nocha logo on a computer and beside + or in the page header on a phone. Pictures and files up to 25 MB each are kept too. Signing out clears the copies.
        </li>
        <li>
          To-dos you add or tick meanwhile are sent when Nocha is back. After an update the app reloads by itself, and
          unsaved note text is kept.
        </li>
      </ul>
    ),
  },
  {
    id: 'keys',
    title: 'Keyboard shortcuts',
    icon: '⌨️',
    body: (
      <>
        <LookAround step="keys" className="mb-3 [&_ul]:list-none [&_ul]:pl-0" />
        <p className="mb-2">
          On a computer. <K>⌃⌘</K> (Mac) or <K>Ctrl Alt</K> (Windows, Linux) with a letter goes straight to a place, even
          while you're typing in a box. With <K>1</K> to <K>9</K>, to one of the first
          nine channels and DMs of the side panel. Hold the two to see them all. Agents' needs a runner.
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          {[...SHORTCUTS, ...goShortcuts(true)].map(([keys, what]) => (
            <div key={keys} className="contents">
              <dt>
                <K>{keys}</K>
              </dt>
              <dd className="text-muted-foreground">{what}</dd>
            </div>
          ))}
        </dl>
      </>
    ),
  },
  {
    id: 'settings',
    title: 'Settings',
    icon: '⚙️',
    body: (
      <ul>
        <li>
          <Link to="/settings/{-$section}">Settings</Link> holds your name and avatar, the look (style, palette, light or dark), the
          tab bar (which tabs, in what order), notifications and quiet hours, voice, and <b>AI</b>: whose subscription or API key Nocha uses, or a model on your own computer, and
          signing in from the page (a link to open, then a code or key).
        </li>
        <li>
          Somewhere else? <Link to="/settings/{-$section}" params={{ section: 'profile' }}>Settings → Profile</Link> has Nocha’s <b>time zone</b>, and offers this
          device’s when it’s another. Jobs keep their times (07:00 is 07:00 there), and the calendar, your daily note and to-do reminders follow. A job about one place, such as a
          city’s weather, can have its own: <b>Change times</b> on the Agents page. Or tell Nocha in its DM: “I’m back in Stockholm”,
          “keep Rome weather on Rome time”.
        </li>
        <li>
          <b>Finish setting up</b>, on top of the home list, has what a new install still needs: your name, the AI’s sign-in, your first jobs and a first note (the install asked for your space), and, once those jobs are made, <b>When you want</b>:
          things to try and to add: a channel, a DM, your calendar, your phone, dictation. It goes away once everything is done or skipped: <b>✕</b> skips one of those,{' '}
          <b>Skip all</b> the lot (what you add is also here in <Link to="/settings/{-$section}">Settings</Link>). Until then, a tap on its heading folds it or opens it, on this device.
        </li>
        <li>
          <Link to="/settings/{-$section}" params={{ section: 'instructions' }}>Instructions</Link> is what Nocha follows when it answers about your notes: where
          things go, and what it may change. Change it and yours is used instead of the default; <b>Reset to default</b> goes back. Jobs have their own.
        </li>
        <li>
          <b>About</b> says whether there’s a new version of Nocha, with a button (or the command) that installs it. When there is one, the
          home list has <b>Update available</b> on top, and ~nocha-updates a post.
        </li>
        <li>
          <b>Your space</b> is the folder with your notes. Nocha’s own data is in it too, in the hidden <C>.nocha</C> folder: conversations,
          agents, jobs, settings and run logs. To back Nocha up or move it, stop it and copy the whole folder, hidden files included, and
          keep the copy private. <Link to="/settings/{-$section}" params={{ section: 'notes' }}>Settings → Notes</Link> shows which folder it is and changes it.
        </li>
        <li>
          <b>Not in your space:</b> your AI sign-ins, other keys (voice, calendar, notifications) and Tailscale sign-in, which Docker keeps on this computer (on a new computer, add them again);
          the install’s own settings; a second copy of your notes’ history, if you keep one; and, in each browser, what isn’t sent yet,
          the pages kept for offline and your passkeys.
        </li>
        <li>
          The folders with a meaning (daily notes, jobs, DMs, attachments) and what answers replies are set in <C>nocha.toml</C>, in <C>.nocha</C>.
        </li>
      </ul>
    ),
  },
]

function HelpPage() {
  const router = useRouter()
  // Opened, it starts at its top, unless the address names a section (/help#commands). The router
  // resets only the window, not the pane (a computer's scroller), and its scroll restoration runs on
  // 'onRendered', after this effect, so scroll again then (as catch-up.tsx).
  useEffect(() => {
    if (window.location.hash) return
    const top = () => {
      window.scrollTo(0, 0)
      document.getElementById('pane')?.scrollTo(0, 0)
    }
    top()
    const unsub = router.subscribe('onRendered', () => {
      top()
      unsub()
    })
    const timer = setTimeout(unsub, 3000)
    return () => {
      clearTimeout(timer)
      unsub()
    }
  }, [router])

  return (
    <div>
      <PaneHeader title="Help" icon={<CircleHelp />} />
      <div className="mx-auto max-w-3xl px-4 pt-4 pb-[30vh] md:px-8">
        <p className="text-muted-foreground">
          Nocha is an open source notes app with AI agents, on your own computer. This page explains each part of it.
        </p>
        <nav aria-label="On this page" className="mt-4 flex flex-wrap gap-1.5">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="rounded-full border px-2.5 py-1 text-xs hover:bg-accent">
              {s.icon} {s.title}
            </a>
          ))}
        </nav>
        {SECTIONS.map((s) => (
          <section key={s.id} id={s.id} className="mt-8 scroll-mt-16">
            <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold">
              <span aria-hidden>{s.icon}</span>
              {s.title}
            </h2>
            <div className="text-[15px] leading-relaxed [&_li]:mb-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_a]:text-primary [&_a]:underline">
              {s.body}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
