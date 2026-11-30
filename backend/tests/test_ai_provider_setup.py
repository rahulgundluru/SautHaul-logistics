"""Dynamic AI providers: the catalogue, one-step setup (provider + key + models), live model discovery and its fallbacks."""
import pytest
from sqlalchemy import select

from app.core.db import async_session_factory
from app.modules.ai import catalog
from app.modules.ai.models import AIModel, AIProvider, AIProviderKey
from tests.conftest import login
from tests.m4_helpers import m4  # noqa: F401

API = "/api/v1/ai"


async def as_admin(client):
    client.cookies.clear()
    client.headers.pop("X-CSRF-Token", None)
    await login(client, "admin")


def fake_discovery(monkeypatch, names=None, error=None):
    async def _d(kind, base_url, api_key):
        if error:
            raise catalog.DiscoveryError(error)
        return list(names or [])

    monkeypatch.setattr(catalog, "discover_models", _d)


async def test_catalog_lists_presets_for_many_vendors(client, world):
    await as_admin(client)
    r = await client.get(f"{API}/provider-catalog")
    assert r.status_code == 200
    slugs = {p["slug"] for p in r.json()}
    assert {"openai", "anthropic", "google", "groq", "mistral", "deepseek", "ollama", "custom"} <= slugs
    groq = next(p for p in r.json() if p["slug"] == "groq")
    assert groq["kind"] == "openai_compatible" and groq["base_url"].startswith("https://")


