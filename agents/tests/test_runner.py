import json
import logging
import os
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from minisoc_agent import runner as runner_module
from minisoc_agent.client import Reply
from minisoc_agent.runner import Runner, Unauthorized, backoff
from minisoc_agent.spool import Spool, SpoolBusy, WrongDestination


class FakeServer:
    """Deduplicates by event_id and rejects batches with a poisoned event, like the real one."""

    def __init__(self):
        self.stored, self.calls, self.beats = {}, 0, 0
        self.next: list[Reply] = []
        self.lose_reply = False
        self.poison = set()

    def heartbeat(self):
        self.beats += 1
        return Reply(200)

    def send_events(self, bodies):
        self.calls += 1
        if self.next:
            return self.next.pop(0)
        events = [json.loads(b) for b in bodies]
        assert 0 < len(events) <= 100
        if any(e["user"] in self.poison for e in events):
            return Reply(400)
        for e in events:
            self.stored.setdefault(e["event_id"], e)
        if self.lose_reply:
            self.lose_reply = False
            return Reply(0)
        return Reply(200)

    def users(self):
        return [e["user"] for e in self.stored.values()]


class RunnerTest(unittest.TestCase):
    def setUp(self):
        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, logging.NOTSET)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.log = os.path.join(self.tmp.name, "auth.log")
        self.server, self.now = FakeServer(), 0.0
        self.spool = None
        self.addCleanup(lambda: self.spool.close())
        open(self.log, "w").close()
        self.start()

    def start(self, **kwargs):
        """Also used as a restart: all state must come from disk."""
        if self.spool:
            self.spool.close()
        self.spool = Spool(os.path.join(self.tmp.name, "spool.db"))
        self.runner = Runner(self.server, self.spool, self.log, **kwargs)

    def attempts(self, *users, age=timedelta()):
        ts = (datetime.now(timezone.utc) - age).isoformat()
        with open(self.log, "a", newline="\n") as f:
            f.writelines(f"{ts} h sshd[1]: Failed password for {u} from 203.0.113.7 port 1 ssh2\n" for u in users)

    def run_for(self, seconds):
        for _ in range(seconds):
            self.now += 1
            self.runner.tick(self.now)

    def test_lost_reply_and_crash_do_not_duplicate(self):
        self.attempts("a", "b")
        self.server.lose_reply = True
        self.runner.tick(1)
        self.assertEqual(self.spool.pending(), 2)
        self.start()
        self.run_for(5)
        self.assertEqual(self.server.users(), ["a", "b"])
        self.assertEqual((self.server.calls, self.spool.pending()), (2, 0))

    def test_outage_keeps_everything_and_reads_lines_written_while_stopped(self):
        self.server.next = [Reply(0), Reply(503), Reply(500)]
        self.attempts("a")
        self.run_for(1)
        self.start()
        self.spool.close()
        self.attempts("b")
        self.start()
        self.run_for(60)
        self.assertEqual(self.server.users(), ["a", "b"])

    def test_first_run_skips_or_sends_existing_lines(self):
        for from_start, expected in ((False, ["new"]), (True, ["old", "new"])):
            self.log = os.path.join(self.tmp.name, f"{from_start}.log")
            self.server.stored.clear()
            self.attempts("old")
            self.start(from_start=from_start)
            self.attempts("new")
            self.run_for(5)
            self.assertEqual(self.server.users(), expected)

    def test_honours_retry_after(self):
        self.server.next = [Reply(429, retry_after=60)]
        self.attempts("a")
        self.run_for(60)
        self.assertEqual(self.server.calls, 1)
        self.run_for(5)
        self.assertEqual(self.server.users(), ["a"])

    def test_sets_a_poisoned_event_aside_and_sends_the_rest(self):
        users = [f"u{i}" for i in range(250)]
        self.server.poison = {"u0", "u137"}
        self.attempts(*users)
        self.run_for(120)
        self.assertEqual(self.server.users(), [u for u in users if u not in self.server.poison])
        self.assertEqual((self.spool.rejected(), self.spool.pending()), (2, 0))

    def test_unauthorized_stops_and_keeps_the_queue(self):
        self.server.next = [Reply(401)]
        self.attempts("a")
        with self.assertRaisesRegex(Unauthorized, "token rejected"):
            self.run_for(1)
        self.assertEqual(self.spool.pending(), 1)
        self.server.heartbeat = lambda: Reply(401, clock_skew_s=900)
        self.start()
        with self.assertRaisesRegex(Unauthorized, "clock"):
            self.run_for(1)

    def test_drops_events_the_server_would_refuse_as_too_old(self):
        self.attempts("ancient", age=timedelta(days=8))
        self.attempts("recent", age=timedelta(days=6))
        self.run_for(5)
        self.assertEqual(self.server.users(), ["recent"])
        self.assertEqual(self.spool.rejected(), 0)

    def test_full_queue_pauses_reading_without_losing_lines(self):
        with mock.patch.object(runner_module, "MAX_PENDING", 1):
            self.server.next = [Reply(0)]
            self.attempts("a")
            self.run_for(1)
            self.attempts("b")
            self.run_for(1)
            self.assertEqual(self.spool.pending(), 1)
            self.run_for(20)
        self.assertEqual(self.server.users(), ["a", "b"])

    def test_heartbeats_continue_while_sending_fails(self):
        self.server.next = [Reply(500)] * 1000
        self.attempts("a")
        self.run_for(120)
        self.assertEqual(self.server.beats, 4)
        self.assertLess(self.server.calls, 60)

    def test_second_agent_on_the_same_spool_is_refused(self):
        with self.assertRaises(SpoolBusy):
            Spool(os.path.join(self.tmp.name, "spool.db"))

    def test_server_rejecting_everything_does_not_drain_the_queue(self):
        users = [f"u{i}" for i in range(50)]
        self.server.poison = set(users)
        self.attempts(*users)
        self.run_for(1800)
        self.assertLess(self.spool.rejected(), 15)
        rejected = self.spool.rejected()
        self.server.poison = set()
        self.run_for(400)
        self.assertEqual(len(self.server.stored), 50 - rejected)

    def test_missing_log_warns_periodically_and_is_read_once_it_appears(self):
        logging.disable(logging.NOTSET)
        os.remove(self.log)
        self.log = os.path.join(self.tmp.name, "later.log")
        self.start()
        with self.assertLogs("minisoc_agent", "WARNING") as caught:
            self.run_for(120)
        self.assertEqual(sum("does not exist" in line for line in caught.output), 2)
        self.attempts("a")
        self.run_for(5)
        self.assertEqual(self.server.users(), ["a"])

    def test_pending_events_never_go_to_another_server(self):
        self.spool.bind("http://localhost:3000")
        self.server.next = [Reply(0)]
        self.attempts("a")
        self.run_for(1)
        with self.assertRaises(WrongDestination):
            self.spool.bind("https://soc.test")
        self.spool.bind("http://localhost:3000")
        self.run_for(10)
        self.spool.bind("https://soc.test")  # empty queue: free to change

    def test_opens_a_spool_of_the_first_version(self):
        path = os.path.join(self.tmp.name, "v1.db")
        db = sqlite3.connect(path)
        db.execute("create table position (path text primary key, file_id text not null, offset integer not null)")
        db.execute("insert into position values ('l', '1:2', 3)")
        db.commit()
        db.close()
        spool = Spool(path)
        self.addCleanup(spool.close)
        self.assertEqual(spool.position("l").offset, 3)

    def test_backoff_grows_and_is_capped(self):
        with mock.patch("random.uniform", lambda low, high: high):
            self.assertEqual([backoff(n) for n in (0, 1, 3, 50)], [1, 2, 8, 300])
