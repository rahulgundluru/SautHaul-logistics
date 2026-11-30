"""Provider catalogue: presets that make adding an AI vendor a few clicks, plus live model discovery.

A preset is data, not code. It fills in the protocol family (`kind`), the base URL and a few suggested models; anything that
speaks the OpenAI protocol can also be added as a "custom" provider with no preset at all. Suggested models are only a
fallback: when a key is supplied the vendor's own model list is fetched, so the list never goes stale.
Admins can add vendors here without touching the router, the schema or the UI.
"""
import ipaddress
from typing import Any
from urllib.parse import urlparse

import httpx

CHAT = ["chat", "json", "multilingual"]
CHAT_TOOLS = ["chat", "tools", "json", "multilingual"]


def _m(name: str, caps: list[str] | None = None) -> dict[str, Any]:
    return {"name": name, "capabilities": caps or CHAT_TOOLS}


PRESETS: list[dict[str, Any]] = [
    {"slug": "openai", "label": "OpenAI", "kind": "openai", "base_url": None, "base_url_required": False, "needs_key": True,
     "key_hint": "sk-...", "docs_url": "https://platform.openai.com/api-keys", "tags": ["cloud", "popular"],
     "description": "GPT models from OpenAI.",
     "models": [_m("gpt-4o-mini"), _m("gpt-4o"), _m("gpt-4.1-mini")]},
    {"slug": "anthropic", "label": "Anthropic", "kind": "anthropic", "base_url": None, "base_url_required": False, "needs_key": True,
     "key_hint": "sk-ant-...", "docs_url": "https://console.anthropic.com/settings/keys", "tags": ["cloud", "popular"],
     "description": "Claude models from Anthropic.",
     "models": [_m("claude-haiku-5-5"), _m("claude-sonnet-5-5"), _m("claude-opus-5-5")]},
    {"slug": "google", "label": "Google Gemini", "kind": "google", "base_url": None, "base_url_required": False, "needs_key": True,
     "key_hint": "AIza...", "docs_url": "https://aistudio.google.com/app/apikey", "tags": ["cloud", "popular"],
     "description": "Gemini models from Google AI Studio.",
     "models": [_m("gemini-2.5-flash"), _m("gemini-2.5-pro")]},
    {"slug": "azure_openai", "label": "Azure OpenAI", "kind": "azure_openai", "base_url": "https://YOUR-RESOURCE.openai.azure.com",
     "base_url_required": True, "needs_key": True, "key_hint": "32-character key", "docs_url": "https://portal.azure.com",
     "tags": ["cloud", "enterprise"], "description": "OpenAI models in your own Azure tenant. Add your deployment names as models.",
     "models": []},
    {"slug": "groq", "label": "Groq", "kind": "openai_compatible", "base_url": "https://api.groq.com/openai/v1", "base_url_required": False,
     "needs_key": True, "key_hint": "gsk_...", "docs_url": "https://console.groq.com/keys", "tags": ["cloud", "fast"],
     "description": "Very fast open models.",
     "models": [_m("llama-3.3-70b-versatile"), _m("llama-3.1-8b-instant")]},
    {"slug": "mistral", "label": "Mistral AI", "kind": "openai_compatible", "base_url": "https://api.mistral.ai/v1", "base_url_required": False,
     "needs_key": True, "key_hint": "API key", "docs_url": "https://console.mistral.ai/api-keys", "tags": ["cloud"],
     "description": "Mistral models, hosted in the EU.",
     "models": [_m("mistral-small-latest"), _m("mistral-large-latest")]},
    {"slug": "deepseek", "label": "DeepSeek", "kind": "openai_compatible", "base_url": "https://api.deepseek.com/v1", "base_url_required": False,
     "needs_key": True, "key_hint": "sk-...", "docs_url": "https://platform.deepseek.com/api_keys", "tags": ["cloud", "low cost"],
     "description": "Low-cost general and reasoning models.",
     "models": [_m("deepseek-chat"), _m("deepseek-reasoner", CHAT)]},
    {"slug": "xai", "label": "xAI Grok", "kind": "openai_compatible", "base_url": "https://api.x.ai/v1", "base_url_required": False,
     "needs_key": True, "key_hint": "xai-...", "docs_url": "https://console.x.ai", "tags": ["cloud"],
     "description": "Grok models from xAI.", "models": [_m("grok-3"), _m("grok-3-mini")]},
    {"slug": "together", "label": "Together AI", "kind": "openai_compatible", "base_url": "https://api.together.xyz/v1",
     "base_url_required": False, "needs_key": True, "key_hint": "API key", "docs_url": "https://api.together.ai/settings/api-keys",
     "tags": ["cloud", "open models"], "description": "Many open-source models behind one key.",
     "models": [_m("meta-llama/Llama-3.3-70B-Instruct-Turbo")]},
    {"slug": "openrouter", "label": "OpenRouter", "kind": "openai_compatible", "base_url": "https://openrouter.ai/api/v1",
     "base_url_required": False, "needs_key": True, "key_hint": "sk-or-...", "docs_url": "https://openrouter.ai/keys",
     "tags": ["cloud", "gateway"], "description": "One key for hundreds of models from many vendors.",
     "models": [_m("openai/gpt-4o-mini")]},
    {"slug": "fireworks", "label": "Fireworks AI", "kind": "openai_compatible", "base_url": "https://api.fireworks.ai/inference/v1",
     "base_url_required": False, "needs_key": True, "key_hint": "fw_...", "docs_url": "https://fireworks.ai/account/api-keys",
     "tags": ["cloud", "open models"], "description": "Fast hosted open models.",
     "models": [_m("accounts/fireworks/models/llama-v3p3-70b-instruct")]},
    {"slug": "perplexity", "label": "Perplexity", "kind": "openai_compatible", "base_url": "https://api.perplexity.ai", "base_url_required": False,
     "needs_key": True, "key_hint": "pplx-...", "docs_url": "https://www.perplexity.ai/settings/api", "tags": ["cloud", "search"],
     "description": "Search-grounded answers.", "models": [_m("sonar", CHAT)]},
    {"slug": "ollama", "label": "Ollama (local)", "kind": "openai_compatible", "base_url": "http://host.docker.internal:11434/v1",
     "base_url_required": True, "needs_key": False, "key_hint": "", "docs_url": "https://ollama.com", "tags": ["self-hosted", "private"],
     "description": "Models running on your own machine. No key and no data leaves your network.", "models": []},
    {"slug": "vllm", "label": "Self-hosted (vLLM / LM Studio)", "kind": "openai_compatible", "base_url": "http://localhost:8000/v1",
     "base_url_required": True, "needs_key": False, "key_hint": "", "docs_url": "https://docs.vllm.ai", "tags": ["self-hosted", "private"],
     "description": "Your own OpenAI-compatible server.", "models": []},
    {"slug": "custom", "label": "Custom (OpenAI-compatible)", "kind": "openai_compatible", "base_url": None, "base_url_required": True,
     "needs_key": True, "key_hint": "API key", "docs_url": None, "tags": ["any vendor"],
     "description": "Any service that speaks the OpenAI protocol. Paste its base URL.", "models": []},
]

