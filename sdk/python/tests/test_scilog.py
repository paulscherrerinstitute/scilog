import json
import os
from unittest import mock

import pytest
from requests import HTTPError

from scilog import LogbookMessage, SciLog
from scilog.authmixin import HEADER_JSON
from scilog.models import Filesnippet, Logbook, Paragraph


@pytest.fixture()
def scilog():
    log = SciLog("fake_url")
    log.logbook = Logbook(id="logbook_id_test")
    return log


def test_new_requires_logbook():
    log = SciLog("fake_url")
    with pytest.raises(ValueError, match="No logbook selected"):
        log.new("hello")


def test_new_with_text_sets_content_and_logbook(scilog):
    msg = scilog.new("hello")

    assert isinstance(msg, LogbookMessage)
    assert msg._logbook is scilog
    assert msg._content.textcontent == "<p>hello</p>"


def test_send_logbook_message(scilog):
    log = scilog
    msg = LogbookMessage()
    msg.add_text("some text")

    with mock.patch.object(log.core, "post_snippet") as mock_post_snippet:
        log.send_logbook_message(msg)
        mock_post_snippet.assert_called_with(
            linkType="paragraph", textcontent="<p>some text</p>", snippetType="paragraph"
        )


def test_send_logbook_message_with_file(scilog, tmpdir):
    log = scilog
    test_file = tmpdir.join("test_file.png")
    test_file.write("test content")
    msg = LogbookMessage()
    msg.add_file(str(test_file), width=640)
    msg.add_text("some text")

    with mock.patch.object(log.http_client, "post_request") as post_request:
        post_request.side_effect = [
            {
                "snippetType": "image",
                "id": "file1",
                "accessHash": "hash1",
                "imageDimensions": {"width": 1920, "height": 1080},
            },
            {"snippetType": "paragraph", "id": "para1"},
        ]
        log.send_logbook_message(msg)

    assert post_request.call_count == 2

    file_call = post_request.call_args_list[0]
    snippet_call = post_request.call_args_list[1]

    assert file_call.args[0] == log.http_client.address + "/filesnippet/files"
    assert file_call.kwargs["headers"] == {"Accept": "application/json"}

    assert snippet_call.args[0] == log.http_client.address + "/basesnippets"
    payload = snippet_call.kwargs["payload"]
    assert snippet_call.kwargs["headers"] == HEADER_JSON
    assert payload["linkType"] == "paragraph"
    assert payload["snippetType"] == "paragraph"
    assert "figure" in payload["textcontent"]
    assert 'style="width:640px;"' in payload["textcontent"]
    assert 'width="1920" height="1080"' in payload["textcontent"]
    assert "imageDimensions" not in payload["files"][0]
    assert payload["files"][0]["fileId"] == "file1"
    assert payload["files"][0]["accessHash"] == "hash1"
    assert "style" not in payload["files"][0]
    assert "filepath" not in payload["files"][0]


def test_upload_dimensions_only_update_the_matching_image(scilog):
    html = '<figure style="width:50%;"><img src="" title="b"></figure><img src="" title="a">'
    payload = {
        "textcontent": html,
        "files": [{"fileHash": key, "filepath": key + ".png"} for key in ("a", "b")],
    }
    with mock.patch.object(scilog.core, "_post_filesnippet") as upload:
        upload.side_effect = [
            Filesnippet(id="old-api"),
            Filesnippet(id="new-api", imageDimensions={"width": 12, "height": 34}),
        ]
        result = scilog.core.upload_files(payload)
    assert result["textcontent"] == html.replace('title="b"', 'title="b" width="12" height="34"')


def test_post_snippet(scilog):
    log = scilog
    with mock.patch.object(log.http_client, "post_request") as post_request:
        log.core.post_snippet(textcontent="test")
        post_request.assert_called_with(
            log.http_client.address + "/basesnippets",
            payload={"parentId": "logbook_id_test", "textcontent": "test"},
            headers={"Content-type": "application/json", "Accept": "application/json"},
        )


def test_post_location(scilog):
    log = scilog
    with mock.patch.object(log.http_client, "post_request") as post_request:
        log.core.post_location(name="loc")
        post_request.assert_called_with(
            log.http_client.address + "/basesnippets",
            payload={"parentId": "logbook_id_test", "name": "loc"},
            headers={"Content-type": "application/json", "Accept": "application/json"},
        )


def test_send_logbook_message_data(scilog):
    log = scilog

    msg = LogbookMessage()
    msg.add_text("some text")

    with mock.patch.object(log.http_client, "post_request") as post_request:
        log.send_logbook_message(msg)
        post_request.assert_called_with(
            log.core.http_client.address + "/basesnippets",
            payload={
                "snippetType": "paragraph",
                "parentId": "logbook_id_test",
                "textcontent": "<p>some text</p>",
                "linkType": "paragraph",
            },
            headers={"Content-type": "application/json", "Accept": "application/json"},
        )


