#!/usr/bin/env python3
"""A made-up person's Nocha, for screenshots: agents, jobs, a few days of posts, threads, notes and to-dos,
in a throwaway folder with its own HOME, data and notes. Nothing of yours is read or written.

    demo/demo.py shoot [--out docs/images]   build it, start Nocha on it, take the screenshots
    demo/demo.py setup [--out docs/images]   only setup.png, a new install's first page
    demo/demo.py serve                       the same, left running to look around (Ctrl-C ends it)

Needs web/ built (npm run build) and, for screenshots, Python's playwright with Chromium.
"""
import argparse
import datetime as dt
import json
import os
import pathlib
import shutil
import signal
import site
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.request

CODE = pathlib.Path(__file__).resolve().parent.parent
PORT = int(os.environ.get("DEMO_PORT", "8790"))
URL = f"http://127.0.0.1:{PORT}"
NOW = dt.datetime.now().replace(second=0, microsecond=0)
TODAY = NOW.date()


def day(back):
    return TODAY - dt.timedelta(days=back)


def at(back, hhmm):
    h, m = map(int, hhmm.split(":"))
    return int(dt.datetime.combine(day(back), dt.time(h, m)).timestamp() * 1000)


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


AGENTS = {
    "tutor": ("Tutor", "🎓", "Teaches me a little every day",
              "A patient tutor. Small steps, plain words, and a short quiz at the end.",
              'web = true\nread = ["job"]\nwrite = ["job"]\n'),
    "journal": ("Keeper", "📓", "Keeps my notes in order",
                "Calm and brief. Notices what I said I would do, and asks about it once.",
                'web = false\nread = ["job", "notes:Daily", "notes:Projects"]\nwrite = ["job", "notes:Daily"]\n'),
    "scout": ("Scout", "🔭", "Watches the outside world for me",
              "Only says something when there is something to say. Always links its source.",
              'web = true\nread = ["job"]\nwrite = ["job"]\n'),
}

# name: (label, icon, agent, times, web, read, instructions)
JOBS = {
    "morning-brief": ("Morning brief", "📰", None, ["07:00"], True, '["job"]',
                      "Lisbon: local news, the weather and what's on. Two lines an item."),
    "italian": ("Italian", "🇮🇹", "tutor", ["07:30"], True, '["job"]', "Beginner. Five minutes a day."),
    "astronomy": ("Astronomy", "🪐", "tutor", ["Tue,Thu,Sat 06:45"], True, '["job"]', "I have binoculars, no telescope."),
    "daily-review": ("Daily review", "🗒", "journal", ["22:00"], False, '["job", "notes:Daily", "notes:Projects"]',
                     "What got done, what slipped, one question."),
    "price-watch": ("Price watch", "👀", "scout", ["06:30"], True, '["job"]',
                    "The Fernwood 40 L backpack: tell me if it drops under 120 €."),
    "weekend": ("This weekend", "🎟", "scout", ["Fri 09:00"], True, '["job"]', "Lisbon: concerts, markets, walks."),
}

X = "https://example.com"

