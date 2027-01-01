"""A model on a server of your own (Ollama, LM Studio, llama.cpp, vLLM: anything with OpenAI's chat API),
which pi runs as local/<model>. Settings → AI writes where it is with Nocha's keys (nocha_home.KEYS): LOCAL_MODEL_URL,
LOCAL_MODEL_KEY (if it wants one) and LOCAL_MODEL_CONTEXT.

The run never gets the address or the key, or a way to the server: it asks its proxy (lib/netproxy.py,
MODEL_HOST), and this process passes on chat requests and nothing else, so a run can't delete a model or
reach what else is on that computer.
"""
import http.client
import json
import queue
import socket
import threading
import urllib.parse

import jobs

CONTEXT = 32768  # tokens, when Settings doesn't say
PATH = "/chat/completions"
KEEP_ALIVE = 20  # seconds between signs of life while a slow model reads: pi gives up after 5 silent minutes
CONNECT_TIMEOUT = 10


def url():
    """Its base address, e.g. http://host.docker.internal:11434/v1; "" when there's none."""
    return jobs.env_value("LOCAL_MODEL_URL").rstrip("/")


def context():
    try:
        return int(jobs.env_value("LOCAL_MODEL_CONTEXT") or CONTEXT)
    except ValueError:
        return CONTEXT


def _head(status, reason, kind):
    return f"HTTP/1.1 {status} {reason}\r\nContent-Type: {kind}\r\nConnection: close\r\n\r\n".encode()


def _error(text):
    return json.dumps({"error": {"message": text}}).encode()


def forward(c, body, base=None):
    """Sends a chat request's body to the server and its answer, as it comes, to the socket c."""
    base = url() if base is None else base
    if not base:
        return c.sendall(_head(503, "Unavailable", "application/json") + _error("no model server is set (Settings → AI)"))
    at = urllib.parse.urlsplit(base)
    kind = http.client.HTTPSConnection if at.scheme == "https" else http.client.HTTPConnection
    conn = kind(at.hostname, at.port, timeout=CONNECT_TIMEOUT)
    key = jobs.env_value("LOCAL_MODEL_KEY")
    answers = queue.Queue()

    def ask():
        try:
            conn.connect()
            conn.sock.settimeout(None)  # a slow computer may take many minutes to read a long prompt
            conn.request("POST", at.path + PATH, body, {
                "Content-Type": "application/json", **({"Authorization": f"Bearer {key}"} if key else {})})
            answers.put(conn.getresponse())
        except (OSError, http.client.HTTPException) as e:
            answers.put(e)

    threading.Thread(target=ask, daemon=True).start()
    started = False  # our own 200 has gone out, so an error can only be told inside the stream
    try:
        while True:
            try:
                r = answers.get(timeout=KEEP_ALIVE)
                break
            except queue.Empty:
                c.sendall((b"" if started else _head(200, "OK", "text/event-stream")) + b": still working\n\n")
                started = True
        if isinstance(r, Exception):
            status, reason, said = 502, "Bad Gateway", _error(f"your model server doesn't answer ({r})")
        elif r.status != 200:
            status, reason, said = r.status, r.reason, r.read(20_000)
        else:
            if not started:
                c.sendall(_head(200, "OK", r.getheader("Content-Type", "text/event-stream")))
            while data := r.read1(65536):
                c.sendall(data)
            return
        if started:
            try:
                said = json.dumps(json.loads(said)).encode()  # one line
            except ValueError:
                said = _error(said.decode("utf-8", "replace"))
            c.sendall(b"data: " + said + b"\n\n")
        else:
            c.sendall(_head(status, reason, "application/json") + said)
    finally:
        # The run is over or gave up: the server stops working on it too.
        if conn.sock:
            try:
                conn.sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        conn.close()
