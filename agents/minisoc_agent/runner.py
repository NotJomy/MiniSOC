"""Main loop: read the log, queue, send, heartbeat. One thread; `tick` never sleeps."""

import logging
import os
import random
import time
from datetime import datetime, timedelta, timezone

from .client import Client, Reply
from .parser import parse_line
from .spool import Spool
from .tailer import end_of, read_new

log = logging.getLogger("minisoc_agent")

MAX_BATCH = 100
MAX_BATCH_BYTES = 200_000  # the server limit is 256 KiB
MAX_PENDING = 100_000
SEND_INTERVAL_S = 1.1  # stays under 60 requests per minute
HEARTBEAT_S = 30
BACKOFF_MAX_S = 300
# The server accepts events up to 7 days old; the margin covers clock differences.
MISSING_LOG_WARNING_S = 60
# More rejections in a row than this point to the server, not to the events.
MAX_REJECTIONS_IN_A_ROW = 3
MAX_EVENT_AGE = timedelta(days=7) - timedelta(minutes=10)


class Unauthorized(Exception):
    """The token was revoked or rotated, or this clock is wrong. Retrying cannot help."""


def backoff(attempt: int) -> float:
    """Exponential with full jitter: agents cut off together do not come back in step."""
    return random.uniform(0, min(BACKOFF_MAX_S, 2 ** min(attempt, 10)))


class Runner:
    def __init__(self, client: Client, spool: Spool, log_path: str, from_start: bool = False):
        self._client, self._spool, self._log_path = client, spool, log_path
        self._limit = MAX_BATCH
        self._failures = 0
        self._rejections = 0
        self._next_missing_warning = 0.0
        self._next_send = 0.0
        self._next_beat = 0.0
        if spool.position(log_path) is None and not from_start:
            # Remember where "new" starts, so lines written while stopped are not skipped.
            if position := end_of(log_path):
                spool.record(log_path, position, [])

    def tick(self, now: float | None = None) -> None:
        now = time.monotonic() if now is None else now
        self._collect(now)
        if now >= self._next_beat:
            self._next_beat = now + HEARTBEAT_S
            self._beat()
        if now >= self._next_send:
            self._send(now)

    def _collect(self, now: float) -> None:
        if now >= self._next_missing_warning and not os.path.exists(self._log_path):
            # The heartbeat says Online, so this must not go unnoticed. It may still appear.
            self._next_missing_warning = now + MISSING_LOG_WARNING_S
            log.warning("%s does not exist: nothing is being monitored", self._log_path)
        # When the queue is full the log file itself is the queue: nothing is dropped.
        while self._spool.pending() < MAX_PENDING:
            chunk = read_new(self._log_path, self._spool.position(self._log_path))
            if chunk is None:
                return
            if chunk.gap:
                log.warning("the log was rotated or truncated and its unread end was not found;"
                            " some lines may be lost")
            events = [event for line in chunk.lines for event in parse_line(line)]
            self._spool.record(self._log_path, chunk.position, events)
            if not chunk.lines and not events:
                return

    def _beat(self) -> None:
        reply = self._client.heartbeat()
        self._check_auth(reply)
        if reply.status != 200:
            log.warning("heartbeat failed (%s)", reply.status or "no answer")

    def _send(self, now: float) -> None:
        oldest = datetime.now(timezone.utc) - MAX_EVENT_AGE
        cutoff = oldest.isoformat(timespec="milliseconds").replace("+00:00", "Z")
        if expired := self._spool.expire(cutoff):
            log.warning("dropped %d events older than 7 days", expired)

        seqs, bodies = self._spool.next_batch(self._limit, MAX_BATCH_BYTES)
        if not seqs:
            self._limit = MAX_BATCH
            return
        reply = self._client.send_events(bodies)
        self._check_auth(reply)
        self._next_send = now + SEND_INTERVAL_S

        if reply.status == 200:
            # A crash before this line re-sends the batch with the same ids: no duplicates.
            self._spool.delete(seqs)
            self._failures = self._rejections = 0
            log.info("sent %d events, %d pending", len(seqs), self._spool.pending())
        elif reply.status in (400, 413):
            self._isolate(seqs, now)
        else:
            wait = backoff(self._failures)
            if reply.retry_after is not None:
                wait += reply.retry_after
            self._failures += 1
            self._next_send = now + max(wait, SEND_INTERVAL_S)
            log.warning("send failed (%s), retrying in %.0f s; %d pending",
                        reply.status or "no answer", max(wait, SEND_INTERVAL_S), self._spool.pending())

    def _isolate(self, seqs: list[int], now: float) -> None:
        """One bad event rejects its whole batch: halve until it is alone, then set it aside.

        If nothing is accepted in between, the fault is probably in the server: slow down, so
        that good events stay queued while it is repaired, without ever blocking on a bad one.
        """
        if len(seqs) > 1:
            self._limit = len(seqs) // 2
            return
        self._spool.reject(seqs[0])
        self._limit = MAX_BATCH
        self._rejections += 1
        if self._rejections >= MAX_REJECTIONS_IN_A_ROW:
            wait = min(BACKOFF_MAX_S, 30 * 2 ** min(self._rejections - MAX_REJECTIONS_IN_A_ROW, 5))
            self._next_send = now + wait
            log.error("%d events rejected in a row: is the server working? Next try in %d s",
                      self._rejections, wait)
        log.error("the server rejected an event; kept in the `rejected` table of the spool")

    @staticmethod
    def _check_auth(reply: Reply) -> None:
        if reply.status != 401:
            return
        if reply.clock_skew_s is not None and abs(reply.clock_skew_s) > 240:
            raise Unauthorized(f"this clock is off by {reply.clock_skew_s:.0f} s; synchronize it")
        raise Unauthorized("token rejected: revoked, rotated or wrong")
