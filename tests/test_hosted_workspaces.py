from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from uuid import uuid4
import os

from fastapi.testclient import TestClient

from festiops.api import create_app
from festiops.auth import Identity, SupabaseAuth
from festiops.store import Conflict, EventStore, NotFound
from festiops.worker import work_once


class HostedWorkspaceTests(unittest.TestCase):
    def test_verified_identity_scopes_events_and_runs(self):
        owners = {"Bearer alice": str(uuid4()), "Bearer bob": str(uuid4())}

        def verify(_auth, header):
            if header not in owners:
                raise PermissionError("Invalid session")
            return Identity(owners[header], header == "Bearer alice", None if header == "Bearer alice" else "bob@example.test")

        with TemporaryDirectory() as directory, patch.dict(os.environ, {
            "SUPABASE_URL": "https://test.supabase.co", "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_test",
        }), patch.object(SupabaseAuth, "owner", verify):
            path = Path(directory) / "events.db"
            client = TestClient(create_app(path))
            alice = {"Authorization": "Bearer alice"}
            bob = {"Authorization": "Bearer bob"}
            self.assertEqual(client.get('/health').status_code, 200)
            self.assertEqual(client.get('/events').status_code, 401)
            self.assertEqual(client.get('/auth/config').json()['mode'], 'supabase')
            event = client.post('/events', headers=alice, json={
                'name': 'Alice fest', 'attendees': 120, 'volunteer_count': 20, 'budget_inr': 50000,
            }).json()['id']
            self.assertTrue(client.get('/auth/session', headers=alice).json()['demo_used'])
            self.assertEqual(client.post('/events', headers=alice, json={
                'name': 'Second guest event', 'attendees': 120, 'volunteer_count': 20, 'budget_inr': 50000,
            }).status_code, 409)
            run = client.post(f'/events/{event}/plan', headers=alice).json()['job_id']
            self.assertTrue(work_once(EventStore(path)))
            self.assertEqual(client.get('/events', headers=bob).json(), [])
            self.assertEqual(client.get(f'/events/{event}/plan', headers=bob).status_code, 404)
            self.assertEqual(client.get(f'/runs/{run}', headers=bob).status_code, 404)
            self.assertEqual(client.delete(f'/events/{event}', headers=bob).status_code, 404)
            self.assertEqual(client.get(f'/events/{event}/plan', headers=alice).status_code, 200)
            self.assertEqual(TestClient(create_app(path)).get('/events', headers=alice).json()[0]['id'], event)
            self.assertEqual(client.delete(f'/events/{event}', headers=alice).status_code, 204)
            self.assertEqual(client.post('/events', headers=alice, json={
                'name': 'Replacement event', 'attendees': 120, 'volunteer_count': 20, 'budget_inr': 50000,
            }).status_code, 409)
            for name in ('First account event', 'Second account event'):
                self.assertEqual(client.post('/events', headers=bob, json={
                    'name': name, 'attendees': 120, 'volunteer_count': 20, 'budget_inr': 50000,
                }).status_code, 201)

    @unittest.skipUnless(os.getenv('FESTIOPS_TEST_POSTGRES_URL'), 'PostgreSQL test DSN required')
    def test_postgres_publication_and_isolation(self):
        from festiops.postgres import PostgresEventStore

        store = PostgresEventStore(os.environ['FESTIOPS_TEST_POSTGRES_URL'])
        owner, other = str(uuid4()), str(uuid4())
        event = store.create_event(owner, 'PG test', 120, 20, 50000, guest=True)['id']
        try:
            self.assertTrue(store.trial_used(owner))
            with self.assertRaises(Conflict):
                store.create_event(owner, 'PG second demo', 120, 20, 50000, guest=True)
            first = store.start_plan(owner, event)['job_id']
            self.assertTrue(work_once(store))
            self.assertEqual(store.run(owner, first)['status'], 'succeeded')
            self.assertEqual(store.events(other), [])
            with self.assertRaises(NotFound):
                store.event(other, event)
            second = store.update_stock(owner, event, update_id='shortfall', fact_id='catalog/mug',
                                        expected_version=1, new_value=15, source='test')['job_id']
            self.assertTrue(work_once(store))
            self.assertIn('allocation', store.compare_runs(owner, event, first, second)['changed'])
            self.assertTrue(store.notifications(owner, event))
        finally:
            store.delete_event(owner, event)
            store._pool.close()
