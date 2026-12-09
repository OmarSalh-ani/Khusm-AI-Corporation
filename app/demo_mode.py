"""Local demo mode: no Telegram polling, no external LLM/API calls unless explicitly enabled."""
import os


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name, "true" if default else "false").strip().lower()
    return raw not in ("0", "false", "no", "off")


def is_demo_mode() -> bool:
    """Default ON — safe local headquarters preview without credentials."""
    if os.getenv("KHUSM_DEMO_MODE", "").strip():
        return _env_bool("KHUSM_DEMO_MODE", True)
    if os.getenv("DEMO_MODE", "").strip():
        return _env_bool("DEMO_MODE", True)
    return True


def integrations_enabled() -> bool:
    """External integrations (Telegram, LLM providers, webhooks) stay off in demo mode."""
    if is_demo_mode():
        return _env_bool("INTEGRATIONS_ENABLED", False)
    return not os.getenv("INTEGRATIONS_ENABLED", "").strip().lower() in ("0", "false", "no", "off")


def app_config_payload() -> dict:
    return {
        "company_name": os.getenv("KHUSM_COMPANY_NAME", "Khusm AI Corporation"),
        "ceo_name": os.getenv("KHUSM_CEO_NAME", "Elmistro"),
        "demo_mode": is_demo_mode(),
        "integrations_enabled": integrations_enabled(),
        "timezone": os.getenv("KHUSM_TIMEZONE", "Africa/Cairo"),
        "branding": {
            "teal": "#087F70",
            "navy": "#10283F",
            "emerald": "#10B981",
            "warm_white": "#F7F8F5",
        },
    }