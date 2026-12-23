"""Session-scoped WebSocket subscriptions for the synchronous SDK.

Delivery resumes after reconnecting, without replaying events missed while offline.
Callbacks run serially per subscription on dedicated workers. Keep callbacks short;
closing from another thread waits for an executing callback to finish.
"""

from __future__ import annotations

import inspect
import json
import logging
import math
import queue
import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal, Self
from urllib.parse import urlsplit, urlunsplit

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, model_validator
from websockets.exceptions import ConnectionClosed, InvalidHandshake
from websockets.sync.client import ClientConnection, connect

logger = logging.getLogger(__name__)
_callback_context = threading.local()


@dataclass(frozen=True)
class SnippetChange:
    """A snippet change with unmodified server-supplied document fields.

    Attributes:
        id: ID of the changed snippet.
        logbook_id: ID of the logbook captured by the subscription.
        operation: MongoDB operation: insert, update, or replace.
        document: Full document when supplied by the server; otherwise None.
            Includes custom fields without converting them to SDK snippet models.
        updated_fields: Changed field paths and values for an update.
        removed_fields: Field paths removed by an update.
    """

    id: str
    logbook_id: str
    operation: Literal["insert", "update", "replace"]
    document: dict[str, Any] | None = None
    updated_fields: dict[str, Any] = field(default_factory=dict)
    removed_fields: list[str] = field(default_factory=list)


class SubscriptionError(Exception):
    """A server rejection or terminal delivery failure.

    Attributes:
        code: Server error code or SDK failure code, such as BACKPRESSURE.
    """

    def __init__(self, message: str, code: str) -> None:
        """Initialize an error with a readable message and a programmatic code.

        Args:
            message: Description of the failure.
            code: Server or SDK code identifying the failure.
        """
        super().__init__(message)
        self.code = code


class _Frame(BaseModel):
    """Reject unknown fields and coercions in server control frames."""

    model_config = ConfigDict(extra="forbid", strict=True)


class _Authenticated(_Frame):
    """Validate the protocol version in an authentication acknowledgement."""

    type: Literal["authenticated"]
    version: int


class _Joined(_Frame):
    """Identify an acknowledged subscription and its logbook."""

    type: Literal["joined"]
    subscriptionId: str
    logbookId: str


class _Unsubscribed(_Frame):
    """Identify an acknowledged subscription removal."""

    type: Literal["unsubscribed"]
    subscriptionId: str


class _Ping(_Frame):
    """Validate an application-level heartbeat frame."""

    type: Literal["ping"]


class _Error(_Frame):
    """Describe a connection-wide or subscription-scoped server error."""

    type: Literal["error"]
    code: str
    message: str
    subscriptionId: str | None = None


class _Update(BaseModel):
    """Validate changed and removed fields while retaining extra metadata."""

    model_config = ConfigDict(strict=True, extra="allow")
    updatedFields: dict[str, Any]
    removedFields: list[str]


class _DocumentKey(BaseModel):
    """Read the snippet ID from the wire-level _id field."""

    model_config = ConfigDict(strict=True, extra="allow")
    id: str = Field(alias="_id")


class _Event(BaseModel):
    """Validate MongoDB change payloads while retaining extra metadata."""

    model_config = ConfigDict(strict=True, extra="allow")
    documentKey: _DocumentKey
    operationType: Literal["insert", "update", "replace"]
    fullDocument: dict[str, Any] | None = None
    updateDescription: _Update | None = None

    @model_validator(mode="after")
    def validate_change(self) -> Self:
        """Check the fields required for the event's operation.

        Returns:
            This validated event.

        Raises:
            ValueError: An update lacks its description, an insertion or replacement
                lacks its document, or a supplied document lacks a string _id.
        """
        if self.operationType == "update" and self.updateDescription is None:
            raise ValueError("An update requires updateDescription")
        if self.operationType != "update" and self.fullDocument is None:
            raise ValueError("An insertion or replacement requires fullDocument")
        if self.fullDocument is not None and not isinstance(self.fullDocument.get("_id"), str):
            raise ValueError("fullDocument requires a string _id")
        return self