BY_SLUG = {p["slug"]: p for p in PRESETS}


def get_preset(slug: str | None) -> dict[str, Any] | None:
    return BY_SLUG.get(slug or "")


_AVOID = ("embed", "whisper", "tts", "audio", "image", "dall", "moderation", "rerank", "guard", "realtime", "transcribe", "speech", "video")
_PREFER = ("flash", "mini", "haiku", "small", "instant", "turbo", "lite", "chat", "8b")


def pick_default(names: list[str], suggested: list[str] | None = None) -> str | None:
    """The best model for everyday text work (chat, classify, translate): the catalogue's recommended model when the vendor
    offers it, otherwise a fast general model, never an embedding, speech or image model."""
    usable = [n for n in names if not any(a in n.lower() for a in _AVOID)] or list(names)
    if not usable:
        return None
    for s in suggested or []:
        if s in usable:
            return s
    return sorted(usable, key=lambda n: -sum(p in n.lower() for p in _PREFER))[0]  # stable: ties keep the vendor's order


class DiscoveryError(Exception):
    pass


def _guard(url: str) -> None:
    """Refuse cloud metadata addresses; everything else (including localhost, for Ollama) is allowed for admins."""
    host = urlparse(url).hostname or ""
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return
    if ip.is_link_local:
        raise DiscoveryError("That address is not allowed")


async def discover_models(kind: str, base_url: str | None, api_key: str | None) -> list[str]:
    """Ask the vendor which models this key can use. Raises DiscoveryError with a readable message."""
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            if kind == "openai":
                if not api_key:
                    raise DiscoveryError("An API key is needed to list models")
                r = await c.get((base_url or "https://api.openai.com/v1").rstrip("/") + "/models", headers={"Authorization": f"Bearer {api_key}"})
                r.raise_for_status()
                return sorted(str(m["id"]) for m in r.json().get("data", []) if m.get("id"))
            if kind == "openai_compatible":
                if not base_url:
                    raise DiscoveryError("A base URL is needed to list models")
                _guard(base_url)
                headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
                r = await c.get(base_url.rstrip("/") + "/models", headers=headers)
                r.raise_for_status()
                return sorted(str(m["id"]) for m in r.json().get("data", []) if m.get("id"))
            if kind == "anthropic":
                if not api_key:
                    raise DiscoveryError("An API key is needed to list models")
                r = await c.get("https://api.anthropic.com/v1/models", headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"})
                r.raise_for_status()
                return [str(m["id"]) for m in r.json().get("data", []) if m.get("id")]
            if kind == "google":
                if not api_key:
                    raise DiscoveryError("An API key is needed to list models")
                r = await c.get("https://generativelanguage.googleapis.com/v1beta/models", params={"key": api_key, "pageSize": 200})
                r.raise_for_status()
                return [str(m["name"]).removeprefix("models/") for m in r.json().get("models", [])
                        if "generateContent" in (m.get("supportedGenerationMethods") or [])]
    except httpx.HTTPStatusError as e:
        code = e.response.status_code
        if code in (401, 403):
            raise DiscoveryError("The vendor rejected the API key") from None
        raise DiscoveryError(f"The vendor answered HTTP {code}") from None
    except (httpx.HTTPError, ValueError):
        raise DiscoveryError("Could not reach the vendor. Check the base URL and your network") from None
    raise DiscoveryError("This provider type does not list its models. Add model names by hand")
