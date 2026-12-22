"""Follows a log file across restarts and rotation. Keeps no state: the position is passed in."""

import hashlib
import os
from dataclasses import dataclass

CHUNK_BYTES = 256 * 1024
TAIL_BYTES = 256
COMPRESSED = (".gz", ".xz", ".bz2", ".zst")


@dataclass(frozen=True)
class Position:
    file_id: str
    offset: int
    # Digest of the bytes just before `offset`. Recognizes a file that was truncated and grew
    # again (same id), and a copy of the old content (different id). Empty: unknown.
    tail: str = ""


@dataclass(frozen=True)
class Chunk:
    lines: list[str]
    position: Position
    gap: bool = False  # the file being read disappeared: lines may be missing before these


def _file_id(st: os.stat_result) -> str:
    return f"{st.st_dev}:{st.st_ino}"


def _tail(f, offset: int) -> str:
    if offset == 0:
        return ""
    start = max(0, offset - TAIL_BYTES)
    f.seek(start)
    return hashlib.sha256(f.read(offset - start)).hexdigest()


def _continues(f, position: Position) -> bool:
    """Whether the open file still has, before the offset, what was read before."""
    if os.fstat(f.fileno()).st_size < position.offset:
        return False
    return not position.tail or _tail(f, position.offset) == position.tail


def end_of(path: str) -> Position | None:
    """Current end of the file, to start with new lines only. None if it does not exist yet."""
    try:
        with open(path, "rb") as f:
            st = os.fstat(f.fileno())
            return Position(_file_id(st), st.st_size, _tail(f, st.st_size))
    except FileNotFoundError:
        return None


def _read(f, offset: int, final: bool = False, gap: bool = False) -> Chunk:
    """Complete lines from `offset`."""
    file_id = _file_id(os.fstat(f.fileno()))
    f.seek(offset)
    data = f.read(CHUNK_BYTES)
    end = data.rfind(b"\n") + 1
    # Skip a half-written line only if it can never complete: too long, or in a rotated file.
    skip = end == 0 and (len(data) == CHUNK_BYTES or final)
    lines = data[:end].decode("utf-8", errors="replace").split("\n")[:-1]
    offset += len(data) if skip else end
    return Chunk(lines, Position(file_id, offset, _tail(f, offset)), gap)


def _find_rotated(path: str, position: Position) -> str | None:
    """The rotated file with the unread lines: same id if renamed, same content if copied."""
    folder, name = os.path.split(path)
    same_content = None
    with os.scandir(folder or ".") as listing:
        entries = list(listing)
    for entry in entries:
        if (entry.name == name or not entry.name.startswith(name)
                or entry.name.endswith(COMPRESSED)):
            continue
        try:
            if not entry.is_file():
                continue
            with open(entry.path, "rb") as f:
                if not _continues(f, position):
                    continue
                if _file_id(os.fstat(f.fileno())) == position.file_id:
                    return entry.path
                if position.tail:
                    same_content = entry.path
        except OSError:
            continue  # removed meanwhile, or not readable
    return same_content


def read_new(path: str, position: Position | None) -> Chunk | None:
    """Next lines after `position`, or None when there is nothing to record."""
    try:
        with open(path, "rb") as f:
            if position is None:
                return _read(f, 0)
            st = os.fstat(f.fileno())
            if _file_id(st) == position.file_id and _continues(f, position):
                chunk = _read(f, position.offset)
                return chunk if chunk.position.offset != position.offset else None

            # Rotated or truncated. The size was taken first: once the new file has content the
            # writer has left the old one, so reading the old one to its end misses nothing.
            rotated = _find_rotated(path, position)
            if rotated:
                with open(rotated, "rb") as old:
                    chunk = _read(old, position.offset, final=st.st_size > 0)
                if chunk.position.offset != position.offset:
                    return chunk
                if st.st_size == 0:
                    return None
            return _read(f, 0, gap=rotated is None)
    except FileNotFoundError:
        return None
