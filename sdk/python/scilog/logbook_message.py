from __future__ import annotations

import os
import re
import warnings
from html import escape
from typing import TYPE_CHECKING, List, Union

from typeguard import typechecked

from .models import Paragraph
from .scilog import SciLogCore

if TYPE_CHECKING:
    from .scilog import SciLog


class LogbookMessage:
    """Class to assist users in composing logbook messages.

    Examples:
        >>> msg = LogbookMessage()
        >>> msg.add_text("First paragraph").add_file("<path_to_the_file>").add_text("Second paragraph below the file")

    """

    def __init__(self, logbook: SciLog | None = None, **kwargs):
        self._content = Paragraph(**kwargs)
        self._logbook = logbook

    @typechecked
    def add_text(self, msg: str):
        """Escape the text and wrap it in a paragraph.

        For compatibility, messages starting with an HTML tag are treated as HTML.
        Use add_html() for intentional markup, including mixed text and inline tags.

        Args:
            msg (str): Text to add to the logbook message.

        Returns:
            LogbookMessage: The current logbook message.
        """
        if re.match(r"<[a-zA-Z][\w:-]*(?:\s[^<>]*)?/?>", msg):
            return self.add_html(msg)
        return self.add_html(f"<p>{escape(msg, quote=False)}</p>")

    @typechecked
    def add_html(self, msg: str):
        """Append an HTML fragment without wrapping or escaping it.

        Args:
            msg (str): HTML to add to the logbook message.

        Returns:
            LogbookMessage: The current logbook message.
        """
        if self._content.textcontent:
            self._content.textcontent += msg
        else:
            self._content.textcontent = msg
        return self

    @typechecked
    def add_file(
        self, file_path: str, width: str | int | None = None, height: str | int | None = None
    ):
        """Insert a file into the logbook message.

        Args:
            file_path (str): Full path to the file that ought to be added.
            width (str | int | None): Optional width of an image, in % or px, e.g. "50%" or
                "640px". An int is taken as px.
            height (str | int | None): Deprecated and ignored. An image keeps its proportions,
                so its height follows from its width.

        Returns:
            LogbookMessage: The current logbook message.
        """
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"File {file_path} could not be found.")

        if height is not None:
            warnings.warn(
                "add_file(height=...) is deprecated and ignored: an image's height follows from its width.",
                DeprecationWarning,
                stacklevel=2,
            )
        if isinstance(width, int):
            if width <= 0:
                raise ValueError("width must be a positive integer.")
            width = f"{width}px"
        file_info, textcontent = SciLogCore.prepare_file_content(file_path, width=width)
        if self._content.files:
            self._content.files.append(file_info)
        else:
            self._content.files = [file_info]
        self.add_html(textcontent)
        return self

    @typechecked
    def add_tag(self, tag: Union[List[str], str]):
        """Add tags to the logbook message.

        Args:
            tag (List[str] | str): List of tags or a single tag.

        Returns:
            LogbookMessage: The current logbook message.
        """
        if not isinstance(tag, list):
            tag = [tag]
        if self._content.tags:
            self._content.tags.extend(tag)
        else:
            self._content.tags = tag
        return self

    def send(self):
        """Send the logbook message to the SciLog server. The logbook message must be associated with a logbook instance.

        Raises:
            ValueError: If the logbook message is not associated with a logbook instance.
        """
        if not self._logbook:
            raise ValueError(
                "LogbookMessage must be associated with a logbook instance to be sent."
            )
        self._logbook.send_logbook_message(self)
