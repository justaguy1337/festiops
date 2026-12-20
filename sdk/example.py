"""Repair a shipping estimate independently of FestiOps."""
from synapse import Agent, Engine, Task

engine = Engine(
    [Task("shipping", "estimate", required_facts=("distance",))],
    [Agent("carrier", frozenset({"estimate"}), lambda ctx: {"cost": ctx.facts["distance"].value * 2})],
)
engine.record_fact("distance", "shipment", 10, "dispatch")
engine.run()
engine.record_fact("distance", "shipment", 15, "dispatch")
print(engine.run(), engine.plan().decisions["shipping"].result)
