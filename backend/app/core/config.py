from functools import lru_cache
from typing import Literal, Self

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEV_SECRET = "dev-only-secret-key-do-not-use-in-production"


class Settings(BaseSettings):
    # .env ищем и в корне репозитория, и рядом с backend (второй приоритетнее)
    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"), env_file_encoding="utf-8", extra="ignore"
    )

    env: Literal["dev", "test", "prod"] = "dev"
    frontend_url: str = "http://localhost:3000"
    cors_origins: list[str] = []

    # 127.0.0.1, а не localhost: на Windows localhost сначала пробует IPv6 и теряет ~2 с
    database_url: str = "postgresql+asyncpg://yourist:yourist@127.0.0.1:5432/yourist"

    db_pool_size: int = Field(25, ge=2)
    db_pool_timeout_seconds: float = Field(5, gt=0, allow_inf_nan=False)
    max_concurrent_questions: int = Field(20, ge=1)

    secret_key: str = _DEV_SECRET
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 30
    email_token_ttl_hours: int = 24
    require_verified_email: bool = True

    rate_window_seconds: int = Field(60, ge=1, le=86400)
    rate_login_ip: int = Field(30, ge=1)
    rate_login_email: int = Field(10, ge=1)
    rate_register_ip: int = Field(10, ge=1)
    rate_register_email: int = Field(3, ge=1)
    rate_resend_ip: int = Field(10, ge=1)
    rate_resend_email: int = Field(3, ge=1)
    rate_questions_user: int = Field(20, ge=1)

    history_retention_days: int = Field(0, ge=0, le=36500)
    history_cleanup_interval_seconds: int = Field(3600, ge=60)

    mail_backend: Literal["console", "smtp"] = "console"
    mail_from: str = "Yourist <no-reply@localhost>"
    smtp_host: str = ""
    smtp_port: int = 465
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_ssl: bool = True

    @model_validator(mode="after")
    def _check_pool_reserve(self) -> Self:
        if self.max_concurrent_questions >= self.db_pool_size:
            raise ValueError("DB_POOL_SIZE должен быть больше MAX_CONCURRENT_QUESTIONS")
        return self

    @model_validator(mode="after")
    def _check_prod_secret(self) -> Self:
        if self.env == "prod" and (self.secret_key == _DEV_SECRET or len(self.secret_key) < 32):
            raise ValueError("В prod SECRET_KEY должен быть случайной строкой от 32 символов")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
