"""Today's weather for the morning brief, in one line, from Open-Meteo (free, no key). Its prepare asks, not
the run: a job that reads my notes needs no web for it. Only the city's name and then its place go out."""
import datetime as dt
import json
import re
import unicodedata
import urllib.parse
import urllib.request

GEOCODE = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST = "https://api.open-meteo.com/v1/forecast"
TIMEOUT = 8
# What people write for a country, and what the lookup calls it.
ALIASES = {"uk": "united kingdom", "usa": "united states"}
# WMO weather codes, in words.
SKY = {0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "freezing fog",
       51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "freezing drizzle",
       61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain",
       71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
       80: "light showers", 81: "showers", 82: "heavy showers", 85: "snow showers", 86: "heavy snow showers",
       95: "thunderstorms", 96: "thunderstorms with hail", 99: "thunderstorms with hail"}


def city(instructions):
    """The city in instructions.md's `City: Berlin` line (a bullet or bold is fine), or ""."""
    text = re.sub(r"(?s)<!--.*?-->", "", instructions)
    m = re.search(r"(?im)^[ \t]*(?:[-*][ \t]+)?\**city\**[ \t]*:\**[ \t]*(.*)$", text)
    return " ".join(m[1].split()).strip("*. ")[:200] if m else ""


def get(url, **params):
    with urllib.request.urlopen(f"{url}?{urllib.parse.urlencode(params)}", timeout=TIMEOUT) as r:
        return json.load(r)


def plain(s):
    """Without case or accents, to compare names."""
    return "".join(c for c in unicodedata.normalize("NFKD", s or "") if not unicodedata.combining(c)).casefold().strip()


def find(name):
    """The place that's meant, or None. "London, UK": the whole name may find nothing, so then its first part,
    only where the rest (a region or country) fits: no weather is better than another London's."""
    found = get(GEOCODE, name=name, count=1).get("results")
    if found:
        return found[0]
    first, *rest = [p.strip() for p in name.split(",") if p.strip()] or [""]
    if not rest:
        return None
    wanted = [ALIASES.get(plain(p), plain(p)) for p in rest]
    for p in get(GEOCODE, name=first, count=50).get("results") or []:
        names = {plain(p.get(k)) for k in ("admin1", "admin2", "country", "country_code")}
        if all(w in names for w in wanted):
            return p
    return None


def line(name, day=None):
    """What the brief is given for this city: the day's weather, or why there's none."""
    day = f"{day or dt.date.today()}"
    try:
        place = find(name)
        if not place:
            return f"No place called “{name}” was found: say so in one line, so I can correct the city."
        american = place.get("country_code") == "US"
        d = get(FORECAST, latitude=place["latitude"], longitude=place["longitude"], timezone="auto",
                start_date=day, end_date=day, temperature_unit="fahrenheit" if american else "celsius",
                daily="weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max")["daily"]
        low, high = d["temperature_2m_min"][0], d["temperature_2m_max"][0]
        sky, rain = SKY.get(d["weather_code"][0]), d["precipitation_probability_max"][0]
        where = ", ".join(x for x in (place["name"], place.get("admin1") if american else None, place.get("country")) if x)
        unit = "°F" if american else "°C"
        return f"{where}: " + ", ".join(
            x for x in (sky, f"{low:.0f} to {high:.0f}{unit}", None if rain is None else f"{rain:.0f}% chance of rain or snow") if x)
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError):
        return "It couldn't be read today: leave it out."
