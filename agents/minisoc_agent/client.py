"""HTTPS client. The token only travels to the configured origin and is never logged."""

import http.client
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from email.utils import parsedate_to_datetime

TIMEOUT_S = 10


@dataclass(frozen=True)
class Reply:
    """status 0: no answer (network error or timeout)."""
    status: int
    retry_after: int | None = None
    clock_skew_s: float | None = None


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """urllib would forward the Authorization header to the new location."""

    def redirect_request(self, *args, **kwargs):
        return None


def _reply(status: int, headers) -> Reply:
    retry = headers.get("Retry-After", "")
    skew = None
    try:
        skew = time.time() - parsedate_to_datetime(headers["Date"]).timestamp()
    except (TypeError, ValueError):
        pass
    return Reply(
        status,
        min(int(retry), 3600) if retry.isascii() and retry.isdigit() and len(retry) < 10 else None,
        skew)


class Client:
    def __init__(self, url: str, token: str):
        self._url, self._token = url, token
        handlers: list = [_NoRedirect()]
        if url.startswith("http:"):  # localhost only (see config): never through a proxy
            handlers.append(urllib.request.ProxyHandler({}))
        self._opener = urllib.request.build_opener(*handlers)

    def send_events(self, bodies: list[str]) -> Reply:
        return self._post("/api/ingest", ('{"events":[' + ",".join(bodies) + "]}").encode())

    def heartbeat(self) -> Reply:
        return self._post("/api/agents/heartbeat", b"")

    def _post(self, path: str, body: bytes) -> Reply:
        request = urllib.request.Request(self._url + path, data=body, method="POST", headers={
            "Authorization": f"Bearer {self._token}",
            "X-MiniSOC-Timestamp": str(int(time.time())),
            "Content-Type": "application/json",
            "User-Agent": "minisoc-agent",
        })
        try:
            with self._opener.open(request, timeout=TIMEOUT_S) as response:
                return _reply(response.status, response.headers)
        except urllib.error.HTTPError as error:
            with error:
                return _reply(error.code, error.headers)
        except (OSError, http.client.HTTPException):
            return Reply(0)