class _Notification(_Frame):
    """Associate a validated snippet change with its subscription ID."""

    type: Literal["notification"]
    subscriptionId: str
    event: _Event


_SERVER_FRAME = TypeAdapter(
    Annotated[
        _Authenticated | _Joined | _Unsubscribed | _Ping | _Error | _Notification,
        Field(discriminator="type"),
    ]
)


def _timeout(value: float) -> float:
    """Validate a registration timeout.

    Args:
        value: Timeout in seconds.

    Returns:
        The positive, finite timeout supplied by the caller.

    Raises:
        TypeError: The value is not a number or is a boolean.
        ValueError: The value is nonpositive or not finite.
    """
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError("timeout must be a number")
    if not math.isfinite(value) or value <= 0:
        raise ValueError("timeout must be positive and finite")
    return value


def _tag_conditions(tags: list[str] | None) -> list[dict]:
    """Encode the SDK's any-of filter as a WebSocket v2 condition."""
    return [{"mode": "any", "tags": tags}] if tags else []


def _filters(values: Sequence[str] | None) -> list[str] | None:
    """Validate and copy an optional sequence of filter values.

    Args:
        values: Filter strings, or None to leave the filter unspecified.

    Returns:
        A new list of filter strings, or None if no sequence was supplied.

    Raises:
        TypeError: The value is not a sequence of strings, or is itself a string
            or bytes object.
    """
    if values is None:
        return None
    if (
        not isinstance(values, Sequence)
        or isinstance(values, (str, bytes))
        or not all(isinstance(v, str) for v in values)
    ):
        raise TypeError("filters must be sequences of strings")
    return list(values)


def _callback(value: Callable | None, required: bool = False) -> None:
    """Validate an optional synchronous callback.

    Args:
        value: Callback to validate, or None when no callback is supplied.
        required: Whether an absent callback is an error.

    Raises:
        TypeError: A required callback is absent, the value is not callable, or
            the callback is an asynchronous function.
    """
    if (value is None and required) or (value is not None and not callable(value)):
        raise TypeError("callback must be callable")
    if inspect.iscoroutinefunction(value):
        raise TypeError("callbacks must be synchronous")


