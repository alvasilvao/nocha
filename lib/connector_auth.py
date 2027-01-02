"""Signing in to a connector on the service's own page (lib/connectors.py): OAuth, as MCP's authorization spec has it.

Nobody registers Nocha with a service first: Nocha does it itself when I press Connect (dynamic client registration), so
it works with the services that allow that. begin() gives the page to open, finish() takes what it sent back, and
renew() gets a new access token when the old one is over.

What's kept is a secret, so it's with Nocha's keys: connectors-auth.json in NOCHA_SECRETS, else in the data folder's state/
(in neither do runs read, nor does git keep it). A sign-in is only ever used for the address it was made for.
"""
import base64
import contextlib
import fcntl
import hashlib
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request

import jobs

FILE = (jobs.KEYS.parent if os.environ.get("NOCHA_SECRETS") else jobs.STATE) / "connectors-auth.json"
TIMEOUT = 20
MAX = 1_000_000
PENDING = 15 * 60  # seconds to finish signing in


class ConnectorError(Exception):
    pass


class NeedsSignIn(ConnectorError):
    """The server answered 401. `said`: its WWW-Authenticate."""

    def __init__(self, text, said=""):
        super().__init__(text)
        self.said = said


class Stay(urllib.request.HTTPRedirectHandler):
    """Follows no redirect: the key would go along."""

    def redirect_request(self, *a):
        return None


# ---- what's kept --------------------------------------------------------------------------------


def _read():
    try:
        got = json.loads(FILE.read_text())
    except FileNotFoundError:
        got = {}
    except (OSError, ValueError) as e:
        raise ConnectorError(f"the connectors’ sign-ins can't be read ({e})") from None
    return {"signins": got.get("signins", {}), "pending": got.get("pending", {})}


