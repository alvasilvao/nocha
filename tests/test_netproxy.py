"""lib/netproxy.py: where a confined run's connections may go (docs/what-a-job-can-do.md)."""
import socket
import threading
import unittest
import urllib.error
import urllib.request

import support  # noqa: F401  (lib/ on the path)
import netproxy


def resolver(table):
    def resolve(host, port, type=None):
        if host not in table:
            raise socket.gaierror("unknown")
        return [(socket.AF_INET6 if ":" in a else socket.AF_INET, type, 6, "", (a, port)) for a in table[host]]
    return resolve


NAMES = resolver({"example.com": ["93.184.215.14"], "api.anthropic.com": ["160.79.104.10"],
                  "nocha.tail.ts.net": ["100.101.102.103"], "router": ["192.168.1.1"], "me": ["127.0.0.1"],
                  "sneaky.example": ["93.184.215.14", "10.0.0.5"], "v6": ["2606:4700::1"], "v6-local": ["fd7a:115c:a1e0::1"],
                  "mapped": ["::ffff:127.0.0.1"]})


class Rules(unittest.TestCase):
    def ok(self, proxy, host, port=443):
        proxy.address(host, port)

    def no(self, proxy, host, port=443, why=""):
        with self.assertRaises(netproxy.Refused) as e:
            proxy.address(host, port)
        self.assertIn(why, str(e.exception))

    def test_with_web_public_addresses_only(self):
        p = netproxy.Proxy(True, NAMES)
        for host in ("example.com", "api.anthropic.com", "v6"):
            self.ok(p, host)
        self.ok(p, "example.com", 80)
        for host in ("nocha.tail.ts.net", "router", "me", "v6-local", "mapped", "sneaky.example"):
            self.no(p, host, why="isn't a public address")
        self.no(p, "example.com", 22, why="port 22")
        self.no(p, "nowhere", why="no such name")

    def test_ipv6_forms_of_ipv4_addresses(self):
        import ipaddress
        for a, public in (("64:ff9b::7f00:1", False), ("64:ff9b::a00:1", False), ("64:ff9b::808:808", True), ("::ffff:10.0.0.1", False),
                          ("::ffff:8.8.8.8", True), ("::7f00:1", False), ("2002:7f00:1::", False), ("2002:c0a8:101::1", False),
                          ("64:ff9b:1::a00:1", False), ("::1", False), ("fd7a:115c:a1e0::1", False), ("2606:4700::1111", True), ("100.100.1.1", False)):
            self.assertEqual(netproxy.is_public(ipaddress.ip_address(a)), public, a)

    def test_without_web_no_implicit_provider(self):
        p = netproxy.Proxy(False, NAMES)
        self.no(p, "api.anthropic.com", why="no web access")
        self.no(p, "example.com", why="no web access")

    def test_without_web_only_selected_service(self):
        p = netproxy.Proxy(False, NAMES, service=("anthropic.com",))
        self.ok(p, "api.anthropic.com")
        self.no(p, "example.com", why="no web access")
        self.no(p, "anthropic.com.evil.example", why="no web access")
        self.no(p, "api.anthropic.com", 80, why="port 80")

    def test_host_and_port(self):
        self.assertEqual(netproxy.split_host("a.b:8443", 443), ("a.b", 8443))
        self.assertEqual(netproxy.split_host("a.b", 80), ("a.b", 80))
        self.assertEqual(netproxy.split_host("[::1]:80", 443), ("::1", 80))


class Through(unittest.TestCase):
    """The proxy itself, to a stand-in site on this machine (let through by a resolver that says it's public)."""

    def setUp(self):
        self.site = socket.socket()
        self.site.bind(("127.0.0.1", 0))
        self.site.listen(5)
        port = self.site.getsockname()[1]

        def serve():
            while True:
                try:
                    c, _ = self.site.accept()
                except OSError:
                    return
                req = c.recv(65536)
                body = req.split(b"\r\n", 1)[0]
                c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\nConnection: close\r\n\r\n%s" % (len(body), body))
                c.close()

        threading.Thread(target=serve, daemon=True).start()
        self.proxy = netproxy.Proxy(True, lambda h, p, type=None: [(socket.AF_INET, type, 6, "", ("127.0.0.1", port))])
        self.proxy.address = lambda host, p: (socket.AF_INET, ("127.0.0.1", port)) if host == "site.example" else (_ for _ in ()).throw(netproxy.Refused("nope"))
        self.url = f"http://127.0.0.1:{self.proxy.start()}"

    def tearDown(self):
        self.proxy.close()
        self.site.close()

    def get(self, url):
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({"http": self.url}))
        with opener.open(url, timeout=10) as r:
            return r.read().decode()

    def test_plain_http_goes_through_with_the_path_only(self):
        self.assertEqual(self.get("http://site.example/a/b?c=1"), "GET /a/b?c=1 HTTP/1.1")

    def test_refused_says_why(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.get("http://other.example/")
        self.assertEqual(e.exception.code, 403)
        self.assertIn("nope", e.exception.read().decode())
        self.assertEqual(self.proxy.refused, ["other.example:80: nope"])

    def test_connect_tunnels(self):
        port = int(self.url.rsplit(":", 1)[1])
        with socket.create_connection(("127.0.0.1", port), timeout=10) as s:
            s.sendall(b"CONNECT site.example:443 HTTP/1.1\r\nHost: site.example:443\r\n\r\n")
            self.assertTrue(s.recv(1024).startswith(b"HTTP/1.1 200"))
            s.sendall(b"PING x HTTP/1.1\r\n\r\n")
            self.assertIn(b"PING x", s.recv(1024))


if __name__ == "__main__":
    unittest.main()
