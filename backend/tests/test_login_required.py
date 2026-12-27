"""Every API route except login must refuse a request that has no valid token."""

from __future__ import annotations

import asyncio

import pytest
from fastapi import FastAPI
from fastapi.routing import APIRoute
from httpx import ASGITransport, AsyncClient

from app.api.routes import api_router, auth
from app.core import security
from app.core.security import create_access_token

OPEN_PATHS = {"/api/auth/login"}

app = FastAPI()
app.include_router(api_router)

ROUTES = sorted(
    (method, route.path)
    for route in api_router.routes
    if isinstance(route, APIRoute) and route.path not in OPEN_PATHS
    for method in route.methods
)


def _url(path: str) -> str:
    return path.replace("{junction_id}", "junctionA")


def _request(method: str, path: str, **kwargs):
    async def send():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            return await client.request(method, path, **kwargs)

    return asyncio.run(send())


def test_settings_and_mode_routes_are_covered():
    assert ("PUT", "/api/settings/thresholds/{junction_id}") in ROUTES
    assert ("POST", "/api/rl/mode") in ROUTES


@pytest.mark.parametrize("method,path", ROUTES)
def test_request_without_token_is_refused(method: str, path: str):
    assert _request(method, _url(path), json={}).status_code == 401


@pytest.mark.parametrize("method,path", ROUTES)
def test_request_with_false_token_is_refused(method: str, path: str):
    headers = {"Authorization": "Bearer not.a.token"}
    assert _request(method, _url(path), json={}, headers=headers).status_code == 401


def test_signed_in_user_can_read_settings():
    headers = {"Authorization": f"Bearer {create_access_token('admin')}"}
    assert _request("GET", "/api/settings/thresholds", headers=headers).status_code == 200


def test_server_does_not_start_without_a_password(monkeypatch):
    monkeypatch.setattr(security, "ADMIN_PASSWORD", "")
    with pytest.raises(RuntimeError, match="ADMIN_PASSWORD"):
        security.require_admin_password()


def test_login_is_refused_when_no_password_is_set(monkeypatch):
    monkeypatch.setattr(auth, "ADMIN_PASSWORD", "")
    response = _request("POST", "/api/auth/login", json={"username": "admin", "password": ""})
    assert response.status_code == 401
