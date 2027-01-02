"""Connectors: MCP servers every agent may use (Settings → Connectors). When a job runs on its own, only the tools that
change nothing, as the server says, unless its [rules] name the connector.

    connectors.json in the data folder: [{id, name, url, tools: [{name, description, schema, readOnly, on}]}]
    CONNECTOR_<ID>_KEY with Nocha's keys: what it signs in with, sent as a Bearer token; or a sign-in on the service's
    own page (lib/connector_auth.py)

A run never connects to one. It asks its proxy (lib/netproxy.py, CONNECTORS_HOST), and this process, which started the
run, does the calling: so the run never has the key, and can use only the tools I
ticked. What the tools say of themselves is kept from when I added the connector: a server can't change it later by
itself, only when I press Read again.

Only servers reached at an address (MCP's Streamable HTTP).
"""
import contextlib
import fcntl
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import connector_auth
import jobs
from connector_auth import ConnectorError, NeedsSignIn, Stay

FILE = jobs.ROOT / "connectors.json"
PROTOCOL = "2025-06-18"
TIMEOUT = 60  # seconds a request may take
MAX_ANSWER = 4_000_000  # bytes read of one
MAX_TEXT = 50_000  # characters of a tool's answer a run gets
MAX_CALLS = 100  # a run
MAX_TOOLS = 200
ID = re.compile(r"[a-z0-9][a-z0-9-]{0,30}")
TOOL = re.compile(r"[A-Za-z0-9_./-]{1,128}")


# ---- what's set up ------------------------------------------------------------------------------


def all_connectors():
    try:
        return json.loads(FILE.read_text())
    except FileNotFoundError:
        return []
    except (OSError, ValueError) as e:
        raise ConnectorError(f"connectors.json can't be read ({e})") from None


def load(cid):
    found = next((c for c in all_connectors() if c["id"] == cid), None)
    if not found:
        raise ConnectorError(f"no connector `{cid}` (Settings → Connectors)")
    return found


def missing(ids):
    """Those of `ids` that aren't set up."""
    there = {c["id"] for c in all_connectors()} if ids else set()
    return [i for i in ids if i not in there]


def key_name(cid):
    return f"CONNECTOR_{cid.upper().replace('-', '_')}_KEY"


@contextlib.contextmanager
def _changing():
    """The list, written back after."""
    jobs.STATE.mkdir(parents=True, exist_ok=True)
    with open(jobs.STATE / "connectors.lock", "a") as lock:  # not beside it: the data folder's git would keep it
        fcntl.flock(lock, fcntl.LOCK_EX)
        found = all_connectors()
        yield found
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(found, indent=1, ensure_ascii=False) + "\n")
        tmp.replace(FILE)


def address(typed, docker=None):
    """The address as it's used: in Docker, "localhost" is the name this computer has from inside."""
    docker = os.path.exists("/.dockerenv") if docker is None else docker
    u = urllib.parse.urlsplit(typed.strip())
    if u.scheme not in ("http", "https") or not u.hostname or re.search(r"\s", typed.strip()):
        raise ConnectorError("The address starts with http:// or https://")
    if u.username or u.password or u.fragment:
        raise ConnectorError("Only the address: a key goes in its own box")
    if docker and u.hostname in ("localhost", "127.0.0.1", "::1"):
        u = u._replace(netloc="host.docker.internal" + (f":{u.port}" if u.port else ""))
    return u.geturl()


def _tools(listed, before=None):
    """The server's tools as they're kept. Ticked from the start: those it says only read; read again, what was ticked."""
    out = []
    for t in listed[:MAX_TOOLS]:
        name = t.get("name") if isinstance(t, dict) else None
        if not isinstance(name, str) or not TOOL.fullmatch(name) or any(name == x["name"] for x in out):
            continue
        hints = t.get("annotations") if isinstance(t.get("annotations"), dict) else {}
        schema = t.get("inputSchema") if isinstance(t.get("inputSchema"), dict) else {}
        reads = hints.get("readOnlyHint") is True
        out.append({"name": name, "description": str(t.get("description") or t.get("title") or "")[:2000],
                    "schema": {**schema, "type": "object", "properties": schema.get("properties") or {}}, "readOnly": reads,
                    "on": reads if before is None else before.get(name, False)})
    return out


def _named(name):
    """(the name, its id), refused if it has one already."""
    name = " ".join(name.split())[:40]
    cid = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:30].strip("-")
    if not ID.fullmatch(cid):
        raise ConnectorError("Give it a name, with letters or numbers")
    if not missing([cid]):
        raise ConnectorError(f"There’s a connector called {load(cid)['name']} already")
    return name, cid


def add(name, url, key=""):
    """A connector, kept only if the server answers and has tools. Its key is the caller's to keep (key_name)."""
    name, cid = _named(name)
    url = address(url)
    made = {"id": cid, "name": name, "url": url, "tools": _tools(Server(url, key).tools())}
    if not made["tools"]:
        raise ConnectorError("The server answers, but has no tools")
    with _changing() as found:
        if any(c["id"] == cid for c in found):
            raise ConnectorError(f"There’s a connector called {name} already")
        found.append(made)
    return made