# (job, days back, time, body)
POSTS = [
    ("morning-brief", 2, "07:00", f"""# {day(2):%A}: clear and cool, 16°
## Today
### 1 · Tram 28 runs a shorter route until Friday
Works near Graça; a bus covers the missing stops. [Details — city transport]({X}/tram)
### 2 · The winter market opens in Príncipe Real
Saturdays and Sundays, 10:00–18:00."""),
    ("morning-brief", 1, "07:00", f"""# Tuesday: showers after 15:00, 14°
## Today
### 1 · Take the umbrella for the way home
Rain is likely between 15:00 and 19:00.
### 2 · The central library keeps later hours this week
Open until 21:00. [Details — library]({X}/library)"""),
    ("morning-brief", 0, "07:00", f"""# A bright morning, 17° by noon
## Weather
Dry all day, light wind from the north. Good for the walk you wanted.
## News
### 1 · Riverside cycle path reopens
The stretch from the ferry terminal to the old docks is open again. [Details — city hall]({X}/path)
### 2 · Night ferries until 01:00 over the holidays
From today to 6 January. [Details — ferry company]({X}/ferry)
## On tonight
### 3 · Free string quartet at the conservatory, 19:00
Doors at 18:30, first come, first served. [Details — programme]({X}/quartet)"""),
    ("italian", 1, "07:30", """# Lesson 11: ordering at a bar
## New
### 1 · Vorrei… (I would like…)
*Vorrei un cappuccino, per favore.*
### 2 · Il conto
*Il conto, per favore.*: the bill, please.
## Quiz
1. How do you ask for a glass of water?"""),
    ("italian", 0, "07:30", """# Lesson 12: asking the way
## New
### 1 · Dov'è…? (Where is…?)
*Dov'è la stazione?*: where is the station?
### 2 · Sempre dritto, poi a sinistra
Straight on, then left.
## Review
### 3 · Vorrei…
You mixed it up with *voglio* yesterday: *vorrei* is the polite one.
## Quiz
1. Ask where the museum is.
2. Say "turn right"."""),
    ("astronomy", 0, "06:45", """# Tonight: Jupiter with binoculars
## What to look for
### 1 · Four dots in a line
Jupiter's large moons fit in any 10×50 pair. Rest your elbows on a wall.
### 2 · Where and when
East, well above the rooftops after 21:00.
## Try
Draw where the dots are tonight and again on Thursday: they will have moved."""),
    ("price-watch", 0, "06:30", f"""# The Fernwood 40 L is at 109 €
## Changed
### 1 · Down from 139 € at the outdoor shop
Under your 120 €. In stock in green and grey. [Details — shop]({X}/backpack)"""),
    ("weekend", 4, "09:00", f"""# Five things for the weekend
## Saturday
### 1 · Flea market at Campo de Santa Clara
From 09:00, free. [Details — market]({X}/flea)
### 2 · Tile painting workshop, 15:00
25 €, book by Thursday. [Details — studio]({X}/tiles)
## Sunday
### 3 · Guided walk: the aqueduct
10:30, 6 €. [Details — museum]({X}/walk)"""),
    ("daily-review", 1, "22:00", f"""# {day(1):%A} in short
## Done
### 1 · Portfolio: the About page is written
## Slipped
### 2 · Call the dentist
Third day on the list.
## One question
Is Thursday still the day you send the portfolio to Ana?"""),
]

# (post index, [(who, body)]): who is "me" or "bot"
THREADS = [
    (4, [("me", "Why *vorrei* and not *voglio*?"),
         ("bot", "*Voglio* is **I want**, which sounds blunt at a counter. *Vorrei* is **I would like**: "
                 "the conditional softens it. At a bar, always *vorrei*.")]),
    (6, [("me", "Nice. Add it to my list for Saturday."), ("bot", "Added to Saturday: *Buy the backpack*.")]),
]

DM = [("me", "Move the astronomy lesson to Sundays too."),
      ("bot", "Done: Astronomy now runs Tue, Thu, Sat and Sun at 08:00.")]


def notes(vault):
    task = lambda words, back, time="": f"- [ ] {time}{words} 📅 {day(back)}\n"  # noqa: E731
    write(vault / "Daily" / f"{day(1)}.md",
          "## Log\n- Wrote the About page for the portfolio\n- Long walk by the river\n\n## To do\n"
          f"- [x] Water the plants ✅ {day(1)}\n" + task("Call the dentist", 0, "11:00 "))
    write(vault / "Daily" / f"{TODAY}.md",
          "## Plan\nFinish the project page in [[Portfolio]] before lunch, then the quartet at seven.\n\n## To do\n"
          + task("Send Ana the portfolio link", -1) + task("Buy the backpack", -4) + task("String quartet", 0, "19:00 ")
          + task("Book the tile workshop", -1, "12:00 ") + "\n## Log\n- Good run, 5 km\n")
    write(vault / "Projects" / "Portfolio.md",
          "# Portfolio\n\nSix projects, one page each. Send to Ana by Thursday.\n\n## Left\n"
          "- [ ] Project page for the bakery identity\n- [x] About page\n- [ ] Choose a cover photo\n")
    write(vault / "Projects" / "Balcony garden.md", "# Balcony garden\n\nHerbs that survive wind: thyme, rosemary, chives.\n")
    write(vault / "Study" / "Italian.md", "# Italian\n\nGoal: order, ask the way and small talk by April.\n")


