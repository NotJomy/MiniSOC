import json
import unittest
from datetime import datetime, timezone
from pathlib import Path

from minisoc_agent.parser import parse_line

NOW = datetime(2026, 12, 22, 12, tzinfo=timezone.utc)
FIXTURE = Path(__file__).parent / "fixtures" / "events.json"
PRE = "2026-12-22T10:00:00.123456+02:00 web-01 sshd[42]: "

LINES = [
    PRE + "Failed password for invalid user admin from 203.0.113.7 port 50000 ssh2",
    PRE.replace("sshd[", "sshd-session[") + "Accepted publickey for deploy from 2001:db8::1 port 22 ssh2: RSA SHA256:abc",
    PRE + "Failed keyboard-interactive/pam for root from ::ffff:203.0.113.8 port 1 ssh2",
]


def one(line):
    events = parse_line(line, NOW)
    assert len(events) == 1, events
    return events[0]


class ParserTest(unittest.TestCase):
    def test_matches_the_contract_fixture(self):
        """tests/unit/agent-contract.test.ts checks the same file against the server schema."""
        expected = json.loads(FIXTURE.read_text(encoding="utf-8"))
        for event in expected:
            event.pop("event_id")
        self.assertEqual([one(line) for line in LINES], expected)

    def test_user_name_cannot_forge_the_source_ip(self):
        e = one(PRE + "Failed password for invalid user x from 1.1.1.1 port 1 ssh2 from 203.0.113.9 port 2 ssh2")
        self.assertEqual(e["src_ip"], "203.0.113.9")
        self.assertEqual(e["user"], "x from 1.1.1.1 port 1 ssh2")

    def test_successful_login_of_an_account_with_spaces(self):
        e = one(PRE + r"Accepted password for CORP\john smith from 203.0.113.9 port 2 ssh2")
        self.assertEqual((e["user"], e["outcome"]), (r"CORP\john smith", "success"))

    def test_certificate_id_cannot_forge_the_source_ip(self):
        e = one(PRE + "Accepted publickey for deploy from 203.0.113.9 port 2 ssh2: RSA-CERT SHA256:x"
                " ID a from 1.1.1.1 port 1 ssh2: b (serial 0)")
        self.assertEqual((e["user"], e["src_ip"]), ("deploy", "203.0.113.9"))

    def test_repeated_lines_count_as_attempts(self):
        inner = "Failed password for root from 203.0.113.7 port 1 ssh2"
        self.assertEqual(len(parse_line(PRE + f"message repeated 5 times: [ {inner}]", NOW)), 5)
        self.assertEqual(len(parse_line(PRE + f"message repeated 999999 times: [ {inner}]", NOW)), 100)

    def test_ignores_everything_else(self):
        for line in [
            "", "garbage", PRE + "Connection closed by 203.0.113.7 port 1",
            PRE + "Failed publickey for root from 203.0.113.7 port 1 ssh2",
            PRE + "Failed password for root from not-an-ip port 1 ssh2",
            "2026-99-99T10:00:00Z web-01 sshd[1]: Failed password for a from 203.0.113.7 port 1 ssh2",
            PRE.replace("sshd", "sudo") + "Failed password for a from 203.0.113.7 port 1 ssh2",
        ]:
            self.assertEqual(parse_line(line, NOW), [], line)

    def test_classic_syslog_date_takes_the_most_recent_year(self):
        def year(date, now):
            events = parse_line(f"{date} 12:00:00 h sshd[1]: Failed password for a from 203.0.113.7 port 1 ssh2", now)
            return events[0]["ts"][:4]
        self.assertEqual(year("Dec 21", NOW), "2026")
        january = datetime(2027, 1, 2, 12, tzinfo=timezone.utc)
        self.assertEqual(year("Dec 31", january), "2026")
        self.assertEqual(year("Jan  1", january), "2027")

    def test_text_fits_the_server_limits(self):
        e = one(PRE + f"Failed password for {'😀' * 600}\0 from 203.0.113.7 port 1 ssh2")
        self.assertEqual(e["user"], "😀" * 64)  # 128 UTF-16 units
        self.assertLessEqual(len(e["message"].encode("utf-16-le")) // 2, 1024)
        self.assertNotIn("\0", e["message"])
