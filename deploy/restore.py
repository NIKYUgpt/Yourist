"""Восстановление только в отсутствующую базу. Существующую базу не удаляет."""

import argparse
from pathlib import Path

from db_tools import USER, compose, db, digest, target, validate


def restore(path: Path, expected: str):
    name = target()
    if name != expected:
        raise SystemExit("Имя базы расходится с --database")
    running = set(
        compose(
            "ps", "--services", "--status", "running", capture_output=True, text=True
        ).stdout.split()
    )
    if running != {"db"}:
        raise SystemExit("Оставьте запущенным только db этого проекта")
    if path.suffix != ".dump" or not path.is_file():
        raise SystemExit("Укажите файл .dump")
    checksum = path.with_suffix(".sha256").read_text(encoding="ascii").strip()
    if checksum != digest(path) + "  " + path.name:
        raise SystemExit("Контрольная сумма или имя архива не совпадает")
    validate(path)
    # createdb завершится ошибкой, если база существует. Никаких --clean или DROP.
    db("createdb", "-U", USER, "--template=template0", name)
    with path.open("rb") as stream:
        db(
            "pg_restore",
            "-U",
            USER,
            "-d",
            name,
            "--single-transaction",
            "--exit-on-error",
            "--no-owner",
            "--no-acl",
            stdin=stream,
        )
    db(
        "psql",
        "-X",
        "-U",
        USER,
        "-d",
        name,
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        "SELECT version_num FROM alembic_version",
    )
    print("Восстановлена база", name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--database", required=True)
    options = parser.parse_args()
    restore(options.archive.resolve(), options.database)
