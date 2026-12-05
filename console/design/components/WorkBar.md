# WorkBar

The cockpit's work panel: three counts, one stacked bar, and a thin bar per repo. Phase 2.

## Parts

- `oc-counts` with three `oc-count`: `--needs` (Waiting on me), `--running`, `--queued`. Each has `__label` (with its swatch), `__n` (40px mono; 30px under 700px) and `__sub`. `oc-count--zero` dims the number to `text-3`.
- `oc-stack`: 14px stacked bar. Children are spans with `--n` set to their count: `oc-fill--needs`, `oc-fill--running`, `oc-fill--queued` (ready), `oc-fill--held` (hatched).
- `oc-repos` with one `oc-repo-row` button per repo: `__name`, `__bar` (6px, same fills, width `--n × --unit`), `__n` (`waiting · running · queued`, waiting bold).

## Rules

- Segment order is fixed: waiting, running, ready, held. Yellow appears only in the waiting segment.
- Every segment is at least 3px, so a count of one is visible.
- Repo bars share one scale: set `--unit` on `oc-repos` so the busiest repo's bar fills the column.
- A repo row opens History filtered to that repo. It needs an `aria-label` with the counts ("kit: 2 waiting, 1 running, 3 queued. Open history").
- The stacked bar is `role="img"` with the three counts in its label.

The consumer provides the totals and `repoCounts` (`console/src/scope.ts`).