def data_folder(root, vault):
    write(root / "nocha.toml", f'notes = "{vault}"\n')
    for agent_id, (label, icon, about, soul, limits) in AGENTS.items():
        d = root / "agents" / agent_id
        write(d / "agent.toml", f'label = "{label}"\nicon = "{icon}"\nabout = "{about}"\n')
        write(d / "soul.md", soul + "\n")
        write(d / "limits.toml", limits)
    for name, (label, icon, agent, times, web, read, instructions) in JOBS.items():
        d = root / "jobs" / name
        write(d / "job.toml", f'label = "{label}"\nicon = "{icon}"\n' + (f'agent = "{agent}"\n' if agent else "")
              + f"schedule = {json.dumps(times)}\n[rules]\nweb = {str(web).lower()}\nread = {read}\nwrite = [\"job:data\"]\n")
        write(d / "prompt.md", f"Write today's {label.lower()} into data/{{{{DATE}}}}.md.\n\n{{{{FORMAT}}}}\n")
        write(d / "instructions.md", instructions + "\n")
        (d / "data").mkdir()
    # How each job's last run went, so the Agents page shows it.
    for job, back, hhmm, _ in POSTS:
        start = at(back, hhmm) // 1000
        log = f"{job}/{dt.datetime.fromtimestamp(start):%Y%m%dT%H%M%S}.log"
        write(root / "state" / "runs" / log, "".join(
            f"{dt.datetime.fromtimestamp(start + s).astimezone().isoformat(timespec='seconds')} {text}\n" for s, text in
            ((0, "⏳ working on it…"), (4, "     4s  📖 instructions"), (21, "    21s  💾 result"), (30, "✓ posted to Nocha"))))
        with open(root / "state" / "runs" / f"{job}.jsonl", "a") as f:
            f.write(json.dumps({"start": start, "end": start + 30, "exit": 0, "result": "success", "log": log}) + "\n")


