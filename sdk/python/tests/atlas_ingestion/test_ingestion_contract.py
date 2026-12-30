"""Atlas ingestion's SDK contract, exercised independently against a real API.

Call patterns checked against bec_atlas commit 008ed12, source
backend/bec_atlas/ingestor/scilog_logbook_manager.py (constructor,
fetch_logbooks_for_pgroup, fetch_logbook_by_id, reauthenticate, ingest_data).
No Atlas runtime or mocked SDK is involved. This checks the SDK boundary, not
Atlas's deployment-scope routing. Run this directory using SCILOG_E2E_URL.
"""

import base64
from uuid import uuid4

import pytest
import requests

from scilog import SciLog

# A valid 1x1 PNG, avoiding an imaging dependency in the SDK tests.
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY1kAAAAASUVORK5CYII="
)


@pytest.mark.parametrize(
    "dimensions, expected_width",
    [
        ({}, None),
        ({"width": 320}, "320px"),
        ({"width": "50%", "height": 100}, "50%"),
        ({"height": "200px"}, None),
    ],
)
def test_atlas_mixed_ingestion_multiple_targets(live_api, tmp_path, dimensions, expected_width):
    # Keep the keyword syntax and builder calls identical to Atlas's manager.
    config = live_api.credentials
    with SciLog(
        address=live_api.url,
        options={
            "username": config["username"],
            "password": config["password"],
            "auto_save_token": False,
        },
    ) as log:
        targets = [live_api.book(), live_api.book()]
        grouped = log.get_logbooks(where={"updateACL": {"inq": ["admin"]}})
        assert set(targets) <= {book.id for book in grouped}
        tag = f"atlas-contract-{uuid4()}"
        for logbook_id in targets:
            logbook = log.get_logbooks(where={"id": logbook_id})[0]
            log.select_logbook(logbook)
            message = log.new()
            message._logbook = log
            path = tmp_path / "attachment.png"
            path.write_bytes(PNG)
            message.add_text("before: 1<x<10 cm")
            if "height" in dimensions:
                with pytest.warns(DeprecationWarning, match="height"):
                    message.add_file(str(path), **dimensions)
            else:
                message.add_file(str(path), **dimensions)
            message.add_text("<p>after</p>")
            attachment = tmp_path / "scan.txt"
            attachment.write_bytes(b"scan data\n")
            message.add_file(str(attachment))
            message.add_html("<p><strong>end</strong></p>")
            message.add_tag([tag, "scan"])
            assert message.send() is None
            path.unlink()
            attachment.unlink()
            snippets = log.get_snippets(where={"tags": {"inq": [tag]}})
            for snippet in snippets:
                live_api.files.extend(file["fileId"] for file in snippet.files or [])
            assert len(snippets) == 1
            snippet = snippets[0]
            assert snippet.parentId == logbook_id
            assert "1&lt;x&lt;10 cm" in snippet.textcontent
            assert "<strong>end</strong>" in snippet.textcontent
            assert snippet.tags == [tag, "scan"]
            assert (
                snippet.textcontent.index("before")
                < snippet.textcontent.index("<img")
                < snippet.textcontent.index("after")
            )
            if expected_width:
                assert f"width:{expected_width}" in snippet.textcontent.replace(" ", "")
            assert (
                snippet.textcontent.index("after")
                < snippet.textcontent.index("scan.txt")
                < snippet.textcontent.index("end")
            )
            assert len(snippet.files) == 2
            file = snippet.files[0]
            response = live_api.request(
                "GET",
                f"filesnippet/{file['fileId']}/files",
                params={"accessHash": file["accessHash"]},
            )
            assert response.content == PNG
            attachment_info = snippet.files[1]
            response = live_api.request("GET", f"filesnippet/{attachment_info['fileId']}/files")
            assert response.content == b"scan data\n"
        assert log._connection is None, "REST ingestion must not start background socket workers"
        assert not (tmp_path / ".scilogrestapi-tokens").exists()


def test_atlas_authentication_retry_contract(live_api):
    config = live_api.credentials
    with SciLog(
        address=live_api.url,
        options={
            "username": config["username"],
            "password": config["password"],
            "auto_save_token": False,
        },
    ) as log:
        book = live_api.book()
        log.http_client._token = "Bearer invalid-token"
        try:
            log.get_logbooks(where={"id": book})
        except requests.HTTPError:
            log.core.http_client.reset_token()
            result = log.get_logbooks(where={"id": book})
        else:
            pytest.fail("The real API must reject the stale token")
        assert [item.id for item in result] == [book]
        log.select_logbook(result[0])
        log.new().add_text("after reauthentication").add_tag(["recovered"]).send()
        assert len(log.get_snippets(where={"tags": {"inq": ["recovered"]}})) == 1
