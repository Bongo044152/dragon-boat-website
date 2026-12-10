import os
import secrets
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from app import accounts


class AccountTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.enterContext(patch.dict(os.environ, DRAGON_DB=directory.name + "/test.sqlite3"))
        accounts.initialize()
        self.password = secrets.token_urlsafe(18)
        accounts.create_account("tester", self.password)

    def test_duplicate_and_invalid_login(self):
        with self.assertRaises(sqlite3.IntegrityError):
            accounts.create_account("tester", secrets.token_urlsafe(18))
        self.assertIsNone(accounts.authenticate("tester", "wrong", ""))
        self.assertIsNone(accounts.authenticate("unknown", self.password, ""))
        self.assertIsNone(accounts.session_user("forged"))

    def test_session_rotation_and_expiry(self):
        token = accounts.authenticate("tester", self.password, "")
        self.assertEqual(accounts.session_user(token), "tester")
        fresh = accounts.authenticate("tester", self.password, token)
        self.assertIsNone(accounts.session_user(token))
        self.assertEqual(accounts.session_user(fresh), "tester")
        with accounts.database() as db:
            db.execute("UPDATE sessions SET expires = 0")
        self.assertIsNone(accounts.session_user(fresh))
