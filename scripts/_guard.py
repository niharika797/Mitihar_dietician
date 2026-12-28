"""Shared safety checks for scripts that change data."""
import os
import sys
from urllib.parse import urlparse


def write_mode() -> bool:
    """True with --write. Without it the script only shows what it would do."""
    write = "--write" in sys.argv
    print("Writing to the database." if write else "Trial run: nothing is saved. Add --write to save.")
    return write


def local_only() -> None:
    """Test accounts have known passwords, so they may only go into a local database."""
    host = urlparse(os.environ.get("DATABASE_URL", "")).hostname
    if host not in ("localhost", "127.0.0.1"):
        raise SystemExit(f"Refusing to add test accounts: the database host is {host!r}, not this computer.")
