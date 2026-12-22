"""Durable queue. An event, its id and the log position are saved in one transaction, so a crash
neither loses an event nor gives it a second id; re-sending the same id is a no-op on the server."""

import json
import os
import sqlite3
import time
import uuid
from pathlib import Path

from .tailer import Position

MAX_REJECTED = 1000

_SCHEMA = """
create table if not exists events (
  seq integer primary key autoincrement, ts text not null, body text not null);
create table if not exists position (
  path text primary key, file_id text not null, offset integer not null,
  tail text not null default '');
create table if not exists meta (key text primary key, value text not null);
create table if not exists rejected (
  seq integer primary key autoincrement, rejected_at real not null, body text not null);
"""


class SpoolBusy(Exception):
    """Another agent is using this spool."""


class WrongDestination(Exception):
    """The queue holds events meant for another server."""


class Spool:
    def __init__(self, path: str | Path):
        path = Path(path)
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        # Holds user names and addresses: owner only (no effect on Windows, see README).
        os.close(os.open(path, os.O_CREAT | os.O_RDWR, 0o600))
        self._db = sqlite3.connect(path, timeout=1)
        try:
            # Two agents on one log would send everything twice under different ids.
            self._db.execute("pragma locking_mode = exclusive")
            self._db.execute("begin exclusive")
            self._db.commit()
            self._db.executescript(_SCHEMA)
            columns = [row[1] for row in self._db.execute("pragma table_info(position)")]
            if "tail" not in columns:  # spool created by the first version
                self._db.execute("alter table position add column tail text not null default ''")
        except sqlite3.OperationalError as error:
            self._db.close()
            if "locked" in str(error):
                raise SpoolBusy(str(path)) from error
            raise

    def close(self) -> None:
        self._db.close()

    def bind(self, origin: str) -> None:
        """Ties the queue to one server: events queued for a test must not reach production."""
        row = self._db.execute("select value from meta where key = 'origin'").fetchone()
        if row and row[0] != origin and (count := self.pending()):
            raise WrongDestination(f"{count} queued events are for {row[0]}")
        with self._db:
            self._db.execute("insert or replace into meta values ('origin', ?)", (origin,))

    def position(self, log: str) -> Position | None:
        row = self._db.execute(
            "select file_id, offset, tail from position where path = ?", (log,)).fetchone()
        return Position(*row) if row else None

    def record(self, log: str, position: Position, events: list[dict]) -> None:
        """Queues the events and advances the position, atomically."""
        rows = [(e["ts"], json.dumps({"event_id": str(uuid.uuid4()), **e})) for e in events]
        with self._db:
            self._db.executemany("insert into events (ts, body) values (?, ?)", rows)
            self._db.execute(
                "insert or replace into position (path, file_id, offset, tail) values (?, ?, ?, ?)",
                (log, position.file_id, position.offset, position.tail))

    def pending(self) -> int:
        return self._db.execute("select count(*) from events").fetchone()[0]

    def next_batch(self, limit: int, max_bytes: int) -> tuple[list[int], list[str]]:
        """Oldest events, as (sequence numbers, JSON bodies)."""
        seqs, bodies, size = [], [], 0
        for seq, body in self._db.execute(
                "select seq, body from events order by seq limit ?", (limit,)):
            size += len(body) + 1  # json.dumps output is ASCII: characters are bytes
            if seqs and size > max_bytes:
                break
            seqs.append(seq)
            bodies.append(body)
        return seqs, bodies

    def delete(self, seqs: list[int]) -> None:
        with self._db:
            self._db.executemany("delete from events where seq = ?", [(s,) for s in seqs])

    def reject(self, seq: int) -> None:
        """Sets aside an event the server will never accept, so it does not block the rest."""
        with self._db:
            self._db.execute(
                "insert into rejected (rejected_at, body) select ?, body from events where seq = ?",
                (time.time(), seq))
            self._db.execute("delete from events where seq = ?", (seq,))
            self._db.execute(
                "delete from rejected where seq <= (select max(seq) from rejected) - ?",
                (MAX_REJECTED,))

    def rejected(self) -> int:
        return self._db.execute("select count(*) from rejected").fetchone()[0]

    def expire(self, before: str) -> int:
        """Drops events older than the server accepts. `before` uses the format of `ts`."""
        with self._db:
            return self._db.execute("delete from events where ts < ?", (before,)).rowcount
