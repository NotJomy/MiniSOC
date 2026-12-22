import os
import shutil
import tempfile
import unittest

from minisoc_agent import tailer
from minisoc_agent.tailer import end_of, read_new


class TailerTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = os.path.join(tmp.name, "auth.log")
        self.position = None

    def write(self, text, mode="ab"):
        with open(self.path, mode) as f:
            f.write(text.encode())

    def drain(self):
        lines, self.gap = [], False
        while chunk := read_new(self.path, self.position):
            self.assertNotEqual(chunk.position, self.position, "no progress")
            self.position = chunk.position
            lines += chunk.lines
            self.gap |= chunk.gap
        return lines

    def test_waits_for_complete_lines(self):
        self.write("a\nb")
        self.position = tailer.Position(end_of(self.path).file_id, 0)
        self.assertEqual(self.drain(), ["a"])
        self.write("c\n")
        self.assertEqual(self.drain(), ["bc"])

    def test_missing_file_is_not_an_error(self):
        self.assertIsNone(end_of(self.path))
        self.assertIsNone(read_new(self.path, None))

    def test_rotation_reads_the_rest_of_the_old_file_first(self):
        self.write("a\n")
        self.position = end_of(self.path)
        self.write("b\nhalf")
        os.replace(self.path, self.path + ".1")
        self.write("")  # logrotate creates the new file before the writer switches to it
        self.assertEqual(self.drain(), ["b"])
        with open(self.path + ".1", "ab") as f:
            f.write(b"-done\n")
        self.assertEqual(self.drain(), ["half-done"])
        self.write("c\n")
        self.assertEqual(self.drain(), ["c"])

    def test_rotation_with_an_unfinished_last_line_does_not_block(self):
        self.write("a\nhalf")
        self.position = tailer.Position(end_of(self.path).file_id, 2)
        os.replace(self.path, self.path + ".1")
        self.write("b\n")
        self.assertEqual(self.drain(), ["b"])

    def test_old_file_gone_is_reported(self):
        self.write("b\n")
        self.position = tailer.Position("0:0", 999)
        self.assertEqual(self.drain(), ["b"])
        self.assertTrue(self.gap)

    def test_rotation_with_a_date_suffix(self):
        self.write("a\n")
        self.position = end_of(self.path)
        self.write("b\n")
        os.replace(self.path, self.path + "-20261222")
        self.write("c\n")
        self.assertEqual(self.drain(), ["b", "c"])
        self.assertFalse(self.gap)

    def test_copytruncate_that_grew_past_the_old_offset(self):
        self.write("a1\n")
        self.position = end_of(self.path)
        self.write("a2\n")
        shutil.copy(self.path, self.path + ".1")
        self.write("b1\nb2\nb3\nb4\n", "wb")
        self.assertEqual(self.drain(), ["a2", "b1", "b2", "b3", "b4"])
        self.assertFalse(self.gap)
        self.write("b5\n")
        self.assertEqual(self.drain(), ["b5"])

    def test_truncated_in_place(self):
        self.write("long line\n")
        self.position = end_of(self.path)
        self.write("x\n", "wb")
        self.assertEqual(self.drain(), ["x"])
        self.assertTrue(self.gap)

    def test_endless_line_is_skipped(self):
        self.write("z" * (tailer.CHUNK_BYTES + 10) + "\nok\n")
        self.position = tailer.Position(end_of(self.path).file_id, 0)
        self.assertEqual(self.drain()[-1], "ok")
