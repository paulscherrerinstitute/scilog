"""Transport tests use a real local socket and deterministic server-controlled frames."""

import json
import queue
import threading
import time

import pytest
from websockets.exceptions import ConnectionClosed
from websockets.sync.server import serve

from scilog import SciLog, SnippetChange, SubscriptionError
from scilog.models import Logbook
from scilog.subscriptions import _Connection


def eventually(check, timeout=3):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if check():
            return
        time.sleep(0.01)
    assert check()


class Peer:
    def __init__(self):
        self.connections = []
        self.frames = queue.Queue()
        self.registered = queue.Queue()
        self.auto_join = True
        self.auth_response = {"type": "authenticated", "version": 2}

    def handle(self, socket):
        self.connections.append(socket)
        try:
            request = json.loads(socket.recv())
            self.frames.put(request)
            if self.auth_response is not None:
                socket.send(json.dumps(self.auth_response))
            for raw in socket:
                request = json.loads(raw)
                self.frames.put(request)
                if request["type"] == "subscribe":
                    if self.auto_join:
                        self.join(socket, request)
                    self.registered.put((socket, request))
                elif request["type"] == "unsubscribe":
                    socket.send(
                        json.dumps(
                            {"type": "unsubscribed", "subscriptionId": request["subscriptionId"]}
                        )
                    )
        except ConnectionClosed:
            pass

    @staticmethod
    def join(socket, request):
        socket.send(
            json.dumps(
                {
                    "type": "joined",
                    "subscriptionId": request["subscriptionId"],
                    "logbookId": request["logbookId"],
                }
            )
        )

    @staticmethod
    def notify(socket, request, id="snippet", **event):
        socket.send(
            json.dumps(
                {
                    "type": "notification",
                    "subscriptionId": request["subscriptionId"],
                    "event": {
                        "documentKey": {"_id": id},
                        "operationType": "insert",
                        "fullDocument": {"_id": id, "custom": {"value": 7}},
                        **event,
                    },
                }
            )
        )


@pytest.fixture
def peer(monkeypatch, tmp_path):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setattr(_Connection, "_RETRY_DELAY", 0.02)
    peer = Peer()
    with serve(peer.handle, "127.0.0.1", 0) as server:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        address = f"http://127.0.0.1:{server.socket.getsockname()[1]}/api/v1"
        with SciLog(
            address, options={"token": "Bearer test-token", "auto_save_token": False}
        ) as log:
            log.select_logbook(Logbook(id="book"))
            yield log, peer
        server.shutdown()
        thread.join(3)
        assert not thread.is_alive()
        assert not log._connection or not log._connection._callback_threads()
        assert not log._connection or not log._connection._thread.is_alive()


def test_shared_connection_snapshot_filters_and_document(peer):
    log, server = peer
    changes = queue.Queue()
    first = log.subscribe(changes.put, tags=["one"], snippet_types=["paragraph"])
    socket, registration = server.registered.get(timeout=2)
    log.select_logbook(Logbook(id="second"))
    second = log.subscribe(changes.put)
    _, other = server.registered.get(timeout=2)
    assert len(server.connections) == 1
    assert registration["logbookId"] == "book"
    assert other["logbookId"] == "second"
    assert registration["config"]["filter"] == {
        "tagConditions": [{"mode": "any", "tags": ["one"]}],
        "snippetType": ["paragraph"],
    }
    assert server.frames.get(timeout=2) == {
        "type": "authenticate",
        "token": "test-token",
        "version": 2,
    }
    server.notify(socket, registration)
    change = changes.get(timeout=2)
    assert isinstance(change, SnippetChange)
    assert change.document == {"_id": "snippet", "custom": {"value": 7}}
    assert change.id == "snippet" and change.logbook_id == "book"
    first.close()
    assert first.closed and not second.closed
    server.notify(socket, other, "other")
    assert changes.get(timeout=2).id == "other"


def test_filter_replacement_ignores_late_frames_and_does_not_reconnect(peer):
    log, server = peer
    changes, reconnects = queue.Queue(), queue.Queue()
    sub = log.subscribe(
        changes.put,
        tags=["one"],
        snippet_types=["paragraph"],
        on_reconnect=lambda: reconnects.put(True),
    )
    socket, old = server.registered.get(timeout=2)
    sub.update_filters(tags=[])
    _, new = server.registered.get(timeout=2)
    assert new["subscriptionId"] != old["subscriptionId"]
    assert new["config"]["filter"] == {"tagConditions": [], "snippetType": ["paragraph"]}
    server.notify(socket, old, "stale")
    server.notify(
        socket,
        new,
        "current",
        operationType="update",
        fullDocument=None,
        updateDescription={"updatedFields": {"custom.x": 3}, "removedFields": ["old"]},
    )
    change = changes.get(timeout=2)
    assert change.id == "current" and change.document is None
    assert change.updated_fields == {"custom.x": 3} and change.removed_fields == ["old"]
    assert changes.empty() and reconnects.empty()


