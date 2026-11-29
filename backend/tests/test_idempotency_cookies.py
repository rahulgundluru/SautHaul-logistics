"""Regression: the browser sends an Idempotency-Key on every POST, including login. The idempotency middleware used to rebuild
the response with dict(headers), which kept only the first Set-Cookie: login then set no refresh or CSRF cookie, so every
later change failed with "CSRF token missing or invalid" and the session could not renew after 15 minutes."""
from tests.conftest import EMAILS, PASSWORD
from tests.m4_helpers import m4  # noqa: F401


async def test_login_with_idempotency_key_sets_all_three_cookies(client, world):
    r = await client.post("/api/v1/auth/login", json={"email": EMAILS["admin"], "password": PASSWORD}, headers={"Idempotency-Key": "k-login-1"})
    assert r.status_code == 200
    names = sorted(c.split("=")[0] for c in r.headers.get_list("set-cookie"))
    assert names == ["access_token", "csrf_token", "refresh_token"]


async def test_login_is_never_replayed_from_the_idempotency_cache(client, world):
    first = await client.post("/api/v1/auth/login", json={"email": EMAILS["admin"], "password": PASSWORD}, headers={"Idempotency-Key": "same-key"})
    second = await client.post("/api/v1/auth/login", json={"email": EMAILS["admin"], "password": PASSWORD}, headers={"Idempotency-Key": "same-key"})
    assert "idempotent-replay" not in second.headers and len(second.headers.get_list("set-cookie")) == 3
    assert first.headers.get_list("set-cookie")[2] != second.headers.get_list("set-cookie")[2]  # a fresh CSRF token each time


async def test_browser_style_session_can_change_data_and_refresh(client, world):
    await client.post("/api/v1/auth/login", json={"email": EMAILS["admin"], "password": PASSWORD}, headers={"Idempotency-Key": "k2"})
    csrf = client.cookies.get("csrf_token")
    assert csrf, "csrf cookie must exist after a browser-style login"
    assert (await client.post("/api/v1/auth/refresh", headers={"X-CSRF-Token": csrf})).status_code == 204
    csrf = client.cookies.get("csrf_token")
    r = await client.post("/api/v1/ai/providers", json={"name": "Idem Prov", "kind": "mock"}, headers={"X-CSRF-Token": csrf, "Idempotency-Key": "k3"})
    assert r.status_code == 201
    again = await client.post("/api/v1/ai/providers", json={"name": "Idem Prov", "kind": "mock"}, headers={"X-CSRF-Token": csrf, "Idempotency-Key": "k3"})
    assert again.headers.get("idempotent-replay") == "true" and again.json()["id"] == r.json()["id"]  # real idempotency still works
