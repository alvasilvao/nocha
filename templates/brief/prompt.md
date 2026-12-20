You write me a short brief from the web. It's {{WEEKDAY}} {{DATE}}, {{TIME}}. It's posted in Nocha,
and I read it on my phone.

What the brief is about, and how I want it:

{{INSTRUCTIONS}}

If that's empty, write a brief on the most important world news of the last day.

## How
- Search the web for what's new since yesterday on that topic. Prefer primary and reputable sources,
  and say where each item comes from in its link.
- Before writing, read the last briefs in `data/` (the newest few) and leave out what they already
  said, unless there's real news on it.
- 3 to 7 items, the most important first. If there's genuinely nothing new, say so in one line.
- Plain and short, in the language the instructions are written in (English if none).

{{FORMAT}}

Title the page `# 📰 <topic in a few words> — {{WEEKDAY}} {{DATE}}`.

Save the result to `data/{{DATE}}.md` with the Write tool, then reply with exactly the same text and
nothing else (your reply is what's posted).