def test_reconnect_restores_registrations_before_notification(peer):
    log, server = peer
    events = queue.Queue()
    sub = log.subscribe(lambda c: events.put(c.id), on_reconnect=lambda: events.put("reconnected"))
    socket, old = server.registered.get(timeout=2)
    socket.close(code=1012)
    socket, new = server.registered.get(timeout=3)
    assert new["subscriptionId"] != old["subscriptionId"]
    server.notify(socket, new)
    assert events.get(timeout=2) == "reconnected"
    assert events.get(timeout=2) == "snippet"
    assert not sub.closed


def test_slow_and_throwing_callbacks_do_not_block_other_subscriptions(peer):
    log, server = peer
    release, entered = threading.Event(), threading.Event()
    errors, fast = queue.Queue(), queue.Queue()

    def blocked(change):
        entered.set()
        release.wait(3)
        raise ValueError("callback failure")

    log.subscribe(blocked, on_error=errors.put)
    socket, slow = server.registered.get(timeout=2)
    log.subscribe(fast.put)
    _, other = server.registered.get(timeout=2)
    try:
        server.notify(socket, slow)
        assert entered.wait(2)
        server.notify(socket, other)
        assert fast.get(timeout=2).id == "snippet"
    finally:
        release.set()
    assert str(errors.get(timeout=2)) == "callback failure"
    server.notify(socket, slow)
    assert str(errors.get(timeout=2)) == "callback failure"


def test_callback_can_close_client(peer):
    log, server = peer
    done = threading.Event()

    def callback(change):
        log.close()
        done.set()

    sub = log.subscribe(callback)
    socket, registration = server.registered.get(timeout=2)
    server.notify(socket, registration)
    assert done.wait(3)
    assert sub.closed
    log.close()


def test_scoped_error_leaves_peer_subscription_alive(peer):
    log, server = peer
    errors, changes = queue.Queue(), queue.Queue()
    first = log.subscribe(changes.put, on_error=errors.put)
    socket, registration = server.registered.get(timeout=2)
    second = log.subscribe(changes.put)
    _, other = server.registered.get(timeout=2)
    socket.send(
        json.dumps(
            {
                "type": "error",
                "code": "SUBSCRIPTION_FAILED",
                "message": "denied",
                "subscriptionId": registration["subscriptionId"],
            }
        )
    )
    error = errors.get(timeout=2)
    assert isinstance(error, SubscriptionError) and error.code == "SUBSCRIPTION_FAILED"
    assert first.closed and not second.closed
    server.notify(socket, other)
    assert changes.get(timeout=2).id == "snippet"


@pytest.mark.parametrize(
    "frame",
    [
        {"type": "error", "code": "AUTHENTICATION_FAILED", "message": "expired"},
        {"type": "authenticated", "version": 1},
        {"type": "authenticated", "version": True},
        {"type": "invalid"},
    ],
)
def test_bad_authentication_is_terminal(peer, frame):
    log, server = peer
    server.auth_response = frame
    with pytest.raises(SubscriptionError):
        log.subscribe(lambda c: None, timeout=1)
    eventually(lambda: not log._connection._thread.is_alive())
    assert len(server.connections) == 1


def test_registration_timeout_and_late_ack(peer):
    log, server = peer
    server.auto_join = False
    with pytest.raises(TimeoutError):
        log.subscribe(lambda c: pytest.fail("late event"), timeout=0.2)
    socket, registration = server.registered.get(timeout=2)
    server.join(socket, registration)
    server.notify(socket, registration)
    eventually(lambda: not log._connection._callback_threads())
    server.auto_join = True
    with log.subscribe(lambda c: None):
        pass


def test_update_waits_for_matching_ack(peer):
    log, server = peer
    sub = log.subscribe(lambda c: None)
    socket, old = server.registered.get(timeout=2)
    server.auto_join = False
    done = threading.Event()
    thread = threading.Thread(target=lambda: (sub.update_filters(tags=["new"]), done.set()))
    thread.start()
    _, registration = server.registered.get(timeout=2)
    server.join(socket, old)
    assert not done.wait(0.1)
    server.join(socket, registration)
    assert done.wait(2)
    thread.join()


