"""Keep an ECMWF open-data download from hanging a scheduled job.

The client library sets no read timeout, so a connection that goes silent waits
until the job's own limit cancels it (build run of 2 January 2027, 07:45 UTC:
75 minutes of nothing at 96 % of a file). A stall in the middle of a body is not
retried by the library either. harden() fixes both.
"""

import functools
import time
from pathlib import Path

import requests
from requests.adapters import HTTPAdapter

CONNECT_TIMEOUT = 20  # s
READ_TIMEOUT = 60     # s of silence, not total time: a slow download that keeps moving is left alone
ATTEMPTS = 4
PAUSE = 10            # s between attempts

# What multiurl itself treats as worth another try; an HTTP 404 is not among them.
DROPPED = (requests.exceptions.ConnectionError, requests.exceptions.Timeout,
           requests.exceptions.ChunkedEncodingError)


def _default_timeout(seconds):
    """Give every requests call that names no timeout one.

    Set on the transport, not on the client's session: when the server will not
    send several byte ranges at once, multiurl fetches the later ones with a bare
    requests.get, which no session setting reaches.
    """
    original = getattr(HTTPAdapter.send, "__wrapped__", HTTPAdapter.send)

    @functools.wraps(original)
    def send(self, request, *args, timeout=None, **kwargs):
        if timeout is None:
            timeout = (CONNECT_TIMEOUT, seconds)
        return original(self, request, *args, timeout=timeout, **kwargs)

    HTTPAdapter.send = send


def harden(client, timeout: float = READ_TIMEOUT, pause: float = PAUSE):
    """Return the client with a retrieve() that cannot hang and starts a dropped file again."""
    _default_timeout(timeout)
    retrieve = client.retrieve

    def retrying(*args, **kwargs):
        for attempt in range(1, ATTEMPTS + 1):
            try:
                return retrieve(*args, **kwargs)
            except BaseException as error:
                # The callers skip a file that already exists, so a half-written one must go.
                if kwargs.get("target"):
                    Path(kwargs["target"]).unlink(missing_ok=True)
                if not isinstance(error, DROPPED) or attempt == ATTEMPTS:
                    raise
                print(f"download dropped ({error}), attempt {attempt} of {ATTEMPTS}", flush=True)
                time.sleep(pause)

    client.retrieve = retrying
    return client
