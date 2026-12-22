"""Command line and environment. The token is never accepted as an argument (visible in `ps`)."""

import argparse
import getpass
import os
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

TOKEN = re.compile(r"msoc_[A-Za-z0-9_-]{43}", re.ASCII)
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


class ConfigError(Exception):
    pass


@dataclass(frozen=True)
class Config:
    url: str
    log: str
    spool: Path
    from_start: bool
    token: str = field(repr=False)


def check_url(url: str) -> str:
    """Origin only. Plain HTTP would expose the token, so it is limited to this machine."""
    try:
        parts = urlsplit(url)
        host, _ = parts.hostname, parts.port
    except ValueError:
        raise ConfigError("--url is not a valid URL") from None
    if not host or parts.username or parts.path.strip("/") or parts.query or parts.fragment:
        raise ConfigError("--url must be an origin such as https://minisoc.example")
    if parts.scheme != "https" and not (parts.scheme == "http" and host in LOCAL_HOSTS):
        raise ConfigError("--url must use https (http is allowed for localhost only)")
    return f"{parts.scheme}://{parts.netloc}"


def read_token() -> str:
    token = os.environ.get("MINISOC_TOKEN", "")
    if not token and sys.stdin.isatty():
        token = getpass.getpass("Agent token (hidden): ")
    if not TOKEN.fullmatch(token.strip()):
        raise ConfigError("no valid agent token: set MINISOC_TOKEN or type it when asked")
    return token.strip()


def load(argv: list[str] | None = None) -> Config:
    parser = argparse.ArgumentParser(
        prog="minisoc_agent", description="Forwards sshd login events to MiniSOC.",
        epilog="The token is read from MINISOC_TOKEN, or asked for without showing it.")
    parser.add_argument("--url", required=True, help="MiniSOC origin, e.g. https://minisoc.example")
    parser.add_argument("--log", default="/var/log/auth.log", help="sshd log (default: %(default)s)")
    parser.add_argument("--spool", type=Path, default=Path.home() / ".minisoc-agent" / "spool.db",
                        help="queue file (default: %(default)s)")
    parser.add_argument("--from-start", action="store_true",
                        help="on the first run, send what the log already contains")
    args = parser.parse_args(argv)
    return Config(url=check_url(args.url), log=os.path.abspath(args.log), spool=args.spool,
                  from_start=args.from_start, token=read_token())