def test_send_message_data(scilog):
    log = scilog
    with mock.patch.object(log.http_client, "post_request") as post_request:
        log.send_message("some text")
        post_request.assert_called_with(
            log.core.http_client.address + "/basesnippets",
            payload={
                "snippetType": "paragraph",
                "parentId": "logbook_id_test",
                "textcontent": "<p>some text</p>",
                "linkType": "paragraph",
            },
            headers={"Content-type": "application/json", "Accept": "application/json"},
        )


@pytest.mark.parametrize("filepath,fsnippet", [("./test_file.png", None)])
def test_prepare_file_content_image(scilog, filepath, fsnippet):
    log = scilog
    info, textcontent = log.core.prepare_file_content(filepath, fsnippet)
    assert isinstance(info["fileHash"], str)
    assert len(info["fileHash"]) > 5
    assert info["filepath"] == filepath
    assert info["fileExtension"] == "image/png"
    assert info["fileId"] is None
    assert "style" not in info

    assert textcontent == f'<figure class="image"><img src="" title="{info["fileHash"]}"></figure>'


@pytest.mark.parametrize("width", ["640px", "50%", "82.25%"])
def test_prepare_file_content_image_with_width(scilog, width):
    log = scilog
    info, textcontent = log.core.prepare_file_content("./test_file.png", width=width)

    assert "style" not in info
    assert (
        textcontent
        == f'<figure class="image image_resized" style="width:{width};"><img src="" title="{info["fileHash"]}"></figure>'
    )


@pytest.mark.parametrize("width", ["640", "50 %", "50%;color:red", "-5px", "wide"])
def test_prepare_file_content_image_rejects_invalid_width(scilog, width):
    log = scilog
    with pytest.raises(ValueError):
        log.core.prepare_file_content("./test_file.png", width=width)


@pytest.mark.parametrize(
    "width,expected_width",
    [
        ("640px", "640px"),
        (640, "640px"),
        ("50%", "50%"),
    ],
)
def test_logbook_message_add_file_stores_width(tmpdir, width, expected_width):
    test_file = tmpdir.join("test_file.png")
    test_file.write("test content")

    msg = LogbookMessage()
    msg.add_file(str(test_file), width=width)

    assert msg._content.files is not None
    assert msg._content.files[0]["filepath"] == str(test_file)
    assert "style" not in msg._content.files[0]
    assert (
        f'<figure class="image image_resized" style="width:{expected_width};"><img src="" title="'
        in msg._content.textcontent
    )


def test_logbook_message_add_file_without_width(tmpdir):
    test_file = tmpdir.join("test_file.png")
    test_file.write("test content")

    msg = LogbookMessage()
    msg.add_file(str(test_file))

    assert '<figure class="image"><img src="" title="' in msg._content.textcontent


def test_logbook_message_add_file_warns_about_height(tmpdir):
    test_file = tmpdir.join("test_file.png")
    test_file.write("test content")

    msg = LogbookMessage()
    with pytest.warns(DeprecationWarning, match="height"):
        msg.add_file(str(test_file), width="50%", height=480)

    assert 'style="width:50%;"' in msg._content.textcontent
    assert "height" not in msg._content.textcontent
    assert "style" not in msg._content.files[0]


@pytest.mark.parametrize("filepath,fsnippet", [("./test_file.pdf", None)])
def test_prepare_file_content_file(scilog, filepath, fsnippet):
    log = scilog
    info, textcontent = log.core.prepare_file_content(filepath, fsnippet)
    assert isinstance(info["fileHash"], str)
    assert len(info["fileHash"]) > 5
    assert info["filepath"] == filepath
    assert info["fileExtension"] == "file/pdf"
    assert info["fileId"] is None

    assert (
        textcontent
        == f'<p><a class="fileLink" target="_blank" href="file:{info["fileHash"]}">{os.path.basename(filepath)}</a></p>'
    )


def test_patch_snippet_updates_and_calls_http(scilog):
    log = scilog
    snippet = Paragraph(
        id="snippet_id",
        parentId="logbook_id_test",
        textcontent="updated",
        createdAt="2024-01-01",
        createdBy="user",
        updatedAt="2024-01-02",
        updatedBy="user",
    )
    before = snippet.model_dump()
    response = {
        "snippetType": "paragraph",
        "id": "snippet_id",
        "textcontent": "updated",
        "updatedAt": "2025-01-01",
        "updatedBy": "server-user",
    }
    with mock.patch.object(log.http_client, "patch_request", return_value={}) as patch_request:
        with mock.patch.object(
            log.http_client, "get_request", return_value=response
        ) as get_request:
            result = log.core.patch_snippet(snippet)

    assert isinstance(result, Paragraph)
    assert result.id == "snippet_id"
    assert result.updatedAt == "2025-01-01"
    assert result.updatedBy == "server-user"
    assert snippet.model_dump() == before
    url = log.http_client.address + "/basesnippets/snippet_id"
    get_request.assert_called_once_with(url, headers=HEADER_JSON)
    patch_request.assert_called_once()
    assert patch_request.call_args.args == (url,)
    payload = patch_request.call_args.kwargs["payload"]
    assert patch_request.call_args.kwargs["headers"] == HEADER_JSON
    assert payload["snippetType"] == "paragraph"
    assert payload["parentId"] == "logbook_id_test"
    assert payload["textcontent"] == "updated"
    for field in ("id", "createdAt", "createdBy", "updatedAt", "updatedBy", "expiresAt"):
        assert field not in payload


