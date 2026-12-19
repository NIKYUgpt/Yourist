"""Скользящее окно для одного процесса API. Все проверки выполняются без await."""

import hashlib
import math
import time
from collections import OrderedDict, deque
from collections.abc import Callable
from ipaddress import ip_address

from fastapi import HTTPException, Request

from app.core.config import Settings

MAX_KEYS = 50_000


def reject(delay: float) -> None:
    raise HTTPException(
        429,
        "Слишком много запросов. Повторите позже.",
        headers={"Retry-After": str(max(1, math.ceil(delay)))},
    )


class RateLimiter:
    def __init__(self, settings: Settings, clock: Callable[[], float] = time.monotonic):
        self.settings = settings
        self.clock = clock
        self.buckets: OrderedDict[str, deque[float]] = OrderedDict()

    def check(self, *limits: tuple[str, int]) -> None:
        now = self.clock()
        window = self.settings.rate_window_seconds
        cutoff = now - window
        # Очереди упорядочены по последнему учтённому обращению.
        while self.buckets and next(iter(self.buckets.values()))[-1] <= cutoff:
            self.buckets.popitem(last=False)
        wait = 0.0
        new_keys = 0
        for key, limit in limits:
            bucket = self.buckets.get(key)
            if bucket is None:
                new_keys += 1
                continue
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                wait = max(wait, bucket[0] + window - now)
        if wait > 0:
            reject(wait)
        if len(self.buckets) + new_keys > MAX_KEYS:
            reject(window)
        for key, _ in limits:
            self.buckets.setdefault(key, deque()).append(now)
            self.buckets.move_to_end(key)

    def auth(self, request: Request, email: str, *, register: bool) -> None:
        # Только ASGI client. Заголовки может разобрать Uvicorn для доверенного peer.
        try:
            ip = str(ip_address(request.client.host)) if request.client else "unknown"
        except ValueError:
            ip = "unknown"
        digest = hashlib.sha256(email.lower().encode()).hexdigest()
        cfg = self.settings
        action = "register" if register else "login"
        self.check(
            (f"{action}:ip:{ip}", cfg.rate_register_ip if register else cfg.rate_login_ip),
            (
                f"{action}:email:{digest}",
                cfg.rate_register_email if register else cfg.rate_login_email,
            ),
        )