def post(msg):
    req = urllib.request.Request(f"{URL}/api/post", json.dumps(msg).encode(), {"content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)["id"]


def author(job):
    label, icon, agent = JOBS[job][:3]
    bot = AGENTS[agent][:2] if agent else ("Nocha", "🟧")
    return {"name": job if job != "weekend" else "this-weekend", "icon": icon, "label": label,
            "bot": {"label": bot[0], "icon": bot[1]}}


def unread(root, ids):
    """Read up to yesterday evening, so this morning's posts are what's new; threads read but the last one."""
    db = sqlite3.connect(root / "state" / "nocha.db", timeout=30)
    with db:
        db.execute("DELETE FROM reads")
        db.execute("DELETE FROM post_reads")
        db.execute("""INSERT INTO reads (channel_id, last_read_id)
                      SELECT channel_id, MAX(id) FROM messages WHERE thread_id IS NULL AND created_at < ? GROUP BY channel_id""",
                   (at(0, "00:00"),))
        db.execute("""INSERT OR REPLACE INTO thread_reads (thread_id, last_read_id)
                      SELECT thread_id, MAX(id) FROM messages WHERE thread_id IS NOT NULL AND thread_id != ? GROUP BY thread_id""",
                   (ids[f"{POSTS[THREADS[-1][0]][0]}:{POSTS[THREADS[-1][0]][1]}"],))
        db.execute("DELETE FROM thread_reads WHERE thread_id = ?", (ids[f"{POSTS[THREADS[-1][0]][0]}:{POSTS[THREADS[-1][0]][1]}"],))
    db.close()


def seed(root):
    ids = [0] * len(POSTS)
    # In time order, as they'd have come in: Catch up starts with the newest.
    for i in sorted(range(len(POSTS)), key=lambda i: at(*POSTS[i][1:3])):
        job, back, hhmm, body = POSTS[i]
        ids[i] = post({"channel": job, "channelInfo": author(job), "body": body, "note": str(day(back)),
                       "createdAt": at(back, hhmm), "source": f"demo:{job}:{back}"})
    for i, messages in THREADS:
        job, back, hhmm, _ = POSTS[i]
        for n, (who, body) in enumerate(messages):
            post({"channel": job, "threadId": ids[i], "body": body, "createdAt": at(back, hhmm) + (n + 1) * 120_000,
                  **({"author": "me"} if who == "me" else {})})
    first = post({"channel": "dm-nocha", "author": "me", "body": DM[0][1], "createdAt": at(1, "18:10")})
    post({"channel": "dm-nocha", "threadId": first, "body": DM[1][1], "createdAt": at(1, "18:11")})

    db = sqlite3.connect(root / "state" / "nocha.db", timeout=30)
    with db:
        for k, v in {"name": "Maya", "emoji": "🦊", "update_check": "off", "setup_claude": "1", "setup_voice": "1"}.items():
            db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (k, v))
        for agent_id, (label, icon, *_) in AGENTS.items():
            db.execute("INSERT OR IGNORE INTO channels (id, name, icon, label, bot_label, bot_icon, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                       (f"dm-{agent_id}", f"dm-{agent_id}", icon, label, label, icon, at(3, "12:00")))
        db.execute("UPDATE messages SET author_name = 'Maya', author_icon = '🦊' WHERE author = 'me'")
    db.close()
    return dict(zip([f"{p[0]}:{p[1]}" for p in POSTS], ids))


class Demo:
    """Nocha running on the demo data, in a folder that goes when it ends; `fresh`, a new install with nothing
    in it yet."""

    def __init__(self, fresh=False):
        self.fresh = fresh

    def __enter__(self):
        server = CODE / "web" / ".output" / "server" / "index.mjs"
        if not server.is_file():
            sys.exit("demo: build the app first (cd web && npm run build)")
        self.tmp = pathlib.Path(tempfile.mkdtemp(prefix="nocha-demo-"))
        home, root, vault = self.tmp / "home", self.tmp / "nocha", self.tmp / "notes"
        home.mkdir()
        (root / "state").mkdir(parents=True)
        if self.fresh:
            vault.mkdir()
            write(root / "nocha.toml", f'notes = "{vault}"\n')
            (root / "state" / "new-install").touch()  # as bin/nocha setup leaves it
        else:
            notes(vault)
            data_folder(root, vault)
            (root / "state" / "notes-history").write_text("off\n")
        login = self.tmp / "pi-login"
        status = {"loggedIn": [] if self.fresh else ["openai"], "models": {"openai": ["demo"]}}
        if not self.fresh:
            with (root / "nocha.toml").open("a") as f:
                f.write('model = "openai/demo"\n')
        write(login, f"#!/bin/sh\necho '{json.dumps(status)}'\n")
        login.chmod(0o755)
        # Only what it needs: none of this shell's keys or folders.
        env = {"PATH": os.environ["PATH"], "HOME": str(home), "NOCHA_HOME": str(root), "NOTES_DIR": str(vault),
               "NOCHA_CODE": str(CODE), "PI_LOGIN": str(login), "PORT": str(PORT), "HOST": "127.0.0.1",
               "NITRO_PORT": str(PORT), "NITRO_HOST": "127.0.0.1", "LANG": "C.UTF-8",
               # Python before 3.11 reads TOML with tomli, which may be installed for this user only.
               "PYTHONUSERBASE": site.getuserbase()}
        if self.fresh:  # as in Docker, where the page shows the folder's place on the computer
            env |= {"NOCHA_BROWSE_ROOTS": str(vault), "NOCHA_NOTES_ON_HOST": "/home/you/nocha-notes"}
        try:
            urllib.request.urlopen(URL, timeout=2)
            sys.exit(f"demo: port {PORT} is taken (DEMO_PORT=… picks another)")
        except OSError:
            pass
        self.log = open(self.tmp / "server.log", "w")
        self.proc = subprocess.Popen(["node", str(server)], cwd=CODE / "web", env=env, stdout=self.log, stderr=subprocess.STDOUT)
        for _ in range(100):
            try:
                urllib.request.urlopen(f"{URL}/api/health", timeout=2)
                break
            except OSError as e:
                if getattr(e, "code", None):  # it answered: the scheduler check fails here, as there's none
                    break
                time.sleep(0.2)
        self.root = root
        if not self.fresh:
            self.ids = seed(root)
            unread(root, self.ids)
        return self

    def __exit__(self, *exc):
        self.proc.send_signal(signal.SIGTERM)
        self.proc.wait(20)
        self.log.close()
        shutil.rmtree(self.tmp, ignore_errors=True)


def shoot(demo, out):
    from playwright.sync_api import sync_playwright

    out.mkdir(parents=True, exist_ok=True)
    italian = demo.ids["italian:0"]

    def open_job(page):
        page.get_by_role("button", name="Show all jobs").click()
        page.locator("#job-italian > button").click()
        page.locator("#job-italian").evaluate("e => e.scrollIntoView({block: 'start'})")

    def edit_job(page):
        open_job(page)
        page.locator("#job-italian").get_by_role("button", name="Edit").click()
        page.locator("#job-italian").evaluate("e => e.scrollIntoView({block: 'start'})")

    desktop = [
        ("inbox", "/channels/morning-brief", None),
        ("thread", f"/channels/italian/{italian}", None),
        ("catch-up", "/catch-up", None),
        ("agents", "/agents", None),
        ("job", "/agents", open_job),
        ("job-edit", "/agents", edit_job),
        ("new-job", "/new-job", None),
        ("daily", "/channels/journal", None),
        ("note", "/notes/Projects/Portfolio", None),
        ("todo", "/todo", None),
        ("calendar", "/calendar", None),
    ]
    phone = [("phone-home", "/", None), ("phone-catch-up", "/catch-up", None),
             ("phone-thread", f"/channels/italian/{italian}", None), ("phone-todo", "/todo", None)]
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for shots, options in ((desktop, dict(viewport={"width": 1440, "height": 900}, device_scale_factor=2)),
                               (phone, dict(viewport={"width": 390, "height": 844}, device_scale_factor=3,
                                            is_mobile=True, has_touch=True))):
            for name, path, then in shots:
                # Opening a page marks things read: each picture starts from the same unread posts.
                unread(demo.root, demo.ids)
                context = browser.new_context(**options, color_scheme="light", service_workers="block")
                context.add_init_script("localStorage.setItem('nocha-setup-later', '1')")
                page = context.new_page()
                problems = []
                page.on("pageerror", lambda e: problems.append(str(e)))
                page.goto(URL + path, wait_until="load")
                page.wait_for_timeout(1500)
                if then:
                    then(page)
                    page.wait_for_timeout(800)
                page.screenshot(path=out / f"{name}.png")
                print(f"{name}.png" + (f"  PAGE ERRORS: {problems}" if problems else ""))
                context.close()
        browser.close()


def shoot_setup(out):
    """setup.png: a new install, as it opens the first time."""
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_context(viewport={"width": 1100, "height": 800}, color_scheme="light", service_workers="block").new_page()
        page.goto(URL, wait_until="load")
        page.wait_for_timeout(1500)
        page.screenshot(path=out / "setup.png")
        print("setup.png")
        browser.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=("shoot", "setup", "serve"))
    ap.add_argument("--out", type=pathlib.Path, default=CODE / "docs" / "images")
    args = ap.parse_args()
    if args.what == "serve":
        with Demo() as demo:
            print(f"the demo Nocha: {URL}  (Ctrl-C ends it)")
            try:
                demo.proc.wait()
            except KeyboardInterrupt:
                pass
        return
    args.out.mkdir(parents=True, exist_ok=True)
    if args.what == "shoot":
        with Demo() as demo:
            shoot(demo, args.out)
    with Demo(fresh=True):
        shoot_setup(args.out)


if __name__ == "__main__":
    main()
