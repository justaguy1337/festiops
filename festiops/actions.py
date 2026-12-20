"""External effects are dispatched only through an explicitly approved action."""

from collections.abc import Callable
from hashlib import sha256
from typing import Protocol


class ActionProvider(Protocol):
    def deliver(self, *, key: str, kind: str, payload: dict) -> str: ...


class LocalActions:
    """Deterministic receipt for a simulated booking or notification delivery."""

    def deliver(self, *, key: str, kind: str, payload: dict) -> str:
        return "local-" + sha256(key.encode()).hexdigest()[:24]


class ConfiguredActionProvider:
    """Adapter for an operator-configured vendor or messaging transport.

    The transport is responsible for the remote API schema, credentials and
    honoring the supplied idempotency key. It is never selected by the local API.
    """

    def __init__(self, transport: Callable[..., str]):
        self.transport = transport

    def deliver(self, *, key: str, kind: str, payload: dict) -> str:
        receipt = self.transport(key=key, kind=kind, payload=payload)
        if not isinstance(receipt, str) or not receipt:
            raise ValueError("External provider returned no receipt")
        return receipt