class Subscription:
    """An independent registration on a client's shared connection.

    Obtain a handle from SciLog.subscribe(). Use it as a context manager or call
    close() to release the registration. Filter changes wait for acknowledgement
    and discard queued events from the superseded registration. Callbacks run
    serially on this subscription's worker.
    """

    def __init__(
        self,
        manager: _Connection,
        logbook_id: str,
        callback: Callable[[SnippetChange], None],
        tags: list[str] | None,
        snippet_types: list[str] | None,
        on_error: Callable[[Exception], None] | None,
        on_reconnect: Callable[[], None] | None,
    ) -> None:
        """Prepare a subscription without starting its worker or registration.

        Args:
            manager: Connection that owns the registration and its state lock.
            logbook_id: Logbook to observe, fixed for the lifetime of this handle.
            callback: Synchronous callback receiving each snippet change.
            tags: Matching tags; None or an empty list imposes no tag restriction.
            snippet_types: Matching snippet types; None or an empty list imposes
                no type restriction.
            on_error: Synchronous error handler, or None to log errors.
            on_reconnect: Synchronous callback invoked after a previously active
                registration is restored, or None for no callback.
        """
        self._manager = manager
        self._logbook_id = logbook_id
        self._callback = callback
        self._on_error = on_error
        self._on_reconnect = on_reconnect
        self._filter = {"tagConditions": _tag_conditions(tags), "snippetType": snippet_types or []}
        self._closed = False
        self._error: Exception | None = None
        self._revision = 0
        self._ack = -1
        self._wire_id: str | None = None
        self._was_ready = False
        self._reconnecting = False
        self._deliveries: queue.Queue[tuple[int, Callable, tuple[object, ...]]] = queue.Queue(
            maxsize=128
        )
        self._worker = threading.Thread(target=self._dispatch, name="scilog-callback", daemon=True)

    @property
    def closed(self) -> bool:
        """Whether the subscription has closed or failed permanently."""
        with self._manager._condition:
            return self._closed

    def update_filters(
        self,
        *,
        tags: Sequence[str] | None = None,
        snippet_types: Sequence[str] | None = None,
        timeout: float = 30.0,
    ) -> None:
        """Replace filters and wait for the new registration to be acknowledged.

        Discard queued deliveries from the previous registration. An executing
        callback may finish. A timeout or interrupted wait closes this handle.

        Args:
            tags: Replacement tag filter. None retains the existing filter; an
                empty sequence removes the restriction.
            snippet_types: Replacement snippet-type filter. None retains the
                existing filter; an empty sequence removes the restriction.
            timeout: Positive, finite acknowledgement timeout in seconds.

        Raises:
            TypeError: A filter is not a sequence of strings or timeout is not a
                number.
            ValueError: Timeout is nonpositive or not finite.
            RuntimeError: The subscription is already closed.
            SubscriptionError: The subscription has failed or the server rejects
                its registration.
            TimeoutError: The new registration is not acknowledged in time.
        """
        timeout = _timeout(timeout)
        tags, snippet_types = _filters(tags), _filters(snippet_types)
        with self._manager._condition:
            self._check_open()
            if tags is not None:
                self._filter["tagConditions"] = _tag_conditions(tags)
            if snippet_types is not None:
                self._filter["snippetType"] = snippet_types
            self._revision += 1
            self._discard_pending()
            revision = self._revision
            self._manager._invalidate(self)
            self._manager._dirty.add(self)
            self._manager._condition.notify_all()
            self._manager._wait(self, revision, timeout)

    def close(self) -> None:
        """Stop delivery and release this registration; safe to call repeatedly.

        Discard queued callbacks. Wait for an executing callback to finish unless
        called from an SDK callback worker, where joining workers could deadlock.
        Other subscriptions on the shared connection remain active.
        """
        with self._manager._condition:
            self._manager._remove(self)
        if not getattr(_callback_context, "active", False):
            self._worker.join()

    def __enter__(self) -> Subscription:
        """Return this handle for use in a context manager.

        Returns:
            This subscription.
        """
        return self

    def __exit__(self, *_: object) -> None:
        """Close the subscription when leaving its context.

        Args:
            *_: Exception details supplied by the context manager, unused.

        Exceptions from the context body are not suppressed.
        """
        self.close()

    def _check_open(self) -> None:
        """Raise if this handle is closed or has failed.

        Raises:
            SubscriptionError: A terminal subscription failure was recorded.
            RuntimeError: The handle was closed without a terminal failure.
        """
        if self._error is not None:
            raise self._error
        if self._closed:
            raise RuntimeError("Subscription is closed")

    def _enqueue(self, callback: Callable, *args: object) -> None:
        """Queue a callback while the manager's state lock is held.

        A full queue fails this subscription with BACKPRESSURE instead of blocking
        socket processing or silently dropping deliveries.

        Args:
            callback: Synchronous callable to execute on this subscription's worker.
            *args: Positional arguments to pass to the callback.
        """
        try:
            self._deliveries.put_nowait((self._revision, callback, args))
        except queue.Full:
            self._manager._remove(
                self, SubscriptionError("Subscription callback queue is full", "BACKPRESSURE")
            )

    def _discard_pending(self) -> None:
        """Discard queued callbacks while the manager's state lock is held.

        An executing callback is unaffected.
        """
        while True:
            try:
                self._deliveries.get_nowait()
            except queue.Empty:
                return

    def _report(self, error: Exception) -> None:
        """Report an error through the error callback or logger.

        Args:
            error: Failure to report. Exceptions raised by the error callback are
                logged rather than propagated.
        """
        if self._on_error is None:
            logger.error("SciLog subscription: %s", error)
        else:
            try:
                self._invoke(self._on_error, error)
            except Exception:
                logger.exception("SciLog on_error callback failed")

    @staticmethod
    def _invoke(callback: Callable, *args: object) -> None:
        """Invoke a synchronous callback and reject an awaitable result.

        Args:
            callback: Callable to invoke.
            *args: Positional arguments to pass to the callable.

        Raises:
            TypeError: The callback returns an awaitable. Other callback exceptions
                propagate to the caller.
        """
        result = callback(*args)
        if inspect.isawaitable(result):
            if inspect.iscoroutine(result):
                result.close()
            raise TypeError("callbacks must be synchronous")

    def _dispatch(self) -> None:
        """Deliver current queued callbacks serially until this handle closes.

        Report callback exceptions without stopping delivery. On exit, report any
        terminal subscription error and unregister the worker from the manager.
        """
        _callback_context.active = True
        try:
            while True:
                with self._manager._condition:
                    if self._closed:
                        error = self._error
                        break
                try:
                    revision, callback, args = self._deliveries.get(timeout=0.1)
                except queue.Empty:
                    continue
                with self._manager._condition:
                    if self._closed or revision != self._revision:
                        continue
                try:
                    self._invoke(callback, *args)
                except Exception as exc:
                    self._report(exc)
            if error is not None:
                self._report(error)
        finally:
            _callback_context.active = False
            with self._manager._condition:
                self._manager._workers.discard(self._worker)


