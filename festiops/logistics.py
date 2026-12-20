"""Deterministic catering selection and collision-free equipment booking."""

from dataclasses import asdict, dataclass
from datetime import time
from itertools import product
from typing import Protocol

from synapse import Context, Engine
from synapse.models import JsonValue

from .venues import PlanConstraintError

LOGISTICS_FACT = "logistics_inventory"
LOGISTICS_ENTITY = "logistics_options"
BOOKINGS_FACT = "shared_bookings"
SLOTS_FACT = "schedule_slots"
BASE_LOGISTICS_COST = 13_500


@dataclass(frozen=True)
class Supply:
    id: str
    name: str
    kind: str
    cost_inr: int
    capacity: int
    opens_at: int = 16 * 60
    closes_at: int = 22 * 60
    available: bool = True


@dataclass(frozen=True)
class Slot:
    name: str
    kind: str
    starts: int
    ends: int
    preferred: str


SLOT_NAMES = ("Dinner service", "Check-in display", "Stage presentation", "Gift pickup")


def clock_minutes(value: str) -> int:
    parsed = time.fromisoformat(value)
    return parsed.hour * 60 + parsed.minute


FIXTURE_SUPPLIES = (
    Supply("campus-catering", "Campus Catering", "catering", 12_000, 140),
    Supply("community-kitchen", "Community Kitchen", "catering", 13_500, 130),
    Supply("seminar-snacks", "Seminar Snacks", "catering", 8_000, 90),
    Supply("projector-a", "Projector A", "projector", 500, 1),
    Supply("projector-b", "Projector B", "projector", 700, 1),
    Supply("projector-c", "Projector C", "projector", 900, 1),
    Supply("pickup-table", "Pickup table", "table", 300, 1),
)


def record_inventory(engine: Engine, supplies: tuple[Supply, ...], source: str) -> None:
    engine.record_fact(LOGISTICS_FACT, LOGISTICS_ENTITY, [asdict(supply) for supply in supplies], source)


def _covers(supply: Supply, slot: Slot, reserved: list | tuple) -> bool:
    return (supply.available and supply.kind == slot.kind
            and supply.opens_at <= slot.starts and slot.ends <= supply.closes_at
            and not any(supply.id == item["resource"] and slot.starts < item["end"]
                        and item["start"] < slot.ends for item in reserved))


class VendorProvider(Protocol):
    def available(self, slot: Slot, reserved: list | tuple, minimum_capacity: int = 1) -> tuple[Supply, ...]: ...


class LocalVendorProvider:
    def __init__(self, inventory: tuple[Supply, ...]):
        self.inventory = inventory

    def available(self, slot: Slot, reserved: list | tuple, minimum_capacity: int = 1) -> tuple[Supply, ...]:
        return tuple(supply for supply in self.inventory
                     if supply.capacity >= minimum_capacity and _covers(supply, slot, reserved))


def _clock(minutes: int) -> str:
    return f"{minutes // 60:02}:{minutes % 60:02}"


def _booking(slot: Slot, supply: Supply) -> dict[str, JsonValue]:
    return {"id": supply.id, "name": supply.name, "kind": supply.kind, "activity": slot.name,
            "start": _clock(slot.starts), "end": _clock(slot.ends), "cost_inr": supply.cost_inr}


def _equipment_bookings(
    slots: tuple[Slot, ...], inventory: tuple[Supply, ...], reserved: list | tuple = (),
) -> tuple[Supply, ...]:
    options = []
    provider = LocalVendorProvider(inventory)
    for slot in slots:
        eligible = provider.available(slot, reserved)
        if not eligible:
            raise PlanConstraintError(
                f"No available {slot.kind} covers {slot.name} from {_clock(slot.starts)} to {_clock(slot.ends)}."
            )
        options.append(eligible)

    overlapping = [(i, j) for i, left in enumerate(slots) for j, right in enumerate(slots)
                   if i < j and left.kind == right.kind and left.starts < right.ends and right.starts < left.ends]
    feasible = (choice for choice in product(*options)
                if all(choice[i].id != choice[j].id for i, j in overlapping))

    def rank(choice: tuple[Supply, ...]) -> tuple:
        moved = sum(slot.preferred != supply.id for slot, supply in zip(slots, choice, strict=True))
        cost = sum(supply.cost_inr for supply in set(choice))
        return moved, cost, tuple(supply.id for supply in choice)

    chosen = min(feasible, key=rank, default=None)
    if chosen is None:
        conflicts = sorted({index for pair in overlapping for index in pair})
        names = ", ".join(
            f"{slots[index].name} ({_clock(slots[index].starts)}–{_clock(slots[index].ends)})"
            for index in conflicts
        )
        raise PlanConstraintError(f"Equipment conflict: available resources cannot cover overlapping slots. {names}.")
    return chosen


def schedule_logistics(context: Context) -> dict[str, JsonValue]:
    fact = context.facts.get(LOGISTICS_FACT)
    inventory = tuple(Supply(**row) for row in fact.value) if fact is not None else FIXTURE_SUPPLIES
    minute = clock_minutes(context.facts["start"].value)
    attendees = context.facts["attendees"].value
    slots = (
        Slot(SLOT_NAMES[0], "catering", minute + 30, minute + 90, "campus-catering"),
        Slot(SLOT_NAMES[1], "projector", minute - 15, minute + 15, "projector-a"),
        Slot(SLOT_NAMES[2], "projector", minute, minute + 45, "projector-b"),
        Slot(SLOT_NAMES[3], "table", minute - 60, minute - 30, "pickup-table"),
    )
    slot_fact = context.facts.get(SLOTS_FACT)
    overrides = slot_fact.value if slot_fact else {}
    meal, *equipment_slots = (Slot(slot.name, slot.kind, *overrides.get(slot.name, (slot.starts, slot.ends)),
                                    slot.preferred) for slot in slots)
    pickup = equipment_slots[-1]
    if pickup.ends > minute:
        raise PlanConstraintError("The gift pickup slot must end by the event start.")
    reserved_fact = context.facts.get(BOOKINGS_FACT)
    reserved = reserved_fact.value if reserved_fact else []
    caterer = min(LocalVendorProvider(inventory).available(meal, reserved, attendees),
                  key=lambda supply: (supply.cost_inr, supply.id), default=None)
    if caterer is None:
        raise PlanConstraintError(
            f"No available caterer can serve {attendees} attendees for dinner "
            f"from {_clock(meal.starts)} to {_clock(meal.ends)}."
        )

    equipment = _equipment_bookings(tuple(equipment_slots), inventory, reserved)
    return {
        "vendor": {**_booking(meal, caterer), "capacity": caterer.capacity},
        "equipment": [_booking(slot, supply) for slot, supply in sorted(
            zip(equipment_slots, equipment, strict=True), key=lambda pair: pair[0].starts,
        )],
        "cost_inr": caterer.cost_inr + sum(supply.cost_inr for supply in set(equipment)),
    }
