"""A run's way out to the network: a small HTTP proxy, one per run, in the process that starts it.

Landlock lets a confined run connect only to this proxy's port (lib/runner.py, landlocked; Linux
6.7 or later), and the run finds it through HTTPS_PROXY / HTTP_PROXY, which Pi, curl, Python
and most tools follow. The proxy then decides where it may go, so the job's `web` rule is held by the
operating system too, not only by Pi's own permissions (docs/what-a-job-can-do.md):

- `web = true`: any public address on ports 80 and 443 (NOCHA_RUN_PORTS). Never this machine, the local
  network or the tailnet (100.64.0.0/10), so not Nocha, whatever address it's reached at.
- `web = false`: only the configured provider domains on port 443. An empty list blocks all external connections.

A pi run whose provider has no web search asks SEARCH_HOST here, and this process does the searching
(lib/websearch.py), so the search service's key never enters the run.

A pi run on a server of your own asks MODEL_HOST the same way (lib/local_model.py): chat requests only.

A run with connectors asks CONNECTORS_HOST the same way (lib/connectors.py), with the web or without it: this process
calls the server, so its key never enters the run either.

The name is looked up here and the connection made to the address that was checked, so a name that
changes its answer (DNS rebinding) can't slip a local address in. What it refused is kept (refused),
so a run's log can say why a page didn't load.
"""
import ipaddress
import json
import os
import socket
import threading

PORTS = tuple(int(p) for p in os.environ.get("NOCHA_RUN_PORTS", "80,443").split(",") if p.strip() and p.strip() != "53")
HEAD_MAX = 64 * 1024
SEARCH_HOST = "search.nocha.internal"  # not a real name: answered here, never looked up
MODEL_HOST = "model.nocha.internal"  # nor this
CONNECTORS_HOST = "connectors.nocha.internal"  # nor this
CONNECTORS_MAX = 1024 * 1024  # a call, with what it sends
MODEL_PATH = "/v1/chat/completions"
MODEL_MAX = 64 * 1024 * 1024  # a request: the whole conversation


def is_service(host, service):
    """Whether host is one of the domains the run's model is served from."""
    host = host.lower().rstrip(".")
    return any(host == d or host.endswith("." + d) for d in service)


NAT64 = ipaddress.ip_network("64:ff9b::/96")
# Not out on the internet, whatever this Python's is_global says of them: other ways of writing an IPv4 address (the
# old ::1.2.3.4, 6to4, Teredo, NAT64 inside a network), documentation, and the old site-local ones.
NOT_PUBLIC = [ipaddress.ip_network(n) for n in ("::/96", "64:ff9b:1::/48", "2001::/23", "2002::/16", "3fff::/20", "fec0::/10")]


def is_public(ip):
    """Whether an address is out on the internet. An IPv6 one that stands for an IPv4 one is as public as that is.
    Nocha's own fetches go by the same (isPrivateAddress in web/src/server/link-titles.server.ts); the same cases
    test both: tests/same-rules.json."""
    if ip.version == 6:
        if ip.ipv4_mapped:
            return is_public(ip.ipv4_mapped)
        if ip in NAT64:
            return is_public(ipaddress.ip_address(int(ip) & 0xFFFFFFFF))
        if any(ip in n for n in NOT_PUBLIC):
            return False
    return ip.is_global and not ip.is_multicast


class Refused(Exception):
    pass


