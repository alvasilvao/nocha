"""What a daily note is called: a day to its name and back, in moment.js's formats, as Obsidian's Daily notes has
them. The page and Nocha's server do the same in web/src/lib/daily-name.ts; tests/date-formats.json checks both.
Which format this vault has: nocha_home.py (DAILY_FORMAT)."""
import datetime as dt
import functools
import re

ISO = "YYYY-MM-DD"
DATE_TOKEN = re.compile(r"\[([^\]]*)\]|YYYY|GGGG|gggg|YY|MMMM|MMM|MM|M|DD|Do|D|dddd|ddd|dd|WW|ww|W|w|HH|H|mm|ss")
# Everything moment.js reads as a part of a date, so one Nocha doesn't know isn't taken for text.
MOMENT = re.compile(r"\[[^\]]*\]|Mo|MM?M?M?|Do|DDDo|DD?D?D?|ddd?d?|do?|w[ow]?|W[oW]?|Qo?|N{1,5}|YYYYYY|YYYYY|YYYY|YY|y{2,4}|yo?"
                    r"|gg(?:ggg?)?|GG(?:GGG?)?|e|E|a|A|hh?|HH?|kk?|mm?|ss?|S{1,9}|x|X|zz?|ZZ?|LTS|LT|LL?L?L?|l{1,4}")
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
# The parts a daily note's name may have. (Not ww and gggg: their weeks depend on Obsidian's language.)
PARTS = {
    "YYYY": r"(?P<Y>\d{4})", "YY": r"(?P<y>\d{2})", "MMMM": f"(?P<MMMM>{'|'.join(MONTHS)})",
    "MMM": f"(?P<MMM>{'|'.join(m[:3] for m in MONTHS)})", "MM": r"(?P<MM>\d{2})", "M": r"(?P<M>\d{1,2})",
    "DD": r"(?P<DD>\d{2})", "Do": r"(?P<Do>\d{1,2})(?:st|nd|rd|th)", "D": r"(?P<D>\d{1,2})",
    "dddd": f"(?:{'|'.join(DAYS)})", "ddd": f"(?:{'|'.join(d[:3] for d in DAYS)})", "dd": f"(?:{'|'.join(d[:2] for d in DAYS)})",
    "GGGG": r"\d{4}", "WW": r"\d{2}", "W": r"\d{1,2}",
}
BAD_NAME = re.compile(r'[\\:*?"<>|#^\[\]]')  # as bin/note's: what a note's name can't hold


def format_date(d, fmt):
    """A date in moment.js's formats, the ones Nocha knows. Names in English: no locale is set here."""
    year, week, _ = d.isocalendar()
    nth = {1: "st", 2: "nd", 3: "rd"}.get(d.day % 10, "th") if d.day not in (11, 12, 13) else "th"
    known = {
        "YYYY": str(d.year), "GGGG": str(year), "gggg": str(year), "YY": f"{d.year % 100:02}",
        "MMMM": f"{d:%B}", "MMM": f"{d:%b}", "MM": f"{d.month:02}", "M": str(d.month),
        "DD": f"{d.day:02}", "Do": f"{d.day}{nth}", "D": str(d.day),
        "dddd": f"{d:%A}", "ddd": f"{d:%a}", "dd": f"{d:%A}"[:2],
        "WW": f"{week:02}", "ww": f"{week:02}", "W": str(week), "w": str(week),
        "HH": f"{d:%H}", "H": str(int(f"{d:%H}")), "mm": f"{d:%M}", "ss": f"{d:%S}",
    }
    return DATE_TOKEN.sub(lambda m: m.group(1) if m.group(1) is not None else known[m.group()], fmt)


def problem(fmt):
    """Why Nocha can't name daily notes so: "folders" (a / in it: not yet), "name" (it doesn't say one day, or
    can't be a note's name). None if it can."""
    if "/" in fmt:
        return "folders"
    parts = [m for m in MOMENT.finditer(fmt) if not m.group().startswith("[")]
    used = {m.group() for m in parts}
    if used - set(PARTS) or not (used & {"YYYY", "YY"} and used & {"MMMM", "MMM", "MM", "M"} and used & {"DD", "Do", "D"}):
        return "name"
    # 1112026 is the 1st of November and the 11th of January.
    if any(a.end() == b.start() and {a.group(), b.group()} & {"D", "M", "W"} for a, b in zip(parts, parts[1:])):
        return "name"
    name = format_date(dt.date(2026, 12, 3), fmt)
    return "name" if BAD_NAME.search(name) or name.startswith(".") or name != name.strip() else None


@functools.lru_cache(maxsize=16)
def _pattern(fmt):
    out, at, seen = [], 0, set()
    for m in DATE_TOKEN.finditer(fmt):
        out.append(re.escape(fmt[at:m.start()]))
        at = m.end()
        if m.group(1) is not None:
            out.append(re.escape(m.group(1)))
        else:
            part = PARTS[m.group()]
            out.append(re.sub(r"\?P<\w+>", "?:", part) if m.group() in seen else part)
            seen.add(m.group())
    return re.compile("".join(out) + re.escape(fmt[at:]))


def read_name(name, fmt):
    """The day a note named so is of, in a format without a problem(); None if it isn't one's."""
    m = _pattern(fmt).fullmatch(name)
    if not m:
        return None
    g = {k: v for k, v in m.groupdict().items() if v}
    year = int(g["Y"]) if "Y" in g else 2000 + int(g["y"])
    said = g.get("MMMM") or g.get("MMM")
    month = [n[:3] for n in MONTHS].index(said[:3]) + 1 if said else int(g.get("MM") or g["M"])
    try:
        day = dt.date(year, month, next(int(g[k]) for k in ("DD", "D", "Do") if k in g))
    except ValueError:  # 2026-02-31, 0000-00-00
        return None
    return day if format_date(day, fmt) == name else None
