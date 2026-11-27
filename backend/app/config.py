"""Application configuration loaded from environment variables."""

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Runtime settings for the AI Guru backend service."""

    app_name: str = "AI Guru"
    environment: str = "development"
    host: str = "127.0.0.1"
    port: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    cors_origin_regex: str = ""
    max_upload_size_bytes: int = 15 * 1024 * 1024
    temp_upload_dir: str = "tmp_uploads"
    image_storage_dir: str = "storage/images"
    audio_storage_dir: str = "storage/audio"
    video_storage_dir: str = "storage/videos"
    video_fps: int = 24
    video_generation_timeout_sec: float = 90.0
    database_file: str = "data/ai_guru.db"
    prompt_version: str = "kindergarten-v2"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3-flash-preview"
    gemini_fallback_models: str = "gemini-3.5-flash-lite,gemini-3.1-flash-lite"
    gemini_tts_model: str = "gemini-3.8-flash-tts"
    gemini_tts_voice: str = "Kore"
    gemini_tts_timeout_ms: int = 20_000
    gemini_tts_max_retry_attempts: int = 2
    gemini_tts_retry_base_delay_sec: float = 0.75
    tts_quota_cooldown_sec: float = 30.0
    gemini_max_retry_attempts: int = 3
    gemini_transient_fallback_retry_attempts: int = 2
    gemini_retry_base_delay_sec: float = 1.0
    gemini_attempt_timeout_ms: int = 15_000
    gemini_wait_timeout_sec: float = 52.0
    analysis_retry_cooldown_sec: float = 10.0
    analysis_quota_cooldown_sec: float = 120.0
    gemini_rpm_cooldown_sec: float = 65.0
    gemini_tpm_cooldown_sec: float = 65.0
    gemini_rpd_cooldown_sec: float = 900.0
    gemini_model_not_found_cooldown_sec: float = 300.0
    gemini_transient_model_cooldown_sec: float = 20.0

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def gemini_fallback_model_list(self) -> list[str]:
        """Parse comma-separated fallback Gemini model priority list."""
        return [
            m.strip()
            for m in self.gemini_fallback_models.split(",")
            if m.strip()
        ]

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origins and strip trailing slashes."""
        normalized: list[str] = []
        for origin in self.cors_origins.split(","):
            cleaned = origin.strip().rstrip("/")
            if cleaned:
                normalized.append(cleaned)
        return normalized

    @property
    def cors_origin_regex_value(self) -> str | None:
        """Return optional CORS origin regex pattern or None when unset."""
        cleaned = self.cors_origin_regex.strip()
        return cleaned or None

    @property
    def upload_storage_path(self) -> Path:
        """Absolute path to the legacy temporary image storage directory."""
        return BACKEND_ROOT / self.temp_upload_dir

    @property
    def image_storage_path(self) -> Path:
        """Absolute path to the deduplicated image storage directory."""
        return BACKEND_ROOT / self.image_storage_dir

    @property
    def audio_storage_path(self) -> Path:
        """Absolute path to the cached narration audio storage directory."""
        return BACKEND_ROOT / self.audio_storage_dir

    @property
    def video_storage_path(self) -> Path:
        """Absolute path to the dynamically generated concept video storage directory."""
        return BACKEND_ROOT / self.video_storage_dir

    @property
    def database_path(self) -> Path:
        """Absolute path to the SQLite database file."""
        return BACKEND_ROOT / self.database_file


settings = Settings()
