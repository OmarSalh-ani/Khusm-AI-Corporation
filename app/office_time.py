"""Simulated office clock (Africa/Cairo) with real-time and accelerated modes."""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

CAIRO = ZoneInfo("Africa/Cairo")


def cairo_now() -> datetime:
    return datetime.now(CAIRO)


def office_datetime(mode: str, offset_sec: int, speed: float) -> datetime:
    base = cairo_now()
    if mode == "paused":
        return base + timedelta(seconds=int(offset_sec))
    if mode == "accelerated" and speed > 0:
        return base + timedelta(seconds=int(offset_sec))
    if mode == "manual":
        return base.replace(hour=9, minute=0, second=0, microsecond=0) + timedelta(seconds=int(offset_sec))
    return base


def serialize_office_time(row: dict) -> dict:
    mode = (row.get("office_time_mode") or "realtime").strip()
    offset = int(row.get("office_time_offset_sec") or 0)
    speed = float(row.get("office_time_speed") or 1.0)
    dt = office_datetime(mode, offset, speed)
    return {
        "timezone": "Africa/Cairo",
        "mode": mode,
        "offset_sec": offset,
        "speed": speed,
        "iso": dt.isoformat(),
        "display": dt.strftime("%A %d %b %Y, %H:%M"),
        "hour": dt.hour,
        "is_work_hours": 9 <= dt.hour < 17,
    }