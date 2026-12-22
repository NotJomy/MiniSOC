import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

from minisoc_agent.client import Client
from minisoc_agent.config import Config, ConfigError, check_url, read_token

TOKEN = "msoc_" + "A" * 43


class ClientTest(unittest.TestCase):
    def setUp(self):
        self.requests, self.answer = [], (200, {})
        test = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                test.requests.append((self.path, dict(self.headers), body))
                status, headers = test.answer
                self.send_response(status)
                for name, value in headers.items():
                    self.send_header(name, value)
                self.send_header("Content-Length", "0")
                self.end_headers()

            do_GET = do_POST

            def log_message(self, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        self.client = Client(self.url, TOKEN)

    def test_sends_credentials_and_batch(self):
        reply = self.client.send_events(['{"a":1}', '{"b":2}'])
        self.assertEqual(reply.status, 200)
        self.assertLess(abs(reply.clock_skew_s), 5)
        path, headers, body = self.requests[0]
        self.assertEqual((path, body), ("/api/ingest", b'{"events":[{"a":1},{"b":2}]}'))
        self.assertEqual(headers["Authorization"], f"Bearer {TOKEN}")
        self.assertRegex(headers["X-Minisoc-Timestamp"], r"^\d{10}$")

    def test_never_follows_redirects(self):
        for status in (301, 302, 303, 307, 308):
            self.requests.clear()
            self.answer = (status, {"Location": f"{self.url}/stolen"})
            self.assertEqual(self.client.heartbeat().status, status)
            self.assertEqual(len(self.requests), 1)

    def test_reads_retry_after_and_survives_nonsense(self):
        for value, expected in (("60", 60), ("999999", 3600), ("soon", None), ("²", None)):
            self.answer = (429, {"Retry-After": value})
            self.assertEqual(self.client.heartbeat().retry_after, expected)

    def test_network_error_is_status_zero(self):
        self.assertEqual(Client("http://127.0.0.1:1", TOKEN).heartbeat().status, 0)


class ConfigTest(unittest.TestCase):
    def test_https_required_except_localhost(self):
        self.assertEqual(check_url("https://soc.test/"), "https://soc.test")
        self.assertEqual(check_url("http://localhost:3000"), "http://localhost:3000")
        for url in ("http://soc.test", "http://localhost.evil.test", "https://u:p@soc.test",
                    "https://soc.test/api", "ftp://localhost", "soc.test", "https://soc.test:x", ""):
            with self.assertRaises(ConfigError, msg=url):
                check_url(url)

    def test_token_comes_from_the_environment_and_is_not_printed(self):
        with mock.patch.dict(os.environ, {"MINISOC_TOKEN": TOKEN}):
            self.assertEqual(read_token(), TOKEN)
        with mock.patch.dict(os.environ, {"MINISOC_TOKEN": "msoc_short"}):
            with self.assertRaises(ConfigError) as caught:
                read_token()
            self.assertNotIn("msoc_short", str(caught.exception))
        self.assertNotIn(TOKEN, repr(Config("https://a.test", "l", "s", False, TOKEN)))