class Proxy:
    """Proxy(web).start() → its port on 127.0.0.1; close() when the run is over."""

    def __init__(self, web, resolve=socket.getaddrinfo, service=(), search=None, model=None, connectors=None):
        self.web = web
        self.search = search  # query → text, for SEARCH_HOST; None: no searching here
        self.model = model  # (socket, request body) → answers it, for MODEL_HOST; None: no server of your own
        self.connectors = connectors  # what's asked → its answer, for CONNECTORS_HOST; None: this run has none
        self.service = service
        self.resolve = resolve
        self.refused = []  # "host:port: why", in order, without repeats
        self.sock = None

    # ---- the rules ----------------------------------------------------------------------------

    def address(self, host, port):
        """The address to connect to for host:port, or Refused with why."""
        if not self.web and not is_service(host, self.service):
            raise Refused("this job has no web access (web = false)")
        if port not in (PORTS if self.web else (443,)):
            raise Refused(f"port {port} isn't open to runs")
        try:
            infos = self.resolve(host, port, type=socket.SOCK_STREAM)
        except (OSError, UnicodeError) as e:
            raise Refused(f"no such name ({e})") from None
        addrs = [i[4][0] for i in infos]
        for a in addrs:
            ip = ipaddress.ip_address(a.split("%")[0])
            if not is_public(ip):
                raise Refused(f"{a} isn't a public address (this machine, the local network or the tailnet)")
        if not addrs:
            raise Refused("no address")
        return infos[0][0], infos[0][4]

    def note(self, host, port, why):
        line = f"{host}:{port}: {why}"
        if line not in self.refused:
            self.refused.append(line)

    # ---- the proxy ----------------------------------------------------------------------------

    def start(self):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(64)
        threading.Thread(target=self._accept, daemon=True).start()
        return self.sock.getsockname()[1]

    def env(self, port):
        """What a run's environment gets so its tools use this proxy."""
        url = f"http://127.0.0.1:{port}"
        return {k: url for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY", "all_proxy")}

    def close(self):
        if self.sock:
            try:
                self.sock.close()
            except OSError:
                pass

    def _accept(self):
        while True:
            try:
                c, _ = self.sock.accept()
            except OSError:
                return
            threading.Thread(target=self._serve, args=(c,), daemon=True).start()

    def _serve(self, c):
        up = None
        try:
            c.settimeout(30)
            if (got := read_head(c)) is None:
                return
            lines, rest = got
            method, target, version = (lines[0].split(" ") + ["", ""])[:3]
            if method.upper() == "CONNECT":
                host, port = split_host(target, 443)
                if self.model and host.lower() == MODEL_HOST:
                    # pi tunnels plain http too: the request is in the tunnel, which ends here.
                    c.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
                    got = read_head(c, rest)
                    return self._model(c, *got) if got else None
                up = self._open(c, host, port)
                if up is None:
                    return
                c.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
                if rest:
                    up.sendall(rest)
            else:
                # A plain-http request: absolute URL in the request line (http://host/path).
                if not target.lower().startswith("http://"):
                    return self._answer(c, 400, "a proxy request needs a full http:// address")
                hostport, _, path = target[7:].partition("/")
                host, port = split_host(hostport, 80)
                if self.web and self.search and host.lower() == SEARCH_HOST:
                    return self._search(c, lines, rest)
                if self.connectors and host.lower() == CONNECTORS_HOST:
                    return self._connector(c, lines, rest)
                if self.model and host.lower() == MODEL_HOST:
                    return self._model(c, [f"{method} /{path} {version}", *lines[1:]], rest)
                up = self._open(c, host, port)
                if up is None:
                    return
                kept = [h for h in lines[1:] if not h.lower().startswith(("proxy-", "connection:"))]
                out = "\r\n".join([f"{method} /{path} {version}", *kept, "Connection: close"]) + "\r\n\r\n"
                up.sendall(out.encode("latin-1") + rest)
            c.settimeout(None)
            up.settimeout(None)
            pipe(c, up)
        except (OSError, ValueError):
            pass
        finally:
            for s in (c, up):
                if s:
                    try:
                        s.close()
                    except OSError:
                        pass

    def _search(self, c, lines, body):
        """POST {"query"} → {"text"} or {"error"}."""
        body = read_body(c, lines, body, HEAD_MAX)
        if body is None:
            return self._answer(c, 400, "a search is a POST with a query")
        try:
            out = {"text": self.search(str(json.loads(body)["query"]))}
        except Exception as e:  # the model is told, and goes on without
            out = {"error": str(e)}
        self._answer(c, 200, json.dumps(out))

    def _connector(self, c, lines, body):
        """POST what's asked (connectors.Connectors) → its answer, or {"error"}."""
        body = read_body(c, lines, body, CONNECTORS_MAX)
        if body is None:
            return self._answer(c, 400, "a call is a POST with what it asks, 1 MB at most")
        try:
            out = self.connectors(json.loads(body))
        except Exception as e:  # the model is told, and goes on without
            out = {"error": str(e)}
        self._answer(c, 200, json.dumps(out))

    def _model(self, c, lines, body):
        method, path = (lines[0].split(" ") + [""])[:2]
        if (method, path) != ("POST", MODEL_PATH):
            self.note(MODEL_HOST, 80, f"{method} {path}: runs may only chat with the model")
            return self._answer(c, 403, "refused by Nocha: runs may only chat with the model")
        body = read_body(c, lines, body, MODEL_MAX)
        if body is None:
            return self._answer(c, 400, "a chat request needs a body and its length")
        c.settimeout(None)
        self.model(c, body)

    def _open(self, c, host, port):
        try:
            family, addr = self.address(host, port)
        except Refused as e:
            self.note(host, port, str(e))
            self._answer(c, 403, f"refused by Nocha: {host}:{port}: {e}")
            return None
        up = socket.socket(family, socket.SOCK_STREAM)
        up.settimeout(30)
        try:
            up.connect(addr)
        except OSError as e:
            up.close()
            self._answer(c, 502, f"{host}:{port}: {e}")
            return None
        return up

    @staticmethod
    def _answer(c, code, text):
        reason = {200: "OK", 400: "Bad Request", 403: "Forbidden", 502: "Bad Gateway"}[code]
        body = (text + "\n").encode()
        try:
            c.sendall(f"HTTP/1.1 {code} {reason}\r\nContent-Type: text/plain\r\nContent-Length: {len(body)}\r\n"
                      f"Connection: close\r\n\r\n".encode() + body)
        except OSError:
            pass


def read_head(c, data=b""):
    """(a request's lines, what came after them), `data` being what's been read of it; None: it's no request."""
    while b"\r\n\r\n" not in data:
        chunk = c.recv(4096)
        if not chunk or len(data) > HEAD_MAX:
            return None
        data += chunk
    head, rest = data.split(b"\r\n\r\n", 1)
    return head.decode("latin-1").split("\r\n"), rest


def read_body(c, lines, start, most):
    """A request's whole body (`start`: what's been read of it), or None: no length, or more than `most`."""
    sizes = [h.partition(":")[2] for h in lines[1:] if h.lower().startswith("content-length:")]
    size = int(sizes[0]) if sizes else 0
    if not 0 < size <= most:
        return None
    body = bytearray(start)
    while len(body) < size and (chunk := c.recv(65536)):
        body += chunk
    return bytes(body[:size]) if len(body) >= size else None


def split_host(hostport, default):
    """'example.com:443' → ('example.com', 443); '[::1]:80' → ('::1', 80)."""
    if hostport.startswith("["):
        host, _, rest = hostport[1:].partition("]")
        port = rest[1:] if rest.startswith(":") else ""
    else:
        host, _, port = hostport.rpartition(":") if hostport.count(":") == 1 else (hostport, "", "")
    if not host:
        raise ValueError(hostport)
    return host, int(port) if port else default


def pipe(a, b):
    """Copies both ways until either side is done."""
    def one(src, dst):
        try:
            while data := src.recv(65536):
                dst.sendall(data)
        except OSError:
            pass
        for s, how in ((dst, socket.SHUT_WR), (src, socket.SHUT_RD)):
            try:
                s.shutdown(how)
            except OSError:
                pass

    t = threading.Thread(target=one, args=(b, a), daemon=True)
    t.start()
    one(a, b)
    t.join()