class _Connection:
    """Own shared socket I/O, registration state, and worker cleanup.

    One reader thread handles the socket. Callbacks run on separate workers so
    slow subscriptions cannot block heartbeat processing or other subscribers.
    """

    _RETRY_DELAY = 1.0
    _HEARTBEAT_TIMEOUT = 30.0

    def __init__(
        self,
        address: str,
        token: str,
        verify: bool = True,
        *,
        on_authentication_failed: Callable[[], None] | None = None,
    ) -> None:
        """Prepare a connection without opening a socket or starting a thread.

        Args:
            address: HTTP or HTTPS API base URL, including its path.
            token: Authentication token without a Bearer prefix.
            verify: Whether to verify the server certificate for secure sockets.
            on_authentication_failed: Invalidate cached credentials before reporting
                a connection-wide AUTHENTICATION_FAILED error.

        Raises:
            ValueError: The address does not use HTTP or HTTPS.
        """
        url = urlsplit(address)
        if url.scheme not in ("http", "https"):
            raise ValueError("SciLog address must use http or https")
        self._url = urlunsplit(
            ("wss" if url.scheme == "https" else "ws", url.netloc, url.path, "", "")
        )
        self.token = token
        self._verify = verify
        self._on_authentication_failed = on_authentication_failed
        self._condition = threading.Condition(threading.RLock())
        self._stop = threading.Event()
        self._subscriptions: set[Subscription] = set()
        self._dirty: set[Subscription] = set()
        self._routes: dict[str, Subscription] = {}
        self._cancellations: set[str] = set()
        self._workers: set[threading.Thread] = set()
        self._socket: ClientConnection | None = None
        self._serial = 0
        self._failure: Exception | None = None
        self._thread = threading.Thread(target=self._run, name="scilog-websocket", daemon=True)

    def subscribe(self, subscription: Subscription, timeout: float) -> Subscription:
        """Register a handle, start its worker, and await acknowledgement.

        Args:
            subscription: New handle owned by this connection.
            timeout: Maximum registration wait in seconds, already validated.

        Returns:
            The registered subscription handle.

        Raises:
            RuntimeError: The client is closed.
            SubscriptionError: The connection or registration has failed.
            TimeoutError: Registration is not acknowledged before the deadline.
        """
        with self._condition:
            if self._failure is not None:
                raise self._failure
            if self._stop.is_set():
                raise RuntimeError("SciLog client is closed")
            self._subscriptions.add(subscription)
            self._dirty.add(subscription)
            self._workers.add(subscription._worker)
            try:
                subscription._worker.start()
                if self._thread.ident is None:
                    self._thread.start()
                self._wait(subscription, 0, timeout)
            except BaseException:
                self._remove(subscription)
                if subscription._worker.ident is None:
                    self._workers.discard(subscription._worker)
                raise
        return subscription

    def _wait(self, subscription: Subscription, revision: int, timeout: float) -> None:
        """Wait for a registration revision while holding the state lock.

        Release the condition lock during the wait. Remove the registration if the
        wait times out or is interrupted.

        Args:
            subscription: Handle whose acknowledgement is awaited.
            revision: Earliest acknowledged revision that satisfies this wait.
            timeout: Maximum wait in seconds.

        Raises:
            RuntimeError: The subscription closes before registration completes.
            SubscriptionError: A terminal subscription failure occurs.
            TimeoutError: Registration is not acknowledged before the deadline.
        """
        deadline = time.monotonic() + timeout
        while subscription._ack < revision:
            subscription._check_open()
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                self._remove(subscription)
                raise TimeoutError("Timed out waiting for WebSocket registration")
            try:
                self._condition.wait(remaining)
            except BaseException:
                self._remove(subscription)
                raise
        subscription._check_open()

    def _invalidate(self, subscription: Subscription) -> None:
        """Stop routing an old registration while the state lock is held.

        Args:
            subscription: Handle whose current wire ID must be removed and queued
                for server-side unsubscription.
        """
        if subscription._wire_id is not None:
            self._routes.pop(subscription._wire_id, None)
            self._cancellations.add(subscription._wire_id)
            subscription._wire_id = None

    def _remove(self, subscription: Subscription, error: Exception | None = None) -> None:
        """Close a registration while the state lock is held.

        Discard queued deliveries, stop routing its wire ID, and wake waiters.
        Repeated removal is harmless.

        Args:
            subscription: Handle to close and remove from active registrations.
            error: Terminal failure to report, or None for normal closure.
        """
        if subscription._closed:
            return
        subscription._closed = True
        subscription._error = error
        subscription._discard_pending()
        self._invalidate(subscription)
        self._subscriptions.discard(subscription)
        self._dirty.discard(subscription)
        self._condition.notify_all()

    def _callback_threads(self) -> set[threading.Thread]:
        """Return a snapshot of the callback workers tracked for cleanup.

        Returns:
            A copy of the worker set, read under the state lock.
        """
        with self._condition:
            return self._workers.copy()

    def close(self) -> None:
        """Close the socket, remove registrations, and stop background workers.

        Safe to call repeatedly. Join the reader and callback workers, except that
        SDK callbacks do not join callback workers to avoid cross-client deadlocks.
        """
        self._stop.set()
        with self._condition:
            for subscription in list(self._subscriptions):
                self._remove(subscription)
            socket = self._socket
            workers = self._workers.copy()
        if socket is not None:
            socket.close()
        if self._thread.ident is not None and threading.current_thread() is not self._thread:
            self._thread.join()
        if not getattr(_callback_context, "active", False):
            for worker in workers:
                worker.join()

    def _fail(self, error: Exception) -> None:
        """Record a terminal failure, close active handles, and stop retries.

        Args:
            error: Failure to expose to registration waiters and error callbacks.
        """
        with self._condition:
            self._failure = error
            for subscription in list(self._subscriptions):
                self._remove(subscription, error)
        self._stop.set()

    def _flush(self, socket: ClientConnection) -> None:
        """Send pending registration changes without holding the state lock.

        Args:
            socket: Authenticated socket that receives unsubscribe and subscribe
                frames prepared under the state lock.

        Raises:
            ConnectionClosed: The socket closes while frames are being sent.
            OSError: Sending a frame fails.
        """
        frames: list[dict[str, Any]] = []
        with self._condition:
            for wire_id in self._cancellations:
                frames.append({"type": "unsubscribe", "subscriptionId": wire_id})
            self._cancellations.clear()
            for subscription in self._dirty:
                self._serial += 1
                wire_id = str(self._serial)
                subscription._wire_id = wire_id
                self._routes[wire_id] = subscription
                frames.append(
                    {
                        "type": "subscribe",
                        "subscriptionId": wire_id,
                        "logbookId": subscription._logbook_id,
                        "config": {"filter": subscription._filter.copy()},
                    }
                )
            self._dirty.clear()
        for frame in frames:
            socket.send(json.dumps(frame))

    def _receive(self, raw: str | bytes) -> None:
        """Validate and dispatch a server frame under the state lock.

        Args:
            raw: JSON payload received from the server.

        Raises:
            SubscriptionError: The payload is invalid, authentication is
                acknowledged unexpectedly, or a connection-wide error occurs.
        """
        try:
            frame = _SERVER_FRAME.validate_json(raw)
        except ValidationError as exc:
            raise SubscriptionError("Invalid WebSocket server message", "INVALID_MESSAGE") from exc
        with self._condition:
            match frame:
                case _Error():
                    self._handle_error(frame)
                case _Joined():
                    self._handle_joined(frame)
                case _Notification():
                    self._handle_notification(frame)
                case _Authenticated():
                    raise SubscriptionError(
                        "Unexpected authentication acknowledgement", "INVALID_MESSAGE"
                    )
                case _Ping() | _Unsubscribed():
                    return

    def _handle_error(self, frame: _Error) -> None:
        """Apply a server error while the state lock is held.

        Args:
            frame: Validated error frame. An absent subscription ID makes the
                error connection-wide. Stale subscription IDs are ignored.

        Raises:
            SubscriptionError: The error applies to the entire connection.
        """
        error = SubscriptionError(frame.message, frame.code)
        if frame.subscriptionId is None:
            raise error
        subscription = self._routes.get(frame.subscriptionId)
        if subscription is not None:
            self._remove(subscription, error)

    def _handle_joined(self, frame: _Joined) -> None:
        """Acknowledge a registration while the state lock is held.

        Wake registration waiters and queue the reconnect callback when restoring
        an established subscription. Ignore acknowledgements for stale IDs.

        Args:
            frame: Validated acknowledgement identifying the registration and
                its logbook.

        Raises:
            SubscriptionError: The acknowledged logbook differs from the
                requested logbook.
        """
        subscription = self._routes.get(frame.subscriptionId)
        if subscription is None:
            return
        if frame.logbookId != subscription._logbook_id:
            raise SubscriptionError("Incorrect logbook acknowledgement", "INVALID_MESSAGE")
        subscription._ack = subscription._revision
        if subscription._reconnecting and subscription._on_reconnect is not None:
            subscription._enqueue(subscription._on_reconnect)
        subscription._was_ready = True
        subscription._reconnecting = False
        self._condition.notify_all()

    def _handle_notification(self, frame: _Notification) -> None:
        """Queue a change while the state lock is held.

        Ignore stale registrations and registrations awaiting acknowledgement.
        Delivery runs on the subscription's callback worker.

        Args:
            frame: Validated notification identifying the registration and
                containing its snippet change event.
        """
        subscription = self._routes.get(frame.subscriptionId)
        if subscription is None or subscription._ack != subscription._revision:
            return
        event = frame.event
        update = event.updateDescription
        change = SnippetChange(
            id=event.documentKey.id,
            logbook_id=subscription._logbook_id,
            operation=event.operationType,
            document=event.fullDocument,
            updated_fields=update.updatedFields if update is not None else {},
            removed_fields=update.removedFields if update is not None else [],
        )
        subscription._enqueue(subscription._callback, change)

    def _session(self, socket: ClientConnection) -> None:
        """Authenticate a socket and process messages until shutdown or failure.

        Args:
            socket: Open socket prepared for this session.

        Raises:
            SubscriptionError: Authentication fails or a server frame violates
                the protocol.
            TimeoutError: Authentication or the server heartbeat times out.
            ConnectionClosed: The peer closes the connection during socket I/O.
            OSError: Socket I/O fails.
        """
        socket.send(json.dumps({"type": "authenticate", "token": self.token, "version": 2}))
        deadline = time.monotonic() + 10
        while not self._stop.is_set():
            if time.monotonic() >= deadline:
                raise TimeoutError("WebSocket authentication timed out")
            try:
                frame = _SERVER_FRAME.validate_json(socket.recv(timeout=0.1))
            except TimeoutError:
                continue
            except ValidationError as exc:
                raise SubscriptionError(
                    "Invalid authentication response", "INVALID_MESSAGE"
                ) from exc
            if isinstance(frame, _Ping):
                continue
            if isinstance(frame, _Error):
                raise SubscriptionError(frame.message, frame.code)
            if not isinstance(frame, _Authenticated) or frame.version != 2:
                raise SubscriptionError("Unsupported WebSocket protocol", "PROTOCOL_MISMATCH")
            break
        last_message = time.monotonic()
        while not self._stop.is_set():
            self._flush(socket)
            try:
                raw = socket.recv(timeout=0.1)
            except TimeoutError:
                if time.monotonic() - last_message >= self._HEARTBEAT_TIMEOUT:
                    raise TimeoutError("WebSocket heartbeat timed out")
                continue
            last_message = time.monotonic()
            self._receive(raw)

    def _connection_options(self) -> dict[str, Any]:
        """Build the socket's timeout, message-size, and TLS settings.

        Returns:
            Connection keyword arguments. TLS verification follows the client's
            certificate setting.
        """
        options: dict[str, Any] = {
            "open_timeout": 5,
            "close_timeout": 1,
            "max_size": 4 * 1024 * 1024,
        }
        if not self._verify and self._url.startswith("wss:"):
            import ssl

            options["ssl"] = ssl._create_unverified_context()
        return options

    def _prepare_session(self, socket: ClientConnection) -> None:
        """Attach a socket and reset registrations under the state lock.

        Args:
            socket: Newly opened socket to expose to shutdown callers and use
                when restoring active subscriptions.
        """
        with self._condition:
            self._socket = socket
            self._routes.clear()
            self._cancellations.clear()
            self._dirty = self._subscriptions.copy()
            for subscription in self._subscriptions:
                subscription._reconnecting = subscription._was_ready
                subscription._wire_id = None
                subscription._ack = -1

    def _run_once(self, options: dict[str, Any]) -> None:
        """Run one connection attempt and release its socket reference on exit.

        Transient network, handshake, and timeout failures allow the caller to
        retry. Protocol, authentication, and message-size rejections are terminal.

        Args:
            options: Keyword arguments for opening the socket.

        Raises:
            SubscriptionError: The peer rejects the connection or the session
                reports a terminal authentication or protocol error.
        """
        try:
            with connect(self._url, **options) as socket:
                self._prepare_session(socket)
                self._session(socket)
        except ConnectionClosed as exc:
            if exc.rcvd is not None and exc.rcvd.code in (1002, 1008, 1009):
                raise SubscriptionError(
                    exc.rcvd.reason or "WebSocket rejected", "CONNECTION_REJECTED"
                ) from exc
        except (OSError, TimeoutError, InvalidHandshake):
            pass
        finally:
            with self._condition:
                self._socket = None

    def _run(self) -> None:
        """Reconnect until stopped and fail subscriptions on terminal errors.

        Run on the reader thread with an interruptible retry delay so shutdown
        can cancel the wait before the next connection attempt.
        """
        try:
            options = self._connection_options()
            while not self._stop.is_set():
                self._run_once(options)
                self._stop.wait(self._RETRY_DELAY)
        except Exception as exc:
            if (
                isinstance(exc, SubscriptionError)
                and exc.code == "AUTHENTICATION_FAILED"
                and self._on_authentication_failed is not None
            ):
                try:
                    self._on_authentication_failed()
                except Exception:
                    logger.warning("Failed to delete rejected token cache", exc_info=True)
            self._fail(exc)
