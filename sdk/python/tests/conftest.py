"""Live suites opt in with SCILOG_E2E_URL; the default run needs no backend.

Against the seeded Compose stack:
SCILOG_E2E_URL=http://127.0.0.1:3300/api/v1 pytest tests/e2e
SCILOG_E2E_URL=http://127.0.0.1:3300/api/v1 pytest tests/atlas_ingestion
Use SCILOG_E2E_USERNAME/PASSWORD for a different disposable test deployment.
"""

import json
import os
from pathlib import Path
from uuid import uuid4

import pytest
import requests

from scilog import SciLog


class LiveAPI:
    def __init__(self, url, credentials):
        self.url = url.rstrip("/")
        self.credentials = credentials
        self.session = requests.Session()
        self.books = []
        self.files = []

    def request(self, method, path, **kwargs):
        response = self.session.request(method, f"{self.url}/{path}", timeout=10, **kwargs)
        response.raise_for_status()
        return response

    def book(self):
        locations = self.request(
            "GET", "locations", params={"filter": json.dumps({"where": {"name": "test"}})}
        ).json()
        assert len(locations) == 1, "Live suites require the seeded test location"
        book = self.request(
            "POST",
            "logbooks",
            json={
                "name": f"SDK regression {uuid4()}",
                "location": locations[0]["id"],
                "ownerGroup": "admin",
                "accessGroups": [],
                "description": "Disposable SDK live test",
            },
        ).json()
        self.books.append(book["id"])
        return book["id"]

    def cleanup(self):
        try:
            for file in self.files:
                self.request("DELETE", f"filesnippet/{file}")
            for book in self.books:
                self.request("DELETE", f"logbooks/{book}")
        finally:
            self.session.close()


@pytest.fixture
def live_api(monkeypatch, tmp_path):
    url = os.environ.get("SCILOG_E2E_URL")
    if not url:
        pytest.skip("Set SCILOG_E2E_URL to enable real-backend SDK tests")
    # Authentication retries must never delete or read a developer's token cache.
    monkeypatch.setenv("HOME", str(tmp_path))
    seed = json.loads(
        (Path(__file__).resolve().parents[3] / "api/functionalAccounts.example.json").read_text()
    )[0]
    credentials = {
        "username": os.environ.get("SCILOG_E2E_USERNAME", seed["email"]),
        "password": os.environ.get("SCILOG_E2E_PASSWORD", seed["password"]),
        "auto_save_token": False,
    }
    api = LiveAPI(url, credentials)
    try:
        with SciLog(url, options=credentials) as log:
            api.session.headers["Authorization"] = log.http_client.token
        yield api
    finally:
        api.cleanup()


@pytest.fixture
def live_log(live_api):
    with SciLog(live_api.url, options=live_api.credentials) as log:
        yield log
