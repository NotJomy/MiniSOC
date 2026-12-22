# MiniSOC agent

Follows an sshd log and sends login attempts to MiniSOC. Python 3.11+, standard library only.

```sh
cd agents
python -m minisoc_agent --url https://minisoc.vercel.app --log /var/log/auth.log
```

The token (see `docs/DEPLOYMENT.md`) is read from `MINISOC_TOKEN`; without it, the agent asks for it without showing it. It is never accepted as an argument.

On the first run only new lines are sent; `--from-start` sends the existing ones too. Afterwards it resumes where it stopped. To try it without a server log: `python sample_log.py auth.log` appends an attack to a file (events older than 7 days are refused).

## Behavior
| Situation | Agent |
|---|---|
| Network error, 5xx, other statuses | retries with exponential backoff and jitter (up to 5 min) |
| 429 | waits `Retry-After`, then as above |
| 400 / 413 | halves the batch until the bad event is alone and moves it to the `rejected` table (newest 1,000 kept) |
| 401 | exits with code 3 and keeps the queue; with a new token it continues |
| Several events rejected in a row | slows down to one every 5 min: the server is probably at fault |
| Log file missing | keeps running and warns every minute |
| Queue full (100,000 events) | stops reading the log until there is room |

Delivery is at-least-once with stable ids: an event, its `event_id` and the log position are saved in one SQLite transaction, and the server ignores ids it already has. Exit codes: 0 stopped, 2 configuration, 3 unauthorized.

## Limits
- Only `password` and `keyboard-interactive` failures count: normal clients fail several `publickey` attempts per login.
- Rotation is followed by renaming (any suffix) and by `copytruncate`. If the log rotates twice or is compressed before the agent reads its end, those lines are lost; when the old file cannot be found, the agent warns.
- A queue belongs to one server: with events pending, another `--url` needs another `--spool`.
- The spool holds user names and IPs. It is created for its owner only, except on Windows, where it inherits the folder's permissions.
- Classic syslog dates have no time zone: they are read in the machine's local time.

## Tests
From the repo root: `npm run test:agent`.