def connect(name, url, redirect, cid=""):
    """Adds one without a key: (it, None), or (None, the page to sign in on) when the server wants that, which then
    goes back to `redirect` (finish). cid: one that's there, signing in again."""
    if cid:
        c = load(cid)
        name, url = c["name"], c["url"]
    else:
        name, _ = _named(name)
        url = address(url)
    try:
        Server(url).tools()
    except NeedsSignIn as e:
        return None, connector_auth.begin(url, e.said, redirect, name=name, cid=cid)
    if cid:  # it wants nothing any more
        connector_auth.forget(cid)
        return refresh(cid), None
    return add(name, url), None


def finish(state, code="", iss="", error=""):
    """Back from the service's page: the connector, made or signed in again."""
    signin, also = connector_auth.finish(state, code, iss, error)
    if also["cid"]:
        if load(also["cid"])["url"] != signin["url"]:
            raise ConnectorError("that connector has another address now")
        connector_auth.keep(also["cid"], signin)
        return refresh(also["cid"])
    made = add(also["name"], signin["url"], signin["access"])
    connector_auth.keep(made["id"], signin)
    return made


def server_of(c):
    """Its server, signed in as it is: on the service's page, with a key, or not."""
    s = connector_auth.signin(c["id"], c["url"])
    if s:
        return Server(c["url"], s["access"], lambda stale: connector_auth.renew(c["id"], stale))
    return Server(c["url"], jobs.env_value(key_name(c["id"])))


def refresh(cid):
    """Asks the server for its tools again. What's ticked stays so; a new one isn't."""
    c = load(cid)
    listed = server_of(c).tools()
    return _change(cid, lambda x: x.update(tools=_tools(listed, {t["name"]: t["on"] for t in x["tools"]})))


def choose(cid, names):
    """Ticks these tools, and no others."""
    return _change(cid, lambda x: [t.update(on=t["name"] in names) for t in x["tools"]])


def _change(cid, how):
    with _changing() as found:
        c = next((c for c in found if c["id"] == cid), None)
        if not c:
            raise ConnectorError(f"no connector `{cid}`")
        how(c)
    return c


def remove(cid):
    with _changing() as found:
        found[:] = [c for c in found if c["id"] != cid]
    connector_auth.forget(cid)


# ---- talking to one -----------------------------------------------------------------------------


class Server:
    """One MCP server, and the session it gave."""

    def __init__(self, url, key="", renew=None):
        self.url, self.key = url, key
        self.renew = renew  # the key that's over → a new one (connector_auth.renew); None: it's what it is
        self.session, self.version, self.ready, self.last = None, None, False, 0
        self.lock = threading.Lock()
        self.opener = urllib.request.build_opener(Stay)

    def _post(self, message):
        """Sends a JSON-RPC message; its answer, or None for one that has none."""
        headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream", "User-Agent": "nocha",
                   **({"Authorization": f"Bearer {self.key}"} if self.key else {}),
                   **({"Mcp-Session-Id": self.session} if self.session else {}),
                   **({"MCP-Protocol-Version": self.version} if self.version else {})}
        req = urllib.request.Request(self.url, json.dumps({"jsonrpc": "2.0", **message}).encode(), headers)
        with self.opener.open(req, timeout=TIMEOUT) as r:
            if message["method"] == "initialize":
                self.session = r.headers.get("Mcp-Session-Id")
            if "id" not in message:
                return None
            got = self._answer(r, message["id"])
        if not isinstance(got, dict):
            raise ConnectorError("it gave no answer")
        if "error" in got:
            e = got["error"]
            raise ConnectorError(str(e.get("message") if isinstance(e, dict) else e)[:500])
        return got.get("result") or {}

    @staticmethod
    def _answer(r, mid):
        """The answer to message `mid`: the body, or the event of a stream that holds it (others are progress)."""
        until = time.monotonic() + TIMEOUT
        if "text/event-stream" not in r.headers.get("Content-Type", ""):
            body = r.read(MAX_ANSWER + 1)
            if len(body) > MAX_ANSWER:
                raise ConnectorError("its answer is too long")
            return json.loads(body)
        size, data = 0, []
        while time.monotonic() < until:
            line = r.readline(MAX_ANSWER)
            size += len(line)
            if size > MAX_ANSWER:
                raise ConnectorError("its answer is too long")
            text = line.decode("utf-8", "replace").rstrip("\r\n")
            if text.startswith("data:"):
                data.append(text[5:].removeprefix(" "))
            elif not text and data:  # an event's end (or the stream's)
                got, data = json.loads("\n".join(data)), []
                if isinstance(got, dict) and got.get("id") == mid and ("result" in got or "error" in got):
                    return got
            if not line:
                return None
        raise ConnectorError("it took too long")

    def _ask(self, method, params):
        with self.lock:
            if not self.ready:
                self.session = self.version = None
                said = self._post({"id": self._next(), "method": "initialize", "params": {
                    "protocolVersion": PROTOCOL, "capabilities": {}, "clientInfo": {"name": "nocha", "version": "1"}}})
                self.version = str(said.get("protocolVersion") or PROTOCOL)
                self._post({"method": "notifications/initialized"})
                self.ready = True
            mid = self._next()
        return self._post({"id": mid, "method": method, "params": params})

    def _next(self):
        self.last += 1
        return self.last

    def ask(self, method, params):
        """Its answer to a request; ConnectorError says why not."""
        try:
            try:
                return self._ask(method, params)
            except urllib.error.HTTPError as e:
                if e.code == 401 and self.renew:
                    self.key = self.renew(self.key)
                elif e.code != 404 or not self.session:
                    raise
                self.ready = False  # the session, or the sign-in, is over: once more, with a new one
                return self._ask(method, params)
        except urllib.error.HTTPError as e:
            if e.code == 401 and not self.key:
                raise NeedsSignIn("The server wants a key", e.headers.get("WWW-Authenticate") or "") from None
            if e.code in (401, 403):
                raise ConnectorError(f"The server refuses the {'sign-in' if self.renew else 'key'}: check it, and what it’s allowed") from None
            if 300 <= e.code < 400:
                raise ConnectorError(f"The server has moved: use its new address ({str(e.headers.get('Location'))[:200]})") from None
            raise ConnectorError(f"The server answered {e.code}: is the address right?") from None
        except (OSError, ValueError, AttributeError, TypeError) as e:
            raise ConnectorError(f"The server can’t be reached, or doesn’t speak MCP ({type(e).__name__})") from None

    def tools(self):
        out, cursor = [], None
        while len(out) < MAX_TOOLS:
            got = self.ask("tools/list", {"cursor": cursor} if cursor else {})
            out += got.get("tools") or []
            cursor = got.get("nextCursor")
            if not cursor or not got.get("tools"):
                break
        return out

    def call(self, name, args):
        """What the tool said, as text."""
        got = self.ask("tools/call", {"name": name, "arguments": args})
        text = "\n".join(filter(None, map(_text, got.get("content") or [])))
        if not text and got.get("structuredContent") is not None:
            text = json.dumps(got["structuredContent"], ensure_ascii=False)
        if got.get("isError"):
            raise ConnectorError(text[:2000] or "it failed")
        if len(text) > MAX_TEXT:
            text = f"{text[:MAX_TEXT]}\n\n[Cut here: {MAX_TEXT} of {len(text)} characters. Ask for less at a time.]"
        return text or "Done; it said nothing."


