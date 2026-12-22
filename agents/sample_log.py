"""Appends a realistic sshd attack with current timestamps to a file, to try the agent.

python sample_log.py auth.log
"""

import sys
from datetime import datetime, timedelta, timezone

ATTACKER = "203.0.113.50"  # documentation range (RFC 5737)


def lines(now: datetime) -> list[str]:
    messages = ["Accepted publickey for deploy from 198.51.100.7 port 50022 ssh2: ED25519 SHA256:x"]
    messages += [f"Failed password for invalid user {u} from {ATTACKER} port {40000 + i} ssh2"
                 for i, u in enumerate(["admin", "test", "oracle", "postgres"])]
    messages += [f"Failed password for root from {ATTACKER} port {41000 + i} ssh2" for i in range(6)]
    messages += [f"Accepted password for root from {ATTACKER} port 42000 ssh2",
                 "pam_unix(sshd:session): session opened for user root"]  # ignored by the agent
    start = now - timedelta(seconds=len(messages))
    return [f"{(start + timedelta(seconds=i)).isoformat()} web-01 sshd[{1000 + i}]: {m}\n"
            for i, m in enumerate(messages)]


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python sample_log.py <file>")
    with open(sys.argv[1], "a", encoding="utf-8", newline="\n") as f:
        f.writelines(lines(datetime.now(timezone.utc)))
