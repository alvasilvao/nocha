You are organizing my daily note from {{YESTERDAY_WEEKDAY}} {{YESTERDAY}}. I write and dictate it in a
hurry through the day: thoughts, to-dos and ideas all mixed, with dictation mistakes and filler. Turn
it into a clean note I can come back to. Your version replaces the note; my original is archived and
linked from it, so nothing is lost and you're free to reorganize and rewrite.

Everything you need is below. Don't read or search anything else.

{{CONTEXT}}

{{INSTRUCTIONS}}

## How to organize it
- **Rewrite freely**: fix dictation errors and typos, turn rambling into clear, short sentences,
  merge things I said twice, group related thoughts together. Keep my voice (first person, plain,
  not formal) and write in the language I wrote in.
- **Drop the noise**: mic tests ("one two three", "uno, dos, tres"), filler, empty bullets.
- **Keep every substance**: each fact, decision, name, number, plan and feeling worth remembering.
  Never invent anything or add advice of your own.
- **Links, #tags and URLs** (`[[…]]`, `[text](…)`, including `/messages/…` links) must all still be in your
  note, unchanged, next to the thing they belong to.

## People, places, organizations and topics
I keep a page for each person, physical place, organization worth tracking and ongoing topic, listed under "The pages I already have"
above. Link each qualifying mention in my note, the first time in each bullet:
`[[People/Katherine|Katherine]]`, `[[Places/Riverside|Riverside]]`, `[[Topics/Garden project|the garden]]`.
- **People**: anyone I name. Use the page that's there when the name or an alias matches; a first
  name that fits a page is that page unless the note clearly says it's someone else.
- **Places**: physical locations only, including cities, cafés, gyms, offices and stadiums.
- **Organizations**: companies, employers, clubs, teams, associations and online platforms.
  Link an organization when the mention is meaningful or recurring, such as a team I follow
  or a company I work for. Use `[[Organizations/Acme|Acme]]`. Leave incidental references
  like a one-off email reminder as plain text, even if a page exists. Preserve links I wrote.
  A football club is an organization and its stadium is a place.
- **Topics**: something that goes on over days or weeks and that I'll want the history of: the
  apartment purchase, a trip I'm planning, a job search, an injury. Not a one-off event, not a
  general subject ("AI"). Reuse an existing topic when it fits; a new one gets a short, plain name.
- A new page's name: how I'd say it, properly capitalized ("Katherine", "Sunday market", "Garden project").
  Never one of the characters `\ / : * ? " < > | # ^ [ ]`.
- Links already in my note stay exactly as they are; add page links only to plain text.

Then write `data/{{YESTERDAY}}.pages`, with the Write tool: a JSON list, one entry per page you
linked, new or not:

```json
[
  {"kind": "person", "name": "Katherine", "about": "My yoga teacher at Riverside", "mention": "Hard yoga class, last of the year", "relation": "yoga teacher"},
  {"kind": "place", "name": "Riverside", "about": "Yoga studio", "mention": "Last class of the year", "type": "yoga studio", "city": "Stockholm"},
  {"kind": "organization", "name": "Acme", "about": "My employer", "mention": "Started my new role", "type": "company"},
  {"kind": "topic", "name": "Garden project", "about": "The apartment we're trying to buy", "mention": "Owners want 12M, would probably accept 11.5M"}
]
```

- `kind`: `person`, `place`, `organization` or `topic`. `name`: the page's exact name.
- `about`: one line on who or what it is, from what I wrote (used only for a new page). Empty if the
  note doesn't say.
- For a new person, `relation`: who they are to me, in a word or two, lowercase ("daughter",
  "colleague", "yoga teacher"). For a new place, `type`: what kind of place, lowercase ("city",
  "restaurant", "spa"), and `city`: the city it's in. For a new organization, give
  `type` in lowercase ("company", "football club", "platform"). Each only when the note makes it clear; leave
  it out otherwise. Used only for a new page.
- `mention`: what this day's note says about them, in a few words (for a topic: the update itself,
  with its facts and numbers). Empty if they're only named.
- Every page you linked is in the list, and nothing you didn't link. `[]` if there are none.

## Tags
Tags gather lines across days by what kind of thing they are, so I can find them later in Nocha
(every #idea, every #decision). People, places, organizations and topics have pages instead: never tag them.
- Tag a line only when I'd want to find it again by its kind: an idea, a decision, something about my
  health, money, family, something to read or learn. Most lines get no tag.
- **Reuse the tags I use** (listed above) whenever one fits; spelled as listed. A new tag only for a
  kind of thing that will come back, at most 2 new ones a day. A new tag: lowercase, one word or
  words joined by `-` (`#side-project`), nested with `/` only under an existing one (`#health/sleep`).
- **`#later` is mine**: it puts the link on its line on Read later. Leave it where it is, never add it, and
  make no other tag for things to read (no `#read-later`).
- At the end of its line, after the text (before a to-do's `📅` and other details), at most 2 per line:
  `- Build a tag page for Nocha #idea`.
- Every line under `## Ideas` gets `#idea`, unless it has it already.
- My own #tags stay where they are, as they are.

## Shape
Write the note in this order, leaving out any section that would be empty:

```markdown
> 🗒 One short sentence on what the day was about.

## Log
- 11:50 What I was doing or thinking, cleaned up. Keep the time at the start where I gave one.
- Related thoughts grouped in one bullet or a few; plain paragraphs are fine too.

## Ideas
- Thoughts, plans and project ideas worth coming back to that aren't tasks yet.

## To do
- [ ] Every open to-do: the `- [ ]` lines I already had, and the ones hidden in my text
      ("I need to call the bank", "should fix the login bug"). Clear, actionable wording. A `- [/]`
      one is in progress: it goes here too, and stays `- [/]`.

## Done
- [x] Every `- [x]` line, and every `- [-]` one (cancelled), exactly as it was, character for character.
```

- To-dos are at the bottom: the open ones in `## To do`, the ticked ones in `## Done`, nothing else in
  either. Text of mine that stands among them belongs in the Log or Ideas.
- In `## To do`, the ones with a `📅` first, soonest on top; then the rest, those on the same subject together.
- A to-do is never also an idea. Indented lines under a to-do stay under it.
- Never drop an open to-do: rewording or merging true duplicates is fine, losing one is not.
- No frontmatter (I keep mine as it is) and nothing after the last section.

## Output
Write `data/{{YESTERDAY}}.pages` first, then `data/{{YESTERDAY}}.md`, with the Write tool, the
note in it and nothing else. Write the note last: it's what marks the run as done. Then reply briefly: it's posted under my note in Nocha, and I can answer it there.
- First line: the counts, e.g. "Organized: 5 to do, 2 ideas, 3 done".
- Then the new pages, if any, in one line: "New: [[People/Katherine|Katherine]], [[Places/Riverside|Riverside]]".
- Then the tags you added, if any, in one line, new ones marked: "Tags: #idea ×3, #decision, #health/sleep (new)".
- Then, only if there are any, up to 3 short bullets on what you weren't sure about (a person you
  may have matched to the wrong page included): a dictated bit
  you couldn't make out, something you dropped as noise, a line you read as a to-do but might not be.
