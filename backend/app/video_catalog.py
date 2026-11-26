"""Catalog rules mapping textbook concept titles to static educational videos."""

from __future__ import annotations

import re

CONCEPT_VIDEO_RULES: tuple[tuple[str, tuple[re.Pattern[str], ...]], ...] = (
    (
        "/videos/counting-1-5.mp4",
        (
            re.compile(r"\b(count(?:ing)?|numbers?)\b.*\b1\s*(?:-|to)\s*5\b"),
            re.compile(r"\b1\s*(?:-|to)\s*5\b.*\b(count(?:ing)?|numbers?)\b"),
            re.compile(r"\bone\s*(?:-|to)\s*five\b"),
        ),
    ),
    (
        "/videos/counting-6-10.mp4",
        (
            re.compile(r"\b(count(?:ing)?|numbers?)\b.*\b6\s*(?:-|to)\s*10\b"),
            re.compile(r"\b6\s*(?:-|to)\s*10\b.*\b(count(?:ing)?|numbers?)\b"),
            re.compile(r"\bsix\s*(?:-|to)\s*ten\b"),
        ),
    ),
)


def resolve_static_video_url(title: str) -> str | None:
    """Return the static video URL for a matching concept title, or None."""
    normalized = " ".join(title.lower().replace("–", "-").replace("—", "-").split())
    for video_url, patterns in CONCEPT_VIDEO_RULES:
        if any(pattern.search(normalized) for pattern in patterns):
            return video_url
    return None
