from functools import lru_cache

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_ignore_empty=True,
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "QuickCourt API"
    app_env: str = "development"
    api_v1_prefix: str = "/api/v1"
    database_url: str = (
        "postgresql+psycopg://quickcourt:quickcourt@localhost:5432/quickcourt"
    )
    jwt_secret_key: SecretStr = SecretStr(
        "development-only-secret-change-before-deploying-quickcourt"
    )
    jwt_algorithm: str = "HS256"
    jwt_access_token_minutes: int = 15
    jwt_refresh_token_days: int = 30
    cors_origins: list[str] = ["http://localhost:5173"]

    @model_validator(mode="after")
    def validate_security_settings(self) -> "Settings":
        secret = self.jwt_secret_key.get_secret_value()
        if len(secret) < 32:
            raise ValueError("JWT_SECRET_KEY must contain at least 32 characters")
        if self.app_env.lower() == "production" and (
            secret.startswith("development-only-")
            or secret.startswith("replace-this-with-a-random-secret")
        ):
            raise ValueError("Set a unique JWT_SECRET_KEY in production")
        if self.jwt_access_token_minutes < 1 or self.jwt_refresh_token_days < 1:
            raise ValueError("Token lifetimes must be positive")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
