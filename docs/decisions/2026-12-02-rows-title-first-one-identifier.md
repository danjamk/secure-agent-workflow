# Queue and run rows: title first, one identifier, no outlines

- **Date:** 2026-12-02
- **Decision:** Every Now, Next and Runs row is the title at body size (14px, text face) over one muted meta line (text-2, 12px, text face). The meta line starts with the row's one identifier, `repo #N`, as plain linked text, then the profile, model, elapsed time and cost, or the first reason in words, each set off by a dot. Rows have no outline, no repo box, no source chip and no divider line, and one height (56px minimum). The only underline on the identifier is on hover and focus, from one `.oc-issue` rule in `design/components.css` that reads existing tokens. The design README's "identifiers are mono and literal" no longer applies to rows. `issueToken` stays for the alarm cards' components and tests; rows no longer use it.
- **Why:** Each row carried three boxed or underlined identifiers, a grey monospace reason column and dividers, so the eye could not find the title (#169). A text-2 meta line still meets AA on the panel (`contrast.test.ts`), so no new colour was needed.
- **Approved by:** None