@contextlib.contextmanager
def _changing():
    """All of it, written back after, also when what's inside fails (a sign-in found to be over is marked so)."""
    FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(FILE.with_suffix(".lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        kept = _read()
        try:
            yield kept
        finally:
            tmp = FILE.with_suffix(".tmp")
            tmp.unlink(missing_ok=True)
            with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
                json.dump(kept, f)
            tmp.replace(FILE)


def signin(cid, url):
    """The connector's sign-in, or None."""
    s = _read()["signins"].get(cid)
    return s if s and s["url"] == url else None


def keep(cid, s):
    with _changing() as kept:
        kept["signins"][cid] = s


def forget(cid):
    """Forgets it here, and asks the service to end it (if it can't be told, it ends by itself or on its page)."""
    with _changing() as kept:
        s = kept["signins"].pop(cid, None)
    if s and s.get("revoke"):
        with contextlib.suppress(ConnectorError):
            _post_form(s["revoke"], {"token": s.get("refresh") or s["access"]}, s)


# ---- asking -------------------------------------------------------------------------------------


def _checked(address, server):
    """An address a server named, to be sent to or opened: https, or http on the computer I typed an http address of."""
    u, at = urllib.parse.urlsplit(str(address)), urllib.parse.urlsplit(server)
    if not (u.scheme == "https" and u.hostname or u.scheme == "http" == at.scheme and u.hostname == at.hostname):
        raise ConnectorError("the service named an address that isn’t safe to use")
    return str(address)


def _get(address, server):
    """A metadata document, or None."""
    try:
        req = urllib.request.Request(_checked(address, server), headers={"Accept": "application/json", "User-Agent": "nocha"})
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            got = json.loads(r.read(MAX))
        return got if isinstance(got, dict) else None
    except (OSError, ValueError, ConnectorError):
        return None


def _send(address, body, headers):
    req = urllib.request.Request(address, body, {"Accept": "application/json", "User-Agent": "nocha", **headers})
    try:
        with urllib.request.build_opener(Stay).open(req, timeout=TIMEOUT) as r:
            text = r.read(MAX)
            return r.status, json.loads(text) if text.strip() else {}
    except urllib.error.HTTPError as e:
        try:
            got = json.loads(e.read(MAX))
        except (OSError, ValueError):
            got = {}
        return e.code, got if isinstance(got, dict) else {}
    except (OSError, ValueError) as e:
        raise ConnectorError(f"the service’s sign-in can’t be reached ({type(e).__name__})") from None


def _post_form(address, fields, client):
    """To a token endpoint, as the client registered."""
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    if client["method"] == "client_secret_basic":
        pair = ":".join(urllib.parse.quote(client[k], safe="") for k in ("client_id", "client_secret"))
        headers["Authorization"] = "Basic " + base64.b64encode(pair.encode()).decode()
    else:
        fields = {**fields, "client_id": client["client_id"], **({"client_secret": client["client_secret"]} if client["method"] == "client_secret_post" else {})}
    return _send(address, urllib.parse.urlencode(fields).encode(), headers)


def _why(got):
    return str(got.get("error_description") or got.get("error") or "it didn’t say why")[:300]


# ---- signing in ---------------------------------------------------------------------------------


def _well_known(base, name):
    """Where a metadata document may be: under the address's path, then at its site."""
    u = urllib.parse.urlsplit(base)
    site, path = f"{u.scheme}://{u.netloc}", u.path.rstrip("/")
    return list(dict.fromkeys([f"{site}/.well-known/{name}{path}", f"{site}/.well-known/{name}"]))


def _discover(url, said):
    """(the resource's metadata, its sign-in server's)."""
    named = re.search(r'resource_metadata="?([^",\s]+)', said)
    places = ([named.group(1)] if named else []) + _well_known(url, "oauth-protected-resource")
    about = next((m for p in places if (m := _get(p, url))), {})
    u = urllib.parse.urlsplit(url)
    issuers = about.get("authorization_servers") or [f"{u.scheme}://{u.netloc}"]
    issuer = str(issuers[0])
    for p in [*_well_known(issuer, "oauth-authorization-server"), *_well_known(issuer, "openid-configuration"),
              f"{issuer.rstrip('/')}/.well-known/openid-configuration"]:
        m = _get(p, url)
        if m and str(m.get("issuer", "")).rstrip("/") == issuer.rstrip("/"):
            return about, m
    raise ConnectorError("The server wants a key: paste one (it has no sign-in page Nocha can use)")


def begin(url, said, redirect, **also):
    """Registers Nocha with the service and gives the page to open. `also` comes back from finish()."""
    about, auth = _discover(url, said)
    if not auth.get("registration_endpoint"):
        raise ConnectorError("This service only lets apps it knows sign in, and Nocha isn’t one yet. If it has keys or tokens, paste one")
    if "S256" not in (auth.get("code_challenge_methods_supported") or []):
        raise ConnectorError("Its sign-in is too old to be safe (no PKCE). If it has keys or tokens, paste one")
    ends = {k: _checked(auth.get(f"{k}_endpoint"), url) for k in ("authorization", "token", "registration")}
    revoke = auth.get("revocation_endpoint")
    offered = auth.get("token_endpoint_auth_methods_supported") or ["client_secret_basic"]
    method = next((m for m in ("none", "client_secret_basic", "client_secret_post") if m in offered), "none")
    scope = re.search(r'\bscope="([^"]+)"', said)
    scope = scope.group(1) if scope else " ".join(map(str, about.get("scopes_supported") or []))
    code, got = _send(ends["registration"], json.dumps({
        "client_name": "Nocha", "redirect_uris": [redirect], "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"], "token_endpoint_auth_method": method, **({"scope": scope} if scope else {})}).encode(),
        {"Content-Type": "application/json"})
    if code not in (200, 201) or not got.get("client_id"):
        raise ConnectorError(f"The service didn’t let Nocha register ({_why(got)})")
    method = got.get("token_endpoint_auth_method") or method
    if method not in ("none", "client_secret_basic", "client_secret_post") or (method != "none" and not got.get("client_secret")):
        raise ConnectorError("The service wants a kind of sign-in Nocha doesn’t know")
    # Who the token is for: what the server calls itself, if that's really it.
    resource = str(about.get("resource") or url)
    if urllib.parse.urlsplit(resource)[:2] != urllib.parse.urlsplit(url)[:2]:
        raise ConnectorError("The server says it’s another one")
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    with _changing() as kept:
        kept["pending"] = {k: p for k, p in kept["pending"].items() if p["at"] > time.time() - PENDING}
        kept["pending"][state] = {
            "at": time.time(), "verifier": verifier, "redirect": redirect, "issuer": auth["issuer"], "also": also,
            "strict": auth.get("authorization_response_iss_parameter_supported") is True,
            "signin": {"url": url, "token": ends["token"], "revoke": _checked(revoke, url) if revoke else "", "resource": resource,
                       "client_id": str(got["client_id"]), "client_secret": str(got.get("client_secret") or ""), "method": method}}
    asked = {"response_type": "code", "client_id": got["client_id"], "redirect_uri": redirect, "state": state, "resource": resource,
             "code_challenge": base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("="),
             "code_challenge_method": "S256", **({"scope": scope} if scope else {})}
    page = ends["authorization"]
    return page + ("&" if urllib.parse.urlsplit(page).query else "?") + urllib.parse.urlencode(asked)


def finish(state, code="", iss="", error=""):
    """What the page sent back → (the sign-in, to keep(), and begin()'s `also`). Each page's answer counts once."""
    with _changing() as kept:
        p = kept["pending"].pop(state, None)
    if not p or p["at"] < time.time() - PENDING:
        raise ConnectorError("That sign-in is over, or was used already: press Connect again")
    if error:
        raise ConnectorError("You didn’t allow it" if error == "access_denied" else f"The service refused ({error[:100]})")
    if (iss or p["strict"]) and iss != p["issuer"]:
        raise ConnectorError("The answer came from another service")
    s = p["signin"]
    status, got = _post_form(s["token"], {"grant_type": "authorization_code", "code": code, "redirect_uri": p["redirect"],
                                          "code_verifier": p["verifier"], "resource": s["resource"]}, s)
    if status != 200:
        raise ConnectorError(f"The service didn’t finish the sign-in ({_why(got)})")
    return {**s, **_tokens(got)}, p["also"]


def _tokens(got):
    if not got.get("access_token") or str(got.get("token_type", "bearer")).lower() != "bearer":
        raise ConnectorError("The service gave no token Nocha can use")
    return {"access": str(got["access_token"]), "refresh": str(got.get("refresh_token") or "")}


OVER = "its sign-in is over: sign in again in Settings → Connectors"


def renew(cid, stale):
    """A new access token in place of `stale`. One run at a time: a refresh token may work only once."""
    with _changing() as kept:
        s = kept["signins"].get(cid)
        if not s:
            raise ConnectorError(OVER)
        if s["access"] != stale:
            return s["access"]  # another run has just renewed it
        status, got = (400, {}) if s.get("lost") or not s["refresh"] else _post_form(
            s["token"], {"grant_type": "refresh_token", "refresh_token": s["refresh"], "resource": s["resource"]}, s)
        if status in (400, 401):
            s["lost"] = True
            raise ConnectorError(OVER)
        if status != 200:
            raise ConnectorError(f"its sign-in couldn’t be renewed now (the service answered {status})")
        new = _tokens(got)
        s.update(access=new["access"], refresh=new["refresh"] or s["refresh"])
        return s["access"]
