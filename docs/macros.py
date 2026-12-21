"""Expose the Python SDK's package metadata to Zensical."""

import tomllib
from pathlib import Path


def define_env(env):
    manifest = Path(__file__).parents[1] / "sdk/python/pyproject.toml"
    with manifest.open("rb") as file:
        env.variables["sdk"] = tomllib.load(file)["project"]
