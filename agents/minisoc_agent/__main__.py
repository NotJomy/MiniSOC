import logging
import signal
import sys
import threading

from .client import Client
from .config import ConfigError, load
from .runner import Runner, Unauthorized
from .spool import Spool, SpoolBusy, WrongDestination

EXIT_CONFIG = 2
EXIT_UNAUTHORIZED = 3


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    log = logging.getLogger("minisoc_agent")
    try:
        config = load()
        spool = Spool(config.spool)
    except (ConfigError, SpoolBusy) as error:
        prefix = "spool in use by another agent: " if isinstance(error, SpoolBusy) else ""
        print(f"error: {prefix}{error}", file=sys.stderr)
        return EXIT_CONFIG

    try:
        spool.bind(config.url)
    except WrongDestination as error:
        spool.close()
        print(f"error: {error}. Send them first, or choose another file with --spool",
              file=sys.stderr)
        return EXIT_CONFIG

    stop = threading.Event()
    for name in ("SIGINT", "SIGTERM"):
        signal.signal(getattr(signal, name), lambda *_: stop.set())

    try:
        runner = Runner(Client(config.url, config.token), spool, config.log, config.from_start)
        log.info("following %s, sending to %s", config.log, config.url)
        while not stop.is_set():
            runner.tick()
            stop.wait(1)
        log.info("stopped; %d events pending", spool.pending())
        return 0
    except Unauthorized as error:
        log.error("%s. Stopping; %d events stay queued", error, spool.pending())
        return EXIT_UNAUTHORIZED
    except PermissionError as error:
        log.error("cannot read %s", error.filename)
        return EXIT_CONFIG
    finally:
        spool.close()


sys.exit(main())
