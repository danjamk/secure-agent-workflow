#!/usr/bin/env python3
"""Print the acceptance commands of the issue a pull request closes.

The commands come from the linked issue, never from the PR: the PR's author
controls the PR body (plan v1, W0-7; ADR-028). The PR must close exactly one
issue in the same repository with a closing keyword such as `Closes #12`. The
issue's `## Acceptance` section must hold a fenced bash block.

Standard library only, so CI can run it from the base commit without
installing anything.

    extract.py --repo owner/name --pr 51            # reads GITHUB_TOKEN
    extract.py --pr-body-file pr.md --issue-body-file issue.md
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.request


class AcceptanceError(Exception):
    """The PR or issue doesn't give a usable set of acceptance commands."""


class NoLinkedIssue(AcceptanceError):
    """The PR body closes no issue."""


# Operator setup PRs (tier 3 files, settings) close no issue. One labeled this
# passes with a no-op block. The label is ignored on a PR that closes an issue,
# and agent PRs always close their issue, so an agent can't skip its own
# acceptance by adding the label.
OPERATOR_SETUP_LABEL = "operator-setup"
OPERATOR_SETUP_BLOCK = (
    f"# No acceptance commands: a PR labeled {OPERATOR_SETUP_LABEL} that closes no issue.\ntrue\n"
)


# A closing keyword followed by a same-repo reference. `owner/repo#12` doesn't
# match, because the `#` must follow whitespace.
_CLOSING = re.compile(
    r"\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+#(\d+)\b",
    re.IGNORECASE,
)
_FENCED = re.compile(r"^(```|~~~).*?^\1[ \t]*$", re.MULTILINE | re.DOTALL)
_HTML_COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
_ACCEPTANCE_HEADING = re.compile(r"^##[ \t]+Acceptance[ \t]*$", re.MULTILINE | re.IGNORECASE)
_NEXT_HEADING = re.compile(r"^#{1,2}[ \t]+\S", re.MULTILINE)
_BASH_BLOCK = re.compile(
    r"^(```|~~~)[ \t]*(?:bash|sh|shell)[ \t]*\n(.*?)^\1[ \t]*$",
    re.MULTILINE | re.DOTALL,
)


def linked_issue(pr_body: str) -> int:
    """Return the one issue number the PR body closes."""
    text = _HTML_COMMENT.sub("", pr_body or "")
    text = _FENCED.sub("", text)
    numbers = sorted({int(n) for n in _CLOSING.findall(text)})
    if not numbers:
        raise NoLinkedIssue("The PR body doesn't close an issue (for example `Closes #12`).")
    if len(numbers) > 1:
        listed = ", ".join(f"#{n}" for n in numbers)
        raise AcceptanceError(
            f"The PR body closes more than one issue ({listed}). Close exactly one."
        )
    return numbers[0]


def acceptance_block(issue_body: str) -> str:
    """Return the first fenced bash block in the issue's `## Acceptance` section."""
    body = (issue_body or "").replace("\r\n", "\n")
    heading = _ACCEPTANCE_HEADING.search(body)
    if not heading:
        raise AcceptanceError("The issue has no `## Acceptance` section.")
    rest = body[heading.end() :]
    # The section ends at the next level 1 or 2 heading outside a code block.
    end = len(rest)
    fences = [(m.start(), m.end()) for m in _FENCED.finditer(rest)]
    for m in _NEXT_HEADING.finditer(rest):
        if not any(start <= m.start() < stop for start, stop in fences):
            end = m.start()
            break
    block = _BASH_BLOCK.search(rest[:end])
    if not block:
        raise AcceptanceError("The issue's `## Acceptance` section has no fenced bash block.")
    if not commands(block.group(2)):
        raise AcceptanceError("The issue's acceptance block has no commands.")
    return block.group(2)


def commands(block: str) -> list[str]:
    """Split a bash block into logical commands.

    Backslash continuations are joined. Blank lines and comment-only lines are
    dropped. Each command is run on its own, so a failure anywhere in a line
    (including the left side of `&&`) fails that command.
    """
    result: list[str] = []
    pending = ""
    for raw in block.splitlines():
        line = raw.rstrip()
        if line.endswith("\\"):
            pending += line[:-1] + " "
            continue
        line = (pending + line).strip()
        pending = ""
        if line and not line.startswith("#"):
            result.append(line)
    if pending.strip():
        result.append(pending.strip())
    return result


def _get(url: str, token: str | None) -> dict:
    request = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "devbox-acceptance/0.1",
            **({"Authorization": f"Bearer {token}"} if token else {}),
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def from_github(repo: str, pr: int, token: str | None) -> tuple[int | None, str]:
    """Return the linked issue number and its acceptance block.

    An `operator-setup` PR that closes no issue returns (None, a no-op block).
    """
    api = os.environ.get("GITHUB_API_URL", "https://api.github.com").rstrip("/")
    pull = _get(f"{api}/repos/{repo}/pulls/{pr}", token)
    labels = {label.get("name") for label in pull.get("labels") or []}
    try:
        number = linked_issue(pull.get("body") or "")
    except NoLinkedIssue:
        if OPERATOR_SETUP_LABEL in labels:
            return None, OPERATOR_SETUP_BLOCK
        raise
    issue = _get(f"{api}/repos/{repo}/issues/{number}", token)
    if "pull_request" in issue:
        raise AcceptanceError(f"#{number} is a pull request, not an issue.")
    return number, acceptance_block(issue.get("body") or "")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--repo", help="owner/name, with --pr")
    parser.add_argument("--pr", type=int, help="pull request number, with --repo")
    parser.add_argument("--pr-body-file", help="read the PR body from a file instead")
    parser.add_argument("--issue-body-file", help="read the issue body from a file instead")
    parser.add_argument("--output", help="write the block here instead of stdout")
    args = parser.parse_args(argv)

    try:
        if args.repo and args.pr:
            token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
            number, block = from_github(args.repo, args.pr, token)
        elif args.pr_body_file and args.issue_body_file:
            with open(args.pr_body_file, encoding="utf-8") as f:
                number = linked_issue(f.read())
            with open(args.issue_body_file, encoding="utf-8") as f:
                block = acceptance_block(f.read())
        else:
            parser.error("give --repo and --pr, or --pr-body-file and --issue-body-file")
    except AcceptanceError as error:
        print(f"acceptance: {error}", file=sys.stderr)
        return 1

    if number is None:
        print(
            f"acceptance: {OPERATOR_SETUP_LABEL} PR with no linked issue; nothing to run",
            file=sys.stderr,
        )
    else:
        print(f"acceptance: commands from #{number}", file=sys.stderr)
    if args.output:
        with open(args.output, "w", encoding="utf-8") as f:
            f.write(block)
    else:
        sys.stdout.write(block)
    return 0


if __name__ == "__main__":
    sys.exit(main())
