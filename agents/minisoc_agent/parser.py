"""Turns sshd log lines into MiniSOC events (docs/PROTOCOL.md). Log content is untrusted."""

import ipaddress
import re
from datetime import datetime, timedelta, timezone

MAX_REPEAT = 100

_MONTHS = {m: i for i, m in enumerate(
    "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(), start=1)}

_LINE = re.compile(
    r"(?:(?P<iso>\d{4}-\d\d-\d\dT\S+)|(?P<mon>[A-Z][a-z]{2}) +(?P<day>\d{1,2}) (?P<time>\d\d:\d\d:\d\d))"
    r" (?P<host>\S+) sshd(?:-session)?(?:\[\d+\])?: (?P<msg>.*)", re.ASCII)

_REPEATED = re.compile(r"message repeated (\d{1,6}) times: \[ (.*)\]", re.ASCII)

# The user name is chosen by the attacker and may itself contain "from 1.2.3.4 port 5 ssh2".
# The greedy group plus fullmatch take the last "from", which is the one written by sshd.
_FAILED = re.compile(
    r"Failed (?P<method>password|keyboard-interactive/pam) for (?P<invalid>invalid user )?"
    r"(?P<user>.*) from (?P<ip>\S+) port (?P<port>\d{1,5})(?: ssh2)?", re.ASCII)
# A real account, maybe with spaces (DOMAIN\\john smith). The first "from" counts here: what
# follows "ssh2:" can be a certificate id with free text.
_ACCEPTED = re.compile(
    r"Accepted (?P<method>\S{1,64}) for (?P<user>.+?) from (?P<ip>\S+) port (?P<port>\d{1,5})"
    r"(?: ssh2(?:: .*)?)?", re.ASCII)


def _clean(text: str, limit: int) -> str:
    """Drops what the server rejects (NUL, surrogates). JavaScript counts UTF-16 units."""
    text = "".join(c for c in text if c != "\0" and not 0xD800 <= ord(c) <= 0xDFFF)
    while len(text.encode("utf-16-le")) // 2 > limit:
        text = text[:-1] if len(text) <= limit else text[:limit]
    return text


def _timestamp(match: re.Match, now: datetime) -> datetime | None:
    try:
        if match["iso"]:
            ts = datetime.fromisoformat(match["iso"])
            return ts.astimezone(timezone.utc)  # without an offset: local time
        clock = datetime.strptime(match["time"], "%H:%M:%S").time()
    except (ValueError, OverflowError, OSError):
        return None
    # Classic syslog has neither year nor zone: local time, most recent matching year.
    local_year = now.astimezone().year
    for year in (local_year + 1, local_year, local_year - 1):
        try:
            day = datetime(year, _MONTHS.get(match["mon"], 0), int(match["day"]))
        except ValueError:
            continue  # unknown month, or 29 February in another year
        ts = datetime.combine(day, clock).astimezone(timezone.utc)
        if ts <= now + timedelta(days=1):
            return ts
    return None


def parse_line(line: str, now: datetime | None = None) -> list[dict]:
    """Events in the line, without `event_id`. Empty when it is not a login attempt."""
    now = now or datetime.now(timezone.utc)
    head = _LINE.fullmatch(line.rstrip("\r\n"))
    if not head:
        return []

    message, count = head["msg"], 1
    # rsyslog folds identical lines; each one was a real attempt and detection must count it.
    if repeated := _REPEATED.fullmatch(message):
        count, message = min(int(repeated[1]), MAX_REPEAT), repeated[2]

    failed = _FAILED.fullmatch(message)
    match = failed or _ACCEPTED.fullmatch(message)
    ts = _timestamp(head, now) if match else None
    if not match or not ts:
        return []
    try:
        ip = ipaddress.ip_address(match["ip"].partition("%")[0])
    except ValueError:
        return []
    ip = getattr(ip, "ipv4_mapped", None) or ip

    metadata: dict = {"method": match["method"], "src_port": int(match["port"])}
    if failed:
        metadata["invalid_user"] = bool(failed["invalid"])
    event = {
        "ts": ts.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "source": "auth",
        "category": "login",
        "severity": "low" if failed else "info",
        "action": "login_attempt",
        "outcome": "failure" if failed else "success",
        "src_ip": str(ip),
        "user": _clean(match["user"], 128),
        "host": _clean(head["host"], 255),
        "message": _clean(message, 1024),
        "metadata": metadata,
    }
    return [dict(event) for _ in range(count)]
