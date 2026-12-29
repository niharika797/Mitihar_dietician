"""A route must save before it answers. FastAPI otherwise commits after the answer is sent:
the next request can read old data, and a failed save still looks like a success."""
import os

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://x:x@localhost/x")
os.environ.setdefault("SECRET_KEY", "x" * 40)

from fastapi.routing import APIRoute  # noqa: E402

from app.core.database import get_db  # noqa: E402
from app.main import app  # noqa: E402


def _sessions(dependant):
    for dep in dependant.dependencies:
        if dep.call is get_db:
            yield dep
        yield from _sessions(dep)


def test_every_route_commits_before_it_answers():
    found = [(r.path, d.scope) for r in app.routes if isinstance(r, APIRoute) for d in _sessions(r.dependant)]
    assert found
    assert [path for path, scope in found if scope != "function"] == []
