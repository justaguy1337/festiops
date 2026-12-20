"""Supabase identity verification for hosted workspaces."""

from contextvars import ContextVar
from dataclasses import dataclass
import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import UUID


LOCAL_OWNER = "local-organiser"
request_owner: ContextVar[str] = ContextVar("request_owner", default=LOCAL_OWNER)


@dataclass(frozen=True)
class Identity:
    id: str
    guest: bool
    email: str | None = None


request_identity: ContextVar[Identity | None] = ContextVar("request_identity", default=None)


@dataclass(frozen=True)
class SupabaseAuth:
    url: str
    key: str

    @classmethod
    def from_environment(cls):
        url = os.getenv("SUPABASE_URL", "").rstrip("/")
        key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
        if not url and not key:
            return None
        if not url.startswith("https://") or not key.startswith("sb_publishable_"):
            raise ValueError("Configure SUPABASE_URL and a Supabase publishable key together")
        return cls(url, key)

    def owner(self, authorization: str) -> Identity:
        if not authorization.startswith("Bearer ") or not authorization[7:].strip():
            raise PermissionError("Anonymous workspace authentication required")
        request = Request(f"{self.url}/auth/v1/user", headers={
            "apikey": self.key, "Authorization": authorization,
        })
        try:
            with urlopen(request, timeout=8) as response:
                user = json.load(response)
        except HTTPError as error:
            if error.code in (400, 401, 403):
                raise PermissionError("Invalid or expired workspace session") from None
            raise ConnectionError("Workspace authentication is unavailable") from None
        except (URLError, TimeoutError, ValueError):
            raise ConnectionError("Workspace authentication is unavailable") from None
        try:
            if not isinstance(user["is_anonymous"], bool):
                raise ValueError("Invalid identity type")
            return Identity(str(UUID(user["id"])), user["is_anonymous"], user.get("email") or None)
        except (KeyError, ValueError, TypeError):
            raise PermissionError("Invalid workspace identity") from None
