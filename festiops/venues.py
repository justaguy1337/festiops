"""Venue selection and public feasibility checks for the local event fixture."""

from dataclasses import asdict, dataclass

from synapse import Context, Engine
from synapse.models import JsonValue

ORIGINAL_VENUE_COST = 8_000
PRIMARY_VENUE_ID = "auditorium"
BACKUPS_FACT = "venue_backups"
VENUE_OPTIONS_ENTITY = "venue_options"


class PlanConstraintError(ValueError):
    """A deterministic plan failure whose message is safe for the organiser."""


@dataclass(frozen=True)
class Venue:
    id: str
    name: str
    capacity: int
    cost_inr: int
    available: bool = True


FIXTURE_BACKUPS = (
    Venue("community-hall", "Community hall", 130, 9_500),
    Venue("seminar-room", "Seminar room", 90, 6_500),
)


def record_backups(engine: Engine, venues: tuple[Venue, ...], source: str) -> None:
    engine.record_fact(BACKUPS_FACT, VENUE_OPTIONS_ENTITY, [asdict(venue) for venue in venues], source)


def select_venue(context: Context) -> JsonValue:
    attendees = context.facts["attendees"].value
    primary = Venue(PRIMARY_VENUE_ID, context.facts["venue"].value, context.facts["venue_capacity"].value,
                    ORIGINAL_VENUE_COST, context.facts["venue_available"].value)
    if primary.available and primary.capacity >= attendees:
        return asdict(primary)

    fact = context.facts.get(BACKUPS_FACT)
    backups = tuple(Venue(**item) for item in fact.value) if fact is not None else ()
    options = (primary, *backups)
    suitable = [venue for venue in options if venue.available and venue.capacity >= attendees]
    if suitable:
        return asdict(min(suitable, key=lambda venue: (venue.cost_inr, venue.id)))

    available = [f"{venue.name} seats {venue.capacity}" for venue in options if venue.available]
    detail = "; ".join(available) if available else "Every listed venue is unavailable"
    raise PlanConstraintError(f"No available venue can fit {attendees} attendees. {detail}.")
