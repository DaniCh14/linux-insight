"""Explicit opt-in to a fixed Google endpoint. No automatic discovery."""

import asyncio
import json
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path

import httpx2

from app.ai.errors import OutputLimit

BASE_LEVELS = ("MINIMAL", "LOW", "MEDIUM", "HIGH")
LEVELS = {
    "gemini-3.1-flash-lite": BASE_LEVELS,
    "gemini-helium": (*BASE_LEVELS, "XHIGH"),
}
MODELS = tuple(LEVELS)
URL = "https://generativelanguage.googleapis.com/v1beta/models"
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


def api_key() -> str:
    value = os.getenv("GEMINI_API_KEY")
    if value is None:
        try:
            for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
                name, separator, raw = line.partition("=")
                if separator and name.strip() == "GEMINI_API_KEY":
                    value = raw.strip().strip("'\"")
        except (OSError, UnicodeError):
            return ""
    return value if value and re.fullmatch(r"[a-zA-Z0-9._-]{1,256}", value) else ""


async def client(before_request=None) -> httpx2.AsyncClient:
    key = await asyncio.to_thread(api_key)
    if not key:
        raise ValueError("Missing Gemini credential")
    return httpx2.AsyncClient(
        headers={"x-goog-api-key": key},
        trust_env=False,
        follow_redirects=False,
        timeout=httpx2.Timeout(85, read=None),
        event_hooks={"request": [before_request]} if before_request else {},
    )


async def check(model: str):
    async with await client() as connection:
        response = await connection.get(f"{URL}/{model}", timeout=5)
        metadata = response.raise_for_status().json()
        return "generateContent" in metadata["supportedGenerationMethods"]


@asynccontextmanager
async def generation_response(connection, url, **kwargs):
    # Retry only at the HTTP boundary, before consuming any model output.
    delays = (1, 2)
    for attempt in range(len(delays) + 1):
        if attempt:
            await asyncio.sleep(delays[attempt - 1])
        async with connection.stream("POST", url, **kwargs) as response:
            if response.status_code == 503 and attempt < len(delays):
                continue
            response.raise_for_status()
            yield response
            return


async def run(
    before_request,
    messages: list[dict[str, str]],
    temperature: float,
    model: str,
    emit=None,
    reasoning: str = "MINIMAL",
) -> str:
    body = {
        "systemInstruction": {"parts": [{"text": messages[0]["content"]}]},
        "contents": [
            {
                "role": "model" if item["role"] == "assistant" else "user",
                "parts": [{"text": item["content"]}],
            }
            for item in messages[1:]
        ],
        "generationConfig": {
            "temperature": temperature,
            "maxOutputTokens": 2048,
            "thinkingConfig": {"thinkingLevel": reasoning},
        },
    }
    async with await client(before_request) as connection:
        if emit is None:
            async with generation_response(
                connection, f"{URL}/{model}:generateContent", json=body
            ) as response:
                await response.aread()
                candidate = response.json()["candidates"][0]
            if candidate.get("finishReason") == "MAX_TOKENS":
                raise OutputLimit
            if candidate.get("finishReason") != "STOP":
                raise ValueError("incomplete answer")
            return visible_text(candidate)

        async with generation_response(
            connection,
            f"{URL}/{model}:streamGenerateContent",
            params={"alt": "sse"},
            headers={"Accept": "text/event-stream", "Accept-Encoding": "identity"},
            json=body,
        ) as response:
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                event = json.loads(line[5:])
                if "error" in event or event.get("promptFeedback", {}).get(
                    "blockReason"
                ):
                    raise ValueError("generation rejected")
                if not event.get("candidates") and "usageMetadata" in event:
                    continue
                candidate = event["candidates"][0]
                reason = candidate.get("finishReason")
                if reason == "MAX_TOKENS":
                    await emit(visible_text(candidate))
                    raise OutputLimit
                if reason and reason != "STOP":
                    raise ValueError("incomplete answer")
                await emit(visible_text(candidate))
                if reason == "STOP":
                    return ""
            raise ValueError("missing final event")


def visible_text(candidate: dict) -> str:
    return "".join(
        part["text"]
        for part in candidate.get("content", {}).get("parts", [])
        if not part.get("thought") and "text" in part
    )
