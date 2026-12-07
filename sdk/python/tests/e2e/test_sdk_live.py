"""Real SDK login, REST writes/reads, and live delivery against Mongo change streams."""

import queue
import threading
from uuid import uuid4

import pytest


def take(changes, text):
    change = changes.get(timeout=5)
    assert change.document and text in change.document.get("textcontent", ""), change
    return change


def test_post_query_and_independent_filtered_subscriptions(live_api, live_log):
    log = live_log
    first, second = live_api.book(), live_api.book()
    log.select_logbook(log.get_logbooks(where={"id": first})[0])
    changes, other = queue.Queue(), queue.Queue()
    with log.subscribe(
        changes.put, tags=["alignment"], snippet_types=["paragraph"]
    ) as subscription:
        log.select_logbook(log.get_logbooks(where={"id": second})[0])
        with log.subscribe(other.put):
            text = str(uuid4())
            log.new(text).add_tag("alignment").send()
            assert take(other, text).logbook_id == second
            log.select_logbook(log.get_logbooks(where={"id": first})[0])
            log.new(text).add_tag("measurement").send()
            live_api.request(
                "POST",
                "basesnippets",
                json={
                    "parentId": first,
                    "ownerGroup": "admin",
                    "snippetType": "task",
                    "linkType": "paragraph",
                    "textcontent": "wrong type " + text,
                    "tags": ["alignment"],
                },
            )
            log.new("matching " + text).add_tag("alignment").send()
            change = take(changes, "matching " + text)
            assert change.operation == "insert" and change.logbook_id == first
            assert change.document["tags"] == ["alignment"]
            assert (
                log.get_snippets(where={"id": change.id})[0].textcontent
                == f"<p>matching {text}</p>"
            )
            # The matching event is a stream barrier: the earlier nonmatch was skipped.
            assert changes.empty()
            subscription.update_filters(tags=["measurement"])
            log.new("old filter " + text).add_tag("alignment").send()
            log.new("new filter " + text).add_tag("measurement").send()
            assert take(changes, "new filter " + text).logbook_id == first
            assert changes.empty()
        log.select_logbook(log.get_logbooks(where={"id": second})[0])
        log.new("closed " + text).send()
        with pytest.raises(queue.Empty):
            other.get(timeout=0.2)
    assert subscription.closed


def test_update_delivery_and_reconnect(live_api, live_log):
    book = live_api.book()
    events, reconnected = queue.Queue(), threading.Event()
    with live_log.subscribe(events.put, logbook=book, on_reconnect=reconnected.set):
        # Close the actual network connection to simulate a lost transport.
        live_log._connection._socket.close(code=1012)
        assert reconnected.wait(10)
        text = str(uuid4())
        created = live_api.request(
            "POST",
            "basesnippets",
            json={
                "parentId": book,
                "snippetType": "paragraph",
                "linkType": "paragraph",
                "ownerGroup": "admin",
                "textcontent": text,
                "versionable": True,
            },
        ).json()
        change = take(events, text)
        assert change.id == created["id"]
        live_log.select_logbook(live_log.get_logbooks(where={"id": book})[0])
        snippet = live_log.get_snippets(where={"id": change.id})[0]
        snippet.textcontent = "updated " + text
        original = snippet.model_dump()
        saved = live_log.core.patch_snippet(snippet)
        assert saved.id == change.id
        assert saved.textcontent == "updated " + text
        assert saved.updatedAt is not None and saved.updatedBy is not None
        assert snippet.model_dump() == original
        assert saved == live_log.get_snippets(where={"id": change.id})[0]
        # The first versioned PATCH creates a history container and an archived
        # document as well as updating the original. Delivery order can vary.
        received = [events.get(timeout=5) for _ in range(3)]
        updates = [event for event in received if event.operation == "update"]
        inserted = [event for event in received if event.operation == "insert"]
        assert len(updates) == 1 and len(inserted) == 2, received
        assert updates[0].id == change.id
        assert updates[0].updated_fields["textcontent"] == "updated " + text
        history = {event.document["snippetType"]: event for event in inserted}
        assert set(history) == {"history", "updated"}
        assert history["history"].document["parentId"] == change.id
        assert history["updated"].document["parentId"] == history["history"].id
        assert history["updated"].document["textcontent"] == text


def test_overlapping_subscriptions_keep_filters_and_lifetimes_independent(live_api, live_log):
    book = live_api.book()
    live_log.select_logbook(live_log.get_logbooks(where={"id": book})[0])
    first, second = queue.Queue(), queue.Queue()
    with live_log.subscribe(first.put, tags=["one"]) as one:
        with live_log.subscribe(second.put, tags=["two"]):
            live_log.new("one only").add_tag("one").send()
            take(first, "one only")
            with pytest.raises(queue.Empty):
                second.get(timeout=0.2)
            one.update_filters(tags=["three"])
            live_log.new("old filter").add_tag("one").send()
            live_log.new("two only").add_tag("two").send()
            live_log.new("three only").add_tag("three").send()
            take(second, "two only")
            take(first, "three only")
            assert first.empty() and second.empty()
            one.close()
            live_log.new("closed one").add_tag("three").send()
            live_log.new("two still active").add_tag("two").send()
            take(second, "two still active")
            with pytest.raises(queue.Empty):
                first.get(timeout=0.2)
