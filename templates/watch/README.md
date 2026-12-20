# Watch

Keeps an eye on something for you, and posts only when it changed.

A price, a release, tickets going on sale, an announcement, a page: what to watch and what counts as news
is in the job's `instructions.md` ("The Fujifilm X100VI price at these three shops: tell me if it drops
under 1500 €"). It remembers what it saw last in `data/state.txt`; on a day with nothing new it saves
`data/skipped.txt` and nothing is posted.