def test_patch_snippet_failure_preserves_input_and_does_not_fetch(scilog):
    snippet = Paragraph(id="snippet_id", textcontent="changed", createdBy="user")
    before = snippet.model_dump()
    with mock.patch.object(scilog.http_client, "patch_request", side_effect=HTTPError("denied")):
        with mock.patch.object(scilog.http_client, "get_request") as get_request:
            with pytest.raises(HTTPError, match="denied"):
                scilog.core.patch_snippet(snippet)
    assert snippet.model_dump() == before
    get_request.assert_not_called()


def test_patch_snippet_requires_id(scilog):
    with mock.patch.object(scilog.http_client, "patch_request") as patch_request:
        with pytest.raises(ValueError, match="id"):
            scilog.core.patch_snippet(Paragraph(textcontent="unsaved"))
    patch_request.assert_not_called()


def test_append_files_to_snippet_calls_patch(scilog):
    log = scilog
    snippet = Paragraph(textcontent="start")
    fsnippet = Filesnippet(
        id="file1", accessHash="hash1", imageDimensions={"width": 80, "height": 120}
    )

    def check_patch(payload):
        assert isinstance(payload.files, list)
        assert payload.files[0]["fileId"] == "file1"
        assert payload.files[0]["accessHash"] == "hash1"
        assert 'width="80" height="120"' in payload.textcontent
        assert "filepath" not in payload.files[0]
        return payload

    with mock.patch.object(log.core, "post_file", return_value=fsnippet) as post_file:
        with mock.patch.object(log.core, "patch_snippet", side_effect=check_patch) as patch_snippet:
            result = log.core.append_files_to_snippet(snippet, ["/tmp/test.png"])

    assert result is snippet
    post_file.assert_called_once_with("/tmp/test.png")
    patch_snippet.assert_called_once_with(snippet)


def test_get_logbooks_with_kwargs_builds_filter_and_calls_http(scilog):
    log = scilog
    response = [
        {"snippetType": "logbook", "id": "log1", "name": "Log 1"},
        {"snippetType": "logbook", "id": "log2", "name": "Log 2"},
    ]

    with mock.patch.object(log.http_client, "get_request", return_value=response) as get_request:
        result = log.get_logbooks(name="test")

    assert isinstance(result, list)
    assert all(isinstance(item, Logbook) for item in result)

    get_request.assert_called_once()
    (url,) = get_request.call_args.args
    params = get_request.call_args.kwargs["params"]
    headers = get_request.call_args.kwargs["headers"]

    assert url == log.http_client.address + "/logbooks"
    assert headers == HEADER_JSON
    filt = json.loads(params["filter"])
    assert filt == {"where": {"and": [{"name": "test"}]}}


def test_get_logbooks_with_where_calls_http(scilog):
    log = scilog
    response = {"snippetType": "logbook", "id": "log1", "name": "Log 1"}
    where = {"name": "test"}

    with mock.patch.object(log.http_client, "get_request", return_value=response) as get_request:
        result = log.get_logbooks(where=where, limit=2)

    assert isinstance(result, Logbook)

    get_request.assert_called_once()
    (url,) = get_request.call_args.args
    params = get_request.call_args.kwargs["params"]
    headers = get_request.call_args.kwargs["headers"]

    assert url == log.http_client.address + "/logbooks"
    assert headers == HEADER_JSON
    filt = json.loads(params["filter"])
    assert filt == {"where": where, "limit": 2}


def test_get_snippets_with_kwargs_calls_http(scilog):
    log = scilog
    response = {"snippetType": "paragraph", "id": "p1", "textcontent": "text"}

    with mock.patch.object(log.http_client, "get_request", return_value=response) as get_request:
        result = log.get_snippets(textcontent="text")

    assert isinstance(result, Paragraph)

    get_request.assert_called_once()
    (url,) = get_request.call_args.args
    params = get_request.call_args.kwargs["params"]
    headers = get_request.call_args.kwargs["headers"]

    assert url == log.http_client.address + "/basesnippets"
    assert headers == HEADER_JSON
    filt = json.loads(params["filter"])
    assert filt == {"where": {"and": [{"textcontent": "text", "parentId": "logbook_id_test"}]}}


def test_scilog_without_auto_save_does_not_use_config(scilog):
    log = SciLog("fake_url", options={"auto_save_token": False})
    assert log.http_client._auto_save_token is False
    with mock.patch.object(
        log.core.http_client, "_authenticate", return_value="dummy_token"
    ) as mock_authenticate:
        with mock.patch.object(log.core.http_client, "config") as mock_config:
            token = log.http_client.token
        mock_authenticate.assert_called_once()

        # Ensure that the config is neither read from nor written to when auto_save_token is False
        mock_config.__getitem__.assert_not_called()
        mock_config.__setitem__.assert_not_called()
        assert token == "dummy_token"
