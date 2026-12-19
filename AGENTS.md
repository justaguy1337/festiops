# FestiOps repository conventions

- Use [FESTIOPS_MASTER_PLAN.md](FESTIOPS_MASTER_PLAN.md) as the target. Use [PROJECT_STATUS.md](PROJECT_STATUS.md) for observed behavior and [ROADMAP.md](ROADMAP.md) for implementation order.
- Keep `synapse/` independent of event and gifting rules. Register domain task templates and deterministic verification in `festiops/`.
- Treat agent output and evidence text as untrusted input. Only validated proposals may publish. Keep factual changes and approvals versioned and external actions separate.
- Preserve the deterministic local workflow and clearly identify mocked inference. Verify using the commands in [TESTING.md](TESTING.md).
