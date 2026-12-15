---
render_macros: true
---

<div id="using-the-python-sdk"></div>

# Post a measurement from Python

Use the **Beamline alignment** test logbook from the [local setup](../Operator/Step_by_Step_Setup_Docker.md).

The Python SDK ({{ sdk.version }}) requires Python `{{ sdk["requires-python"] }}`. CI tests the SDK on Python {{ ci.jobs["test-sdk"].strategy.matrix["python-version"] | join(", ") }}. The SDK is available under the [BSD 3-Clause License](https://github.com/paulscherrerinstitute/scilog/blob/main/sdk/python/LICENSE).

Activate a virtual environment, then install the SDK from the repository root.

```sh
python -m pip install ./sdk/python
```

!!! note "Each run adds a new entry"
    Check the server address and logbook name before running the script. Running it again posts the same measurement a second time.

Enter the local admin email and password from `api/functionalAccounts.json` when prompted.

```python
from scilog import SciLog

log = SciLog(
    "http://localhost:3000/api/v1",
    options={"username": input("SciLog email: "), "auto_save_token": False},
)
books = log.get_logbooks(name="Beamline alignment", deleted={"neq": True})
if len(books) != 1:
    raise SystemExit(f"Expected one active test logbook, found {len(books)}")

log.select_logbook(books[0])
entry = log.new("Scan 42 complete at 100 K. Peak position: 0.18 mm.")
entry.add_tag("alignment")
entry.send()
```

Open **Beamline alignment** in SciLog and look for the scan with the `alignment` tag. If the script reports multiple matches, give the test logbook a unique title and update the query.

To include a plot, place `scan42.png` in your working directory and insert `entry.add_file("scan42.png")` before `entry.send()`.

See the [SDK guide](https://github.com/paulscherrerinstitute/scilog/blob/main/sdk/python/README.md) for authentication options and queries. The [logbook.py example](https://github.com/paulscherrerinstitute/scilog/blob/main/sdk/python/examples/logbook.py) also uploads images and queries entries. Adapt the account and target first. It writes to the first matching logbook.
