# Morning

Your day, at 07:00: the weather if you name a city, today's events, what's due or overdue, what matters from your last notes, and now and then one loose end you may have forgotten.

- No web. `calendar = true`: it's given today's event titles and times (Settings → Calendar); without a
  calendar it works from the notes alone.
- The weather is optional: a line `- City: Berlin` in the job's `instructions.md` (or ask for it in a thread;
  "Santiago, Chile" if there are several). `weather.py` gets it from Open-Meteo, without a key, and sends
  only the city. No such line, no weather.
- `prepare`: gathers open to-dos due by today, today's and yesterday's daily notes, and the notes changed
  since its last run.
- The loose end (🧵) is something you said you'd do, or a question you left open, with no sign it moved. It
  reads your notes for these (not your DMs), keeps the ones it's watching in `data/loops.txt`, and asks
  about each only once. Reply in the thread to say it's done or to drop it.
- A day with nothing to say has no post (with a city, there is always the weather).
