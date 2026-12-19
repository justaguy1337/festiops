# Evaluation

Open **Evaluation Lab → Run local evaluation** in the dashboard or run `python -m festiops.evaluate` for the JSON report. Both use the same in-memory evaluator and leave the SQLite workspace untouched. Each pair uses identical updated facts, task templates and deterministic checks. The full baseline drops prior decisions before running the same engine. Successful runs compare complete decision outputs. Rejected runs show their reasons and whether the prior plan was preserved. Task counts are unavailable for rejected runs because the engine produces no success trace.

## Observed fixture results

| Scenario | Selective executions | Full recomputation | Published output |
|---|---:|---:|---|
| Mug stock falls from 20 to 15 | 3 | 5 | Same valid plan |
| Mug stock increases from 20 to 25 | 0 | 5 | Same valid plan, one allocation revalidation |
| Unrelated evidence is added | 0 | 5 | Same valid plan |
| Insufficient gift inventory | — | — | Both rejected |
| Impossible approved budget | — | — | Both rejected |
| Primary venue cancels, 130-seat backup available | 3 | 5 | Both select Community hall for 120 attendees |
| Volunteer assigned to setup cancels | 4 | 5 | Same duties and gift assignments for 19 volunteers |
| Both fitting venues cancel, 90-seat room remains | — | — | Both rejected |
| Primary caterer unavailable | 2 | 5 | Both select Community Kitchen |
| Check-in projector unavailable | 2 | 5 | Both move check-in to Projector C and keep Projector B on stage |
| One recipient excludes mugs | 4 | 5 | Both choose a compatible mix with a notebook |
| One recipient excludes all eligible gifts | — | — | Both rejected |
| One projector remains for overlapping slots | — | — | Both rejected |
| Gifts miss pickup deadline | — | — | Both rejected |

All 14 scenarios agreed. The failed venue and equipment scenarios replay the earlier successful repairs before applying the final disruption. The dashboard shows the executed, preserved and revalidated task lists for completed runs and the single-run engine time for both strategies. For selected fixtures with independently defined expected work, the report also shows affected-task recall and unnecessary executions. The JSON download includes the provider, timing scope, fixture IDs, outcomes and separate SQLite publication checks for competing shared bookings and a cancelled worker.

The stock-shortfall run executed 40% fewer tasks. In one local run, stock repair took 5.16 ms selectively and 5.35 ms for the full rerun. The no-fitting-venue case took 1.06 ms selectively and 0.75 ms for the full rerun. These measurements exclude fixture setup and do not establish a general latency or cost advantage. The vector-only baseline, 20-scenario model suite, token accounting and repeated live inference runs remain pending.
