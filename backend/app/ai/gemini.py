"""Explicit opt-in to a fixed Google endpoint. No automatic discovery or retries."""

import asyncio
import os
import re
from pathlib import Path

import httpx2

MODEL = "gemini-3.1-flash-lite"
URL = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}"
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
        timeout=85,
        event_hooks={"request": [before_request]} if before_request else {},
    )


async def check():
    async with await client() as connection:
        response = await connection.get(URL, timeout=5)
        metadata = response.raise_for_status().json()
        return "generateContent" in metadata["supportedGenerationMethods"]


async def run(
    before_request, messages: list[dict[str, str]], temperature: float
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
        "generationConfig": {"temperature": temperature, "maxOutputTokens": 2048},
    }
    async with await client(before_request) as connection:
        response = await connection.post(URL + ":generateContent", json=body)
        candidate = response.raise_for_status().json()["candidates"][0]
        if candidate.get("finishReason") != "STOP":
            raise ValueError("incomplete answer")
        return "".join(
            part["text"]
            for part in candidate["content"]["parts"]
            if not part.get("thought")
        )
