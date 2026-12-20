"""Venue selection and public feasibility checks for the local event fixture."""

from dataclasses import asdict, dataclass
from datetime import time

from synapse import Context, Engine
from synapse.models import JsonValue

ORIGINAL_VENUE_COST = 8_000
PRIMARY_VENUE_ID = "auditorium"
BACKUPS_FACT = "venue_backups"
VENUE_OPTIONS_ENTITY = "venue_options"
PRIMARY_TERMS_FACT = "primary_venue_terms"
VENUE_BOOKINGS_FACT = "shared_venue_bookings"


class PlanConstraintError(ValueError):
    """A deterministic plan failure whose message is safe for the organiser."""


@dataclass(frozen=True)
class Venue:
    id: str
    name: str
    capacity: int
    cost_inr: int
    available: bool = True
    opens_at: int = 0
    closes_at: int = 1440


FIXTURE_BACKUPS = (
    Venue("community-hall", "Community hall", 130, 9_500),
    Venue("seminar-room", "Seminar room", 90, 6_500),
)


def record_backups(engine: Engine, venues: tuple[Venue, ...], source: str) -> None:
    engine.record_fact(BACKUPS_FACT, VENUE_OPTIONS_ENTITY, [asdict(venue) for venue in venues], source)


def select_venue(context: Context) -> JsonValue:
    attendees = context.facts["attendees"].value
    start = time.fromisoformat(context.facts["start"].value)
    minute = start.hour * 60 + start.minute
    terms = context.facts.get(PRIMARY_TERMS_FACT)
    settings = terms.value if terms else {}
    bookings = context.facts.get(VENUE_BOOKINGS_FACT)
    reserved = bookings.value if bookings else []
    primary = Venue(PRIMARY_VENUE_ID, context.facts["venue"].value, context.facts["venue_capacity"].value,
                    settings.get("cost_inr", ORIGINAL_VENUE_COST), context.facts["venue_available"].value,
                    settings.get("opens_at", 0), settings.get("closes_at", 1440))
    # The fixture's event window ends 90 minutes after the published start.
    def is_reserved(venue: Venue) -> bool:
        return any(item["resource"] == "venue:" + venue.id and item["start"] < minute + 90 and minute < item["end"]
                   for item in reserved)

    def fits(venue: Venue) -> bool:
        return (venue.available and venue.capacity >= attendees and venue.opens_at <= minute
                and minute + 90 <= venue.closes_at and not is_reserved(venue))

    if fits(primary):
        return asdict(primary)

    fact = context.facts.get(BACKUPS_FACT)
    backups = tuple(Venue(**item) for item in fact.value) if fact is not None else ()
    options = (primary, *backups)
    suitable = [venue for venue in options if fits(venue)]
    if suitable:
        return asdict(min(suitable, key=lambda venue: (venue.cost_inr, venue.id)))

    available = [f"{venue.name} seats {venue.capacity}" +
                 (" but is booked for another event" if is_reserved(venue) else "") +
                 (" but its time window does not cover the event" if not venue.opens_at <= minute or minute + 90 > venue.closes_at else "")
                 for venue in options if venue.available]
    detail = "; ".join(available) if available else "Every listed venue is unavailable"
    raise PlanConstraintError(f"No available venue can fit {attendees} attendees. {detail}.")
