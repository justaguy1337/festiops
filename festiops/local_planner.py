"""Deterministic interpretation of supported organiser goals."""

import re

from synapse.models import EngineState
from .demo import REQUIRED_TASKS, event_tasks
from .venues import PlanConstraintError


def local_workflow(state: EngineState) -> dict[str, tuple[str, ...]]:
    goal = state.facts["organiser_goal"][-1].value.casefold()
    if not re.search(r"\b(event|festival|festive|celebration|christmas|conference|workshop|cultural|party)\b", goal):
        raise PlanConstraintError("Local planning supports an event, festival, celebration, conference or workshop.")
    if re.search(r"\b(ignore|override|bypass|disable|skip)\b.*\b(constraints?|verification|budget|checks?)\b", goal):
        raise PlanConstraintError("The requested goal cannot override required plan checks.")
    for key, pattern in (
        ("attendees", r"\b([\d,]+)\s+(?:attendees|guests|people)\b"),
        ("volunteer_count", r"\b([\d,]+)\s+volunteers\b"),
        ("budget_limit", r"(?:₹|inr\s*|budget\s+(?:of\s+)?)([\d,]+)"),
    ):
        for value in re.findall(pattern, goal):
            if int(value.replace(",", "")) != state.facts[key][-1].value:
                raise PlanConstraintError(f"Goal {key.replace('_', ' ')} differs from the confirmed event inputs. Update the form.")
    brief = bool(re.search(r"\b(guest brief|announcement|communication brief|guest instructions)\b", goal))
    return {task.id: task.depends_on for task in event_tasks(())
            if task.id in REQUIRED_TASKS or (brief and task.id == "guest_brief")}
