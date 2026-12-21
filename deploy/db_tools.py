"""Команды PostgreSQL только для проекта из deploy/.env."""

import hashlib
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
COMPOSE = ["docker", "compose", "--env-file", ".env", "-f", "compose.yaml"]
USER = "yourist"


def compose(*args, **kwargs):
    return subprocess.run([*COMPOSE, *args], cwd=HERE, check=True, **kwargs)


def db(*args, **kwargs):
    return compose("exec", "-T", "db", *args, **kwargs)


def target():
    name = db("printenv", "POSTGRES_DB", capture_output=True, text=True).stdout.strip()
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,62}", name) or name in {
        "postgres",
        "template0",
        "template1",
    }:
        raise SystemExit("Недопустимое имя базы")
    return name


def digest(path: Path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def validate(path: Path):
    with path.open("rb") as stream:
        db("pg_restore", "--list", stdin=stream, stdout=subprocess.DEVNULL)
