"""Real STT with an intentionally stale binding hash; never stores tokens."""

import asyncio
import json
import time
from pathlib import Path

import httpx


async def main():
    root = Path(__file__).resolve().parent
    async with httpx.AsyncClient(
        base_url="http://127.0.0.1:18024", trust_env=False, timeout=180
    ) as api:
        result = await api.post(
            "/api/v1/auth/login",
            json={
                "email": "real-flow@example.com",
                "password": "Real-flow-synthetic-20261124",
            },
        )
        result.raise_for_status()
        api.headers["Authorization"] = "Bearer " + result.json()["access_token"]
        started = time.perf_counter()
        response = await api.post(
            "/api/v1/assistant/questions/voice",
            data={
                "date": "2026-09-01",
                "person_resolution": json.dumps(
                    {
                        "text_sha256": "0" * 64,
                        "bindings": [
                            {"start": 0, "end": 1, "participant": "synthetic_actor"}
                        ],
                    }
                ),
            },
            files={
                "file": (
                    "synthetic.wav",
                    (root / "assets/voice.wav").read_bytes(),
                    "audio/wav",
                )
            },
        )
        report = {
            "status_code": response.status_code,
            "elapsed_s": round(time.perf_counter() - started, 3),
            "kind": "real_stt_intentionally_stale_hash",
            "result": response.json(),
        }
        (root / "checks").mkdir(exist_ok=True)
        (root / "checks/stale-voice.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        assert response.status_code == 422, response.text
        detail = report["result"]["detail"]
        assert (
            detail["code"] == "invalid_person_resolution"
            and detail["reason"] == "text_changed"
        )
        assert detail["fresh_identity"]["groups"]
        print("Real STT stale422 with fresh_identity passed:", report["elapsed_s"], "s")


if __name__ == "__main__":
    asyncio.run(main())
