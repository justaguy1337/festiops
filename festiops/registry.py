"""Read-only descriptions of the agent and task registry."""

import networkx as nx

from synapse import Agent, Engine, Task


def task_batches(tasks) -> list[list[str]]:
    graph = nx.DiGraph()
    for task in tasks:
        graph.add_node(task.id)
        graph.add_edges_from((dependency, task.id) for dependency in task.depends_on)
    return [sorted(batch) for batch in nx.topological_generations(graph)]


def registry(engine: Engine, agents: tuple[Agent, ...]) -> dict:
    tasks = engine.graph()["tasks"]
    return {
        "agents": [{
            "id": agent.id, "capabilities": sorted(agent.capabilities), "priority": agent.priority,
            "tasks": [task.id for task in tasks if task.capability in agent.capabilities
                      and (task.allowed_agents is None or agent.id in task.allowed_agents)],
        } for agent in agents],
        "tasks": [{
            "id": task.id, "capability": task.capability, "depends_on": list(task.depends_on),
            "allowed_agents": None if task.allowed_agents is None else sorted(task.allowed_agents),
        } for task in tasks],
    }
