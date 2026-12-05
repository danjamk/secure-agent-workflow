# ActionLabel

The word on a waiting card that says what the operator does about it. Phase 2.

## Variants

| Class | Word | Tokens |
| --- | --- | --- |
| `oc-act--merge` | MERGE | `act-merge` on `act-merge-bg` |
| `oc-act--answer` | ANSWER | `act-answer` on `act-answer-bg` |
| `oc-act--handson` | HANDS-ON | `act-handson` on `act-handson-bg` |
| `oc-act--unstick` | UNSTICK | `act-unstick` on `act-unstick-bg` |
| `oc-act--deploy` | DEPLOY | `act-deploy` on `act-deploy-bg` |
| `oc-act--plan` | PLAN | `act-plan` on `act-plan-bg` |

## Rules

- `label-strong` type, capitals, 18px high, `radius-xs`, a 35% outline in the label's colour.
- The word carries the meaning; colour confirms. Never a label without its word.
- Each pair is at least 4.5:1 in both themes (`console/test/contrast.test.ts`).
- ANSWER is lighter than `running` so it never reads as a run. PLAN is orange so it never reads as `needs` yellow.
- The label is on waiting cards only. Recent uses `oc-badge`, which is outlined and quieter.

The consumer provides the action, from `actionOf`.