def test_backpressure_fails_only_slow_subscription(peer):
    log, server = peer
    entered, release = threading.Event(), threading.Event()
    errors = queue.Queue()

    def blocked(change):
        entered.set()
        release.wait(5)

    sub = log.subscribe(blocked, on_error=errors.put)
    socket, registration = server.registered.get(timeout=2)
    try:
        server.notify(socket, registration)
        assert entered.wait(2)
        for index in range(130):
            server.notify(socket, registration, str(index))
        eventually(lambda: sub.closed)
    finally:
        release.set()
    assert errors.get(timeout=2).code == "BACKPRESSURE"
    assert not log._connection._stop.is_set()


@pytest.mark.parametrize(
    "kwargs, error",
    [
        ({"tags": "wrong"}, TypeError),
        ({"tags": [1]}, TypeError),
        ({"timeout": 0}, ValueError),
        ({"timeout": float("nan")}, ValueError),
        ({"timeout": True}, TypeError),
        ({"logbook": ""}, ValueError),
        ({"callback": None}, TypeError),
    ],
)
def test_invalid_arguments_do_not_start_connection(peer, kwargs, error):
    log, _ = peer
    with pytest.raises(error):
        log.subscribe(**{"callback": lambda c: None, **kwargs})
    assert log._connection is None


def test_rest_only_client_has_no_transport():
    with SciLog("https://example.org", options={"token": "unused"}) as log:
        assert log._connection is None
    with pytest.raises(RuntimeError, match="closed"):
        log.subscribe(lambda c: None, logbook="book")


def test_interrupted_wait_releases_unreturned_subscription(peer, monkeypatch):
    log, server = peer
    server.auto_join = False
    # Establish the manager first, then interrupt a later registration wait.
    server.auto_join = True
    first = log.subscribe(lambda c: None)
    server.auto_join = False
    original = log._connection._condition.wait

    def interrupted(timeout):
        raise KeyboardInterrupt

    with monkeypatch.context() as patch:
        patch.setattr(log._connection._condition, "wait", interrupted)
        with pytest.raises(KeyboardInterrupt):
            log.subscribe(lambda c: None)
    eventually(lambda: len(log._connection._callback_threads()) == 1)
    assert log._connection._subscriptions == {first}
    assert log._connection._condition.wait == original


def test_close_discards_queued_deliveries(peer):
    log, server = peer
    release, entered = threading.Event(), threading.Event()

    def callback(change):
        entered.set()
        release.wait(3)

    sub = log.subscribe(callback)
    socket, registration = server.registered.get(timeout=2)
    try:
        server.notify(socket, registration)
        assert entered.wait(2)
        for index in range(5):
            server.notify(socket, registration, str(index))
        eventually(lambda: sub._deliveries.qsize() == 5)
        with log._connection._condition:
            log._connection._remove(sub)
        assert sub._deliveries.empty()
    finally:
        release.set()
    sub.close()


def test_callbacks_can_close_each_others_clients(peer, monkeypatch):
    first, server = peer
    with SciLog(first.http_client.address, options={"token": "test-token"}) as second:
        barrier = threading.Barrier(2)
        completed = queue.Queue()

        def close_other(client):
            barrier.wait(timeout=2)
            client.close()
            completed.put(True)

        one = first.subscribe(lambda c: close_other(second))
        socket_one, registration_one = server.registered.get(timeout=2)
        two = second.subscribe(lambda c: close_other(first), logbook="book")
        socket_two, registration_two = server.registered.get(timeout=2)
        # Bound a failing regression rather than hanging the entire test run.
        for sub in (one, two):
            join = sub._worker.join

            def bounded_join(timeout=None, join=join):
                join(timeout=2)

            monkeypatch.setattr(sub._worker, "join", bounded_join)
        server.notify(socket_one, registration_one)
        server.notify(socket_two, registration_two)
        assert completed.get(timeout=4)
        assert completed.get(timeout=4)
        eventually(lambda: not one._worker.is_alive() and not two._worker.is_alive())


@pytest.mark.parametrize(
    "event",
    [
        {"operationType": "update", "fullDocument": None},
        {"operationType": "insert", "fullDocument": None},
        {"operationType": "replace", "fullDocument": {"_id": 4}},
        {
            "operationType": "update",
            "fullDocument": {"_id": "s"},
            "updateDescription": {"updatedFields": {}},
        },
        {"operationType": "insert", "documentKey": {"id": "s"}},
    ],
)
def test_malformed_change_is_a_terminal_protocol_error(peer, event):
    log, server = peer
    errors, changes = queue.Queue(), queue.Queue()
    sub = log.subscribe(changes.put, on_error=errors.put)
    socket, registration = server.registered.get(timeout=2)
    server.notify(socket, registration, **event)
    assert errors.get(timeout=2).code == "INVALID_MESSAGE"
    assert sub.closed and changes.empty()


