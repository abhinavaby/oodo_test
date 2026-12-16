def register(client, **overrides):
    payload = {
        "name": "Court Customer",
        "email": "customer@example.com",
        "password": "correct-horse-battery-staple",
    }
    payload.update(overrides)
    return client.post("/api/v1/auth/register", json=payload)


def test_register_login_and_refresh_rotation(client):
    registered = register(client)
    assert registered.status_code == 201
    body = registered.json()["data"]
    assert body["user"]["role"] == "customer"
    assert "password_hash" not in body["user"]
    old_refresh_token = body["tokens"]["refresh_token"]

    refreshed = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": old_refresh_token},
    )
    assert refreshed.status_code == 200
    new_refresh_token = refreshed.json()["data"]["tokens"]["refresh_token"]
    assert new_refresh_token != old_refresh_token

    replayed = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": old_refresh_token},
    )
    assert replayed.status_code == 401
    assert replayed.json()["error"]["code"] == "INVALID_REFRESH_TOKEN"

    access_token = refreshed.json()["data"]["tokens"]["access_token"]
    profile = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert profile.status_code == 200
    assert profile.json()["data"]["email"] == "customer@example.com"


def test_registration_cannot_assign_privileged_role(client):
    response = register(client, role="admin")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_duplicate_registration_returns_conflict(client):
    assert register(client).status_code == 201
    duplicate = register(client)
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "EMAIL_ALREADY_REGISTERED"


def test_logout_revokes_refresh_token(client):
    registered = register(client)
    tokens = registered.json()["data"]["tokens"]
    access_headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    logged_out = client.post(
        "/api/v1/auth/logout",
        headers=access_headers,
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert logged_out.status_code == 200

    refreshed = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert refreshed.status_code == 401


def test_account_deactivation_revokes_access(client):
    registered = register(client)
    tokens = registered.json()["data"]["tokens"]
    response = client.delete(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert response.status_code == 200

    profile = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert profile.status_code == 401


def test_health_and_readiness(client):
    health = client.get("/health")
    ready = client.get("/ready")
    assert health.status_code == 200
    assert health.json()["data"]["status"] == "ok"
    assert ready.status_code == 200
    assert ready.json()["data"]["database"] == "ok"
