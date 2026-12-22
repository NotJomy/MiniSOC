"""Follows a log file across restarts and rotation. Keeps no state: the position is passed in."""

import os
from dataclasses import dataclass

CHUNK_BYTES = 256 * 1024


@dataclass(frozen=True)
class Position:
    file_id: str
    offset: int


@dataclass(frozen=True)
class Chunk:
    lines: list[str]
    position: Position


def _file_id(st: os.stat_result) -> str:
    return f"{st.st_dev}:{st.st_ino}"


def end_of(path: str) -> Position | None:
    """Current end of the file, to start with new lines only. None if it does not exist yet."""
    try:
        st = os.stat(path)
    except FileNotFoundError:
        return None
    return Position(_file_id(st), st.st_size)


def _read(path: str, expected: str | None, offset: int, final: bool = False) -> Chunk | None:
    """Complete lines from `offset`. None if the file is missing or is not the expected one."""
    try:
        with open(path, "rb") as f:
            st = os.fstat(f.fileno())
            file_id = _file_id(st)
            if expected is not None and file_id != expected:
                return None
            if st.st_size < offset:  # truncated in place (logrotate copytruncate)
                offset = 0
            f.seek(offset)
            data = f.read(CHUNK_BYTES)
    except FileNotFoundError:
        return None
    end = data.rfind(b"\n") + 1
    # Skip a half-written line only if it can never complete: too long, or in a rotated file.
    if end == 0 and (len(data) == CHUNK_BYTES or final):
        return Chunk([], Position(file_id, offset + len(data)))
    lines = data[:end].decode("utf-8", errors="replace").split("\n")[:-1]
    return Chunk(lines, Position(file_id, offset + end))


def read_new(path: str, position: Position | None) -> Chunk | None:
    """Next lines after `position`, or None when there is nothing to record."""
    if position is None:
        return _read(path, None, 0)

    # Stat first: once the new file has content the writer has left the old one, so reading
    # the old one to its end afterwards misses nothing.
    try:
        st = os.stat(path)
    except FileNotFoundError:
        return None
    if _file_id(st) == position.file_id:
        chunk = _read(path, position.file_id, position.offset)
        return chunk if chunk and chunk.position != position else None

    rotated = _read(f"{path}.1", position.file_id, position.offset, final=st.st_size > 0)
    if rotated and rotated.position != position:
        return rotated
    if rotated and st.st_size == 0:
        return None
    return _read(path, None, 0)
