"""Атомарная публикация дампа. Ротация только своих архивов с контрольной суммой."""

import argparse
import os
import re
from datetime import UTC, datetime
from pathlib import Path

from db_tools import USER, db, digest, target, validate


def backup(directory: Path, keep: int):
    if keep < 1:
        raise SystemExit("--keep должен быть положительным")
    name = target()
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
    path = directory / f"{name}-{stamp}.dump"
    temp = path.with_suffix(".partial")
    with temp.open("xb") as stream:
        try:
            db(
                "pg_dump",
                "-U",
                USER,
                "-d",
                name,
                "-Fc",
                "--no-owner",
                "--no-acl",
                stdout=stream,
            )
            stream.flush()
            os.fsync(stream.fileno())
        except BaseException:
            stream.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        validate(temp)
        checksum = digest(temp)
        temp.replace(path)
        with path.with_suffix(".sha256").open("x", encoding="ascii") as output:
            output.write(checksum + "  " + path.name + "\n")
    finally:
        temp.unlink(missing_ok=True)

    pattern = re.compile(rf"{name}-\d{{8}}T\d{{12}}Z\.dump")
    copies = sorted(
        p
        for p in directory.iterdir()
        if pattern.fullmatch(p.name)
        and not p.is_symlink()
        and p.is_file()
        and p.with_suffix(".sha256").is_file()
        and not p.with_suffix(".sha256").is_symlink()
    )
    for old in copies[:-keep]:
        old.unlink()
        old.with_suffix(".sha256").unlink()
    print(path)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--keep", type=int, default=7)
    options = parser.parse_args()
    backup(options.directory.resolve(), options.keep)
