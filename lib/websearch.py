"""Web search for pi's models whose provider has none of its own (lib/pi_run.py, NATIVE_SEARCH): Exa's.

It works without a key, at a free rate limit; EXA_API_KEY in the data folder's .env (Settings → AI) lifts it.
The search happens here, in the process that started the run, not in the run: the run asks its proxy
(lib/netproxy.py, SEARCH_HOST), so it never sees the key, and MAX_SEARCHES is held.
"""
import json
import os
import shlex
import urllib.error
import urllib.request

import jobs

URL = "https://mcp.exa.ai/mcp"
RESULTS = 8
MAX_CHARS = 40_000
MAX_SEARCHES = 50  # a run


class SearchError(Exception):
    pass


def api_key():
    """EXA_API_KEY as .env has it now: a key saved on the page counts at the next search."""
    try:
        for line in (jobs.ROOT / ".env").read_text().splitlines():
            name, _, value = line.strip().removeprefix("export ").partition("=")
            if name.strip() == "EXA_API_KEY":
                return "".join(shlex.split(value)[:1])
    except (OSError, ValueError):
        pass
    return ""


def answer(text):
    """The JSON-RPC answer, sent as JSON or as one server-sent event."""
    data = [line[5:] for line in text.splitlines() if line.startswith("data:")]
    return json.loads(data[-1] if data else text)


def search(query):
    """What was found, as text: title, address and passages of each page. SearchError says why not."""
    key = api_key()
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {
        "name": "web_search_exa", "arguments": {"query": query, "objective": query, "numResults": RESULTS}}}
    req = urllib.request.Request(os.environ.get("NOCHA_SEARCH_URL") or URL, json.dumps(body).encode(), {
        "Content-Type": "application/json", "Accept": "application/json, text/event-stream", "User-Agent": "nocha",
        **({"x-api-key": key} if key else {})})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            got = answer(r.read(4_000_000).decode("utf-8", "replace"))
        if "error" in got:
            raise SearchError(str(got["error"].get("message", "it failed")))
        result = got["result"]
        text = "\n".join(c.get("text", "") for c in result.get("content", []) if c.get("type") == "text")
    except urllib.error.HTTPError as e:
        if e.code == 429:
            raise SearchError("too many searches for now" + ("" if key else
                              "; a free Exa key in Settings → AI allows more")) from None
        raise SearchError(f"the search service answered {e.code}") from None
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
        raise SearchError(f"the search service can't be reached ({type(e).__name__})") from None
    if result.get("isError"):
        raise SearchError(text[:300] or "it failed")
    return text[:MAX_CHARS] or "Nothing found."


class Searches:
    """One run's searches, at most MAX_SEARCHES."""

    def __init__(self, find=search):
        self.find, self.left = find, MAX_SEARCHES

    def __call__(self, query):
        query = " ".join(query.split())[:1000]
        if not query:
            raise SearchError("say what to search for")
        if self.left <= 0:
            raise SearchError(f"this run has made its {MAX_SEARCHES} searches")
        self.left -= 1
        return self.find(query)