def test_replacing_filters_releases_queue_capacity(peer):
    log, server = peer
    release, entered = threading.Event(), threading.Event()
    seen, errors = queue.Queue(), queue.Queue()

    def callback(change):
        seen.put(change.id)
        entered.set()
        release.wait(3)

    sub = log.subscribe(callback, tags=["old"], on_error=errors.put)
    socket, registration = server.registered.get(timeout=2)
    try:
        server.notify(socket, registration, "executing")
        assert entered.wait(2)
        for index in range(128):
            server.notify(socket, registration, f"old-{index}")
        eventually(lambda: sub._deliveries.qsize() == 128)
        sub.update_filters(tags=["new"])
        _, replacement = server.registered.get(timeout=2)
        assert sub._deliveries.empty()
        server.notify(socket, replacement, "new-match")
        eventually(lambda: sub._deliveries.qsize() == 1)
        assert not sub.closed
    finally:
        release.set()
    assert seen.get(timeout=2) == "executing"
    assert seen.get(timeout=2) == "new-match"
    assert errors.empty() and seen.empty()


@pytest.mark.parametrize("during_authentication", [True, False])
def test_authentication_failure_removes_cache_and_new_client_reauthenticates(
    peer, monkeypatch, during_authentication
):
    log, server = peer
    options = {"username": "scientist", "password": "test-password"}
    with SciLog(log.http_client.address, options=options) as client:
        client.http_client.config["scientist"] = "Bearer expired-token"
        cache = client.http_client.config.fname
        assert cache.exists()
        if during_authentication:
            server.auth_response = {
                "type": "error",
                "code": "AUTHENTICATION_FAILED",
                "message": "Token expired",
            }
            with pytest.raises(SubscriptionError) as error:
                client.subscribe(lambda change: None, logbook="book")
            assert error.value.code == "AUTHENTICATION_FAILED"
        else:
            errors = queue.Queue()
            first = client.subscribe(lambda change: None, logbook="book", on_error=errors.put)
            socket, _ = server.registered.get(timeout=2)
            second = client.subscribe(lambda change: None, logbook="book", on_error=errors.put)
            server.registered.get(timeout=2)
            socket.send(
                json.dumps(
                    {"type": "error", "code": "AUTHENTICATION_FAILED", "message": "Token expired"}
                )
            )
            assert errors.get(timeout=2).code == "AUTHENTICATION_FAILED"
            assert errors.get(timeout=2).code == "AUTHENTICATION_FAILED"
            assert first.closed and second.closed
        assert not cache.exists()
        eventually(lambda: not client._connection._thread.is_alive())

    calls = []

    def authenticate(self, username, password):
        calls.append((username, password))
        return "Bearer fresh-token"

    monkeypatch.setattr(type(log.http_client), "authenticate", authenticate)
    server.auth_response = {"type": "authenticated", "version": 2}
    with SciLog(log.http_client.address, options=options) as replacement:
        replacement.subscribe(lambda change: None, logbook="book")
        assert calls == [("scientist", "test-password")]
        assert replacement.http_client.token == "Bearer fresh-token"
        assert replacement.http_client.config["scientist"] == "Bearer fresh-token"


@pytest.mark.parametrize(
    "code, scoped",
    [("PROTOCOL_MISMATCH", False), ("INVALID_SUBSCRIPTION", True), ("AUTHENTICATION_FAILED", True)],
)
def test_other_subscription_failures_preserve_cached_token(peer, code, scoped):
    log, server = peer
    log.http_client.config["scientist"] = "Bearer test-token"
    cache = log.http_client.config.fname
    errors = queue.Queue()
    sub = log.subscribe(lambda change: None, on_error=errors.put)
    socket, registration = server.registered.get(timeout=2)
    frame = {"type": "error", "code": code, "message": "Rejected"}
    if scoped:
        frame["subscriptionId"] = registration["subscriptionId"]
    socket.send(json.dumps(frame))
    assert errors.get(timeout=2).code == code
    assert sub.closed
    assert cache.exists()


def test_cache_deletion_failure_preserves_original_authentication_error(peer, monkeypatch, caplog):
    log, server = peer

    def fail_delete():
        raise OSError("Cache is read-only")

    monkeypatch.setattr(log.http_client.config, "delete", fail_delete)
    server.auth_response = {
        "type": "error",
        "code": "AUTHENTICATION_FAILED",
        "message": "Token expired",
    }
    with pytest.raises(SubscriptionError) as error:
        log.subscribe(lambda change: None)
    assert error.value.code == "AUTHENTICATION_FAILED"
    assert "Cache is read-only" in caplog.text
