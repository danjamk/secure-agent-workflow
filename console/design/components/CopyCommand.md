# CopyCommand

One button that copies a hands-on or deploy command without showing it. Phase 2.

## States

1. **Idle:** `oc-key oc-copy`, copy icon, "Copy". Next to it on the card: "Command on `<account>` · N lines".
2. **Copied:** `oc-copy--done`, check icon, "Copied", in the MERGE green. Lasts 2 s, then back to idle. Announced: "Copied 4 lines for butterfly".
3. **Copy refused** (no clipboard permission, or HTTP on iOS): the card shows `oc-cmd`, a selectable well with the lines, and the button reads "Select text" and selects them. The only state that shows the command.

## Rules

- Copies every line of `command.lines`, joined with `\n`, with a trailing newline and no prompt characters.
- Never shows the lines on the card otherwise. The command can name hosts and paths, and screens get shared.
- The console never runs the command (ADR-010).
- No command, or zero lines: no button (`commandOf` returns null). The card falls back to Open issue.

The consumer provides `command` (account, host, lines).
