# Implementation decisions

| Decision | Rationale and limitation |
|---|---|
| Keep NetworkX and the existing workflow | The original local demo already verifies the stock-recovery branch. The API and worker reuse the same task registrations and domain logic. |
| Use SQLite for the localhost prototype | Transactions can atomically fence competing processes without cloud access. The local store keeps an event checkpoint as one JSON record, suitable for fixture-scale events. AWS needs independently addressable versioned records and published plan pointers. |
| Separate decision output version from contract revision | A verified stock-only change can refresh evidence while retaining the output version that downstream tasks read. |
| Bind proposed DAGs to registered templates | The planner can choose optional tasks and add ordering constraints. Capabilities, mandatory reads and required dependencies come from application code. |
| Validate recipient matching after aggregate allocation | Min-cost flow verifies compatibility with a fixed set of proposed quantities. Joint selection across alternative quantities remains future work, so an incompatible proposal fails explicitly even if a different mix might work. |
