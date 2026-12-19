"""Semantic ranking over evidence already selected by the domain graph."""

from collections.abc import Callable, Iterable, Sequence
from math import hypot, isfinite


def _unit_vector(vector: Sequence[float]) -> tuple[float, ...]:
    length = hypot(*vector)
    if not length or not isfinite(length):
        raise ValueError("Embeddings must be finite nonzero vectors")
    return tuple(value / length for value in vector)


def rank_evidence(
    query: str,
    documents: Iterable[tuple[str, str]],
    embed: Callable[[str], Sequence[float]],
) -> list[tuple[str, float]]:
    """Return (evidence ID, cosine similarity) in descending relevance order."""
    query_vector = _unit_vector(embed(query))
    scores = []
    for key, text in documents:
        document_vector = _unit_vector(embed(text))
        if len(query_vector) != len(document_vector):
            raise ValueError("Embedding dimensions differ within a retrieval query")
        score = sum(a * b for a, b in zip(query_vector, document_vector))
        scores.append((key, score))
    return sorted(scores, key=lambda match: (-match[1], match[0]))
