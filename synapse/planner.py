"""Resolve typed model proposals against trusted task templates."""

from collections.abc import Iterable
from dataclasses import replace

from pydantic import BaseModel, ConfigDict

from .models import Task


class TaskDraft(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    task_id: str
    depends_on: list[str]


class WorkflowDraft(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    tasks: list[TaskDraft]


def bind_workflow(
    templates: Iterable[Task], required: frozenset[str], workflow: dict[str, tuple[str, ...]],
) -> tuple[Task, ...]:
    registered = {task.id: task for task in templates}
    if not required <= workflow.keys() <= registered.keys():
        raise ValueError("Workflow must contain every required task and use only registered templates")
    result = []
    for key, dependencies in workflow.items():
        template = registered[key]
        if len(set(dependencies)) != len(dependencies) or not set(dependencies) <= workflow.keys():
            raise ValueError(f"Invalid dependency references for task {key!r}")
        if not set(template.depends_on) <= set(dependencies):
            raise ValueError(f"Required dependencies were removed from task {key!r}")
        result.append(replace(template, depends_on=dependencies))
    return tuple(result)
