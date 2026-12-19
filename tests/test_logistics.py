import unittest

from festiops.demo import build_event
from festiops.logistics import Slot, Supply, _equipment_bookings, record_inventory
from festiops.venues import PlanConstraintError


class LogisticsTests(unittest.TestCase):
    def test_adjacent_slots_share_equipment_but_overlapping_slots_require_two_units(self):
        projector = Supply("projector-single", "Single projector", "projector", 500, 1)
        earlier = Slot("Check-in", "projector", 17 * 60, 18 * 60, projector.id)
        adjacent = Slot("Presentation", "projector", 18 * 60, 19 * 60, projector.id)
        overlapping = Slot("Presentation", "projector", 17 * 60 + 59, 19 * 60, projector.id)
        self.assertEqual(_equipment_bookings((earlier, adjacent), (projector,)), (projector, projector))
        with self.assertRaisesRegex(PlanConstraintError, "Equipment conflict"):
            _equipment_bookings((earlier, overlapping), (projector,))

    def test_vendor_availability_window_and_capacity_are_hard_constraints(self):
        engine = build_event(attendees=120)
        short_window = Supply("early", "Early Caterer", "catering", 1, 120, closes_at=19 * 60)
        undersized = Supply("small", "Small Caterer", "catering", 1, 119)
        record_inventory(engine, (short_window, undersized), "test supplier directory")
        with self.assertRaisesRegex(PlanConstraintError, "No available caterer can serve 120 attendees"):
            engine.run()