async def test_setup_creates_provider_key_and_live_models_in_one_call(client, world, monkeypatch):
    await as_admin(client)
    fake_discovery(monkeypatch, names=["llama-a", "llama-b"])
    r = await client.post(f"{API}/providers/setup", json={"vendor": "groq", "api_key": "gsk_test_key_1234"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["provider"]["name"] == "Groq" and body["provider"]["vendor"] == "groq"
    assert body["provider"]["status"] == "enabled" and body["provider"]["key_count"] == 1 and body["provider"]["model_count"] == 2
    assert body["models_source"] == "live" and body["key_added"] is True and body["warning"] is None
    async with async_session_factory() as db:
        key = (await db.execute(select(AIProviderKey))).scalar_one()
        assert key.key_last4 == "1234" and "gsk_test" not in key.encrypted_key  # stored encrypted, never in clear
        assert {m.model_name for m in (await db.execute(select(AIModel))).scalars()} == {"llama-a", "llama-b"}


async def test_setup_falls_back_to_suggested_models_when_discovery_fails(client, world, monkeypatch):
    await as_admin(client)
    fake_discovery(monkeypatch, error="The vendor rejected the API key")
    r = await client.post(f"{API}/providers/setup", json={"vendor": "openai", "api_key": "sk-bad-key-0000"})
    assert r.status_code == 201
    body = r.json()
    assert body["models_source"] == "suggested" and "rejected" in body["warning"]
    assert "gpt-4o-mini" in body["models_added"]


async def test_setup_with_chosen_models_skips_discovery(client, world, monkeypatch):
    await as_admin(client)
    fake_discovery(monkeypatch, error="should not be called")
    r = await client.post(f"{API}/providers/setup", json={"vendor": "mistral", "api_key": "mistral-key-0001", "model_names": ["mistral-small-latest"]})
    assert r.status_code == 201
    assert r.json()["models_source"] == "chosen" and r.json()["models_added"] == ["mistral-small-latest"]


async def test_setup_validation(client, world, monkeypatch):
    await as_admin(client)
    fake_discovery(monkeypatch, names=[])
    assert (await client.post(f"{API}/providers/setup", json={"vendor": "nope", "api_key": "12345678"})).status_code == 422
    assert (await client.post(f"{API}/providers/setup", json={"vendor": "groq"})).status_code == 422            # key required
    assert (await client.post(f"{API}/providers/setup", json={"vendor": "custom", "api_key": "12345678"})).status_code == 422  # url required
    assert (await client.post(f"{API}/providers/setup", json={"vendor": "ollama", "base_url": "ftp://x"})).status_code == 422
    # a local model server needs no key
    ok = await client.post(f"{API}/providers/setup", json={"vendor": "ollama", "base_url": "http://localhost:11434/v1", "name": "My Ollama"})
    assert ok.status_code == 201 and ok.json()["key_added"] is False and ok.json()["warning"]


async def test_setup_rejects_duplicate_names_with_a_clear_message(client, world, monkeypatch):
    await as_admin(client)
    fake_discovery(monkeypatch, names=["m1"])
    assert (await client.post(f"{API}/providers/setup", json={"vendor": "groq", "api_key": "gsk_test_key_1234"})).status_code == 201
    dup = await client.post(f"{API}/providers/setup", json={"vendor": "groq", "api_key": "gsk_test_key_5678"})
    assert dup.status_code == 409 and "already exists" in dup.text
    async with async_session_factory() as db:
        assert len((await db.execute(select(AIProvider))).scalars().all()) == 1  # nothing half-created


async def test_load_models_uses_discovery_then_catalogue_fallback(client, world, monkeypatch):
    await as_admin(client)
    fake_discovery(monkeypatch, names=["a"])
    made = (await client.post(f"{API}/providers/setup", json={"vendor": "anthropic", "api_key": "sk-ant-test-0000", "model_names": ["x"]})).json()
    pid = made["provider"]["id"]
    fake_discovery(monkeypatch, names=["x", "y"])
    assert (await client.post(f"{API}/providers/{pid}/load-models")).json()["added"] == ["y"]
    fake_discovery(monkeypatch, error="no list endpoint")
    again = await client.post(f"{API}/providers/{pid}/load-models")
    assert again.status_code == 200 and "claude-haiku-5-5" in again.json()["added"]  # catalogue suggestions as the fallback


async def test_non_admin_cannot_set_up_providers(client, world):
    client.cookies.clear()
    client.headers.pop("X-CSRF-Token", None)
    await login(client, "carrier_user")
    assert (await client.post(f"{API}/providers/setup", json={"vendor": "groq", "api_key": "gsk_test_key_1234"})).status_code in (401, 403)


@pytest.mark.parametrize("url", ["http://169.254.169.254/latest", "http://169.254.1.1/v1"])
async def test_discovery_refuses_cloud_metadata_addresses(url):
    with pytest.raises(catalog.DiscoveryError):
        await catalog.discover_models("openai_compatible", url, None)


async def test_purge_removes_provider_keys_and_models_but_refuses_when_in_use(client, world, monkeypatch):
    await as_admin(client)
    fake_discovery(monkeypatch, names=["m1", "m2"])
    pid = (await client.post(f"{API}/providers/setup", json={"vendor": "groq", "api_key": "gsk_test_key_1234"})).json()["provider"]["id"]
    assert (await client.delete(f"{API}/providers/{pid}")).json()["status"] == "disabled"       # default: soft disable, still listed
    assert any(p["id"] == pid for p in (await client.get(f"{API}/providers")).json())
    gone = await client.delete(f"{API}/providers/{pid}", params={"purge": "true"})
    assert gone.status_code == 200 and gone.json()["name"] == "Groq"
    assert not any(p["id"] == pid for p in (await client.get(f"{API}/providers")).json())
    async with async_session_factory() as db:
        assert (await db.execute(select(AIProviderKey))).first() is None and (await db.execute(select(AIModel))).first() is None
    assert (await client.delete(f"{API}/providers/{pid}", params={"purge": "true"})).status_code == 404


async def test_default_model_is_picked_automatically_and_can_be_changed(client, world, monkeypatch):
    await as_admin(client)
    fake_discovery(monkeypatch, names=["text-embedding-3-large", "whisper-1", "gpt-4o", "gpt-4o-mini", "tts-1"])
    made = (await client.post(f"{API}/providers/setup", json={"vendor": "openai", "api_key": "sk-test-key-0001"})).json()["provider"]
    assert made["default_model_name"] == "gpt-4o-mini"                      # the catalogue's recommended model, not embeddings/speech
    models = (await client.get(f"{API}/models", params={"provider_id": made["id"]})).json()
    gpt4o = next(m for m in models if m["model_name"] == "gpt-4o")
    emb = next(m for m in models if m["model_name"] == "text-embedding-3-large")
    swapped = await client.patch(f"{API}/providers/{made['id']}", json={"default_model_id": gpt4o["id"]})
    assert swapped.status_code == 200 and swapped.json()["default_model_name"] == "gpt-4o"
    await client.patch(f"{API}/models/{emb['id']}", json={"status": "disabled"})
    assert (await client.patch(f"{API}/providers/{made['id']}", json={"default_model_id": emb["id"]})).status_code == 422   # disabled model
    other = (await client.post(f"{API}/providers", json={"name": "Other", "kind": "mock"})).json()["id"]
    await client.post(f"{API}/providers/{other}/load-models")
    foreign = (await client.get(f"{API}/models", params={"provider_id": other})).json()[0]["id"]
    assert (await client.patch(f"{API}/providers/{made['id']}", json={"default_model_id": foreign})).status_code == 422     # another provider's


async def test_connection_test_uses_default_model_and_works_before_enabling(client, world):
    await as_admin(client)
    pid = (await client.post(f"{API}/providers", json={"name": "Mock T", "kind": "mock"})).json()["id"]
    empty = (await client.post(f"{API}/providers/{pid}/test")).json()
    assert empty["ok"] is False and "model" in empty["error"].lower()
    await client.post(f"{API}/providers/{pid}/load-models")
    prov = next(p for p in (await client.get(f"{API}/providers")).json() if p["id"] == pid)
    assert prov["status"] == "disabled" and prov["default_model_name"]       # a default exists even though the provider is not enabled yet
    ok = (await client.post(f"{API}/providers/{pid}/test")).json()
    assert ok["ok"] is True and ok["model"] == prov["default_model_name"]
    models = (await client.get(f"{API}/models", params={"provider_id": pid})).json()
    other = next(m for m in models if m["id"] != prov["default_model_id"])
    pinned = (await client.post(f"{API}/providers/{pid}/test", json={"model_id": other["id"]})).json()
    assert pinned["model"] == other["model_name"]


def test_pick_default_prefers_recommended_then_fast_general_models():
    assert catalog.pick_default(["a-embed", "big-model", "tiny-mini"], None) == "tiny-mini"
    assert catalog.pick_default(["x", "y"], ["y"]) == "y"
    assert catalog.pick_default(["text-embedding-3", "whisper-1"], None) in {"text-embedding-3", "whisper-1"}  # nothing better: still returns one
    assert catalog.pick_default([], ["y"]) is None
