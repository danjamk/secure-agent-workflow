#!/usr/bin/env python3
"""Run each command of an acceptance block and fail if any fails.

Each logical command runs in its own `bash -o pipefail -c`, from the given
directory, and every command runs even after a failure, so the log shows all
of them. Running the block as one script under `bash -e` would let a failure
on the left of `&&` pass unnoticed.

    run.py acceptance.sh [--cwd repo]
"""

from __future__ import annotations

import argparse
import subprocess
import sys

from extract import commands


def run(block: str, cwd: str = ".") -> list[str]:
    """Run every command and return the ones that failed."""
    failed: list[str] = []
    for command in commands(block):
        print(f"::group::$ {command}", flush=True)
        result = subprocess.run(["bash", "-o", "pipefail", "-c", command], cwd=cwd)
        print("::endgroup::", flush=True)
        status = "ok" if result.returncode == 0 else f"failed (exit {result.returncode})"
        print(f"acceptance: {status}: {command}", flush=True)
        if result.returncode != 0:
            failed.append(command)
    return failed


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("block", help="file holding the acceptance block")
    parser.add_argument("--cwd", default=".", help="directory to run the commands in")
    args = parser.parse_args(argv)
    with open(args.block, encoding="utf-8") as f:
        block = f.read()
    if not commands(block):
        print("acceptance: the block has no commands", file=sys.stderr)
        return 1
    failed = run(block, args.cwd)
    if failed:
        print(f"acceptance: {len(failed)} command(s) failed:", file=sys.stderr)
        for command in failed:
            print(f"  {command}", file=sys.stderr)
        return 1
    print("acceptance: every command passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