def _text(part):
    if not isinstance(part, dict):
        return ""
    if part.get("type") == "text":
        return str(part.get("text", ""))
    if part.get("type") == "resource" and isinstance(part.get("resource"), dict):
        return str(part["resource"].get("text") or f"[a file: {part['resource'].get('uri', '')}]")
    if part.get("type") == "resource_link":
        return f"[{part.get('name', 'a file')}: {part.get('uri', '')}]"
    return f"[{part.get('type', 'something')}, left out]"


# ---- a run's ------------------------------------------------------------------------------------


def run_tools(ids):
    """The tools a run with these connectors gets (`github`, or `github:read` for those its server says change nothing): [{name (the run's: github__list_issues), connector, tool, description, schema}]."""
    out, names = [], set()
    for c in all_connectors() if ids else []:
        if c["id"] not in ids and f"{c['id']}:read" not in ids:
            continue
        for t in c["tools"]:
            if not t["on"] or (c["id"] not in ids and not t.get("readOnly")):
                continue
            # What providers take as a name: 64 letters, digits, _ and -.
            base = re.sub(r"[^A-Za-z0-9_-]", "_", f"{c['id']}__{t['name']}")[:64]
            name, n = base, 2
            while name in names:
                name, n = f"{base[:61]}_{n}", n + 1
            names.add(name)
            out.append({"name": name, "connector": c["id"], "tool": t["name"],
                        "description": f"{c['name']}: {t['description'] or t['name']}", "schema": t["schema"]})
    return out


class Connectors:
    """One run's connectors: what its proxy asks. At most MAX_CALLS calls."""

    def __init__(self, ids):
        self.found = {t["name"]: t for t in run_tools(ids)}
        self.servers = {c["id"]: server_of(c) for c in all_connectors() if {c["id"], f"{c['id']}:read"} & set(ids)}
        self.left, self.lock = MAX_CALLS, threading.Lock()

    def __call__(self, asked):
        """{"list": true} → {"tools"}; {"tool", "args"} → {"text"}."""
        if asked.get("list") is True:
            return {"tools": [{k: t[k] for k in ("name", "description", "schema")} for t in self.found.values()]}
        t = self.found.get(asked.get("tool"))
        args = asked.get("args") or {}
        if not t or not isinstance(args, dict):
            raise ConnectorError("this run has no such tool")
        with self.lock:
            if self.left <= 0:
                raise ConnectorError(f"this run has made its {MAX_CALLS} calls to connectors")
            self.left -= 1
        return {"text": self.servers[t["connector"]].call(t["tool"], args)}
