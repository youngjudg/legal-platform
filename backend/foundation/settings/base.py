import os
import secrets

DEBUG = False
SECRET_KEY = secrets.token_urlsafe(48)
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
ROOT_URLCONF = "foundation.urls"
INSTALLED_APPS = [
    "django.contrib.auth", "django.contrib.contenttypes",
    "django.contrib.sessions", "django.contrib.postgres",
    "rest_framework", "identity", "scheduling", "qualification", "consultations", "payments", "documents", "communications", "representation",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "documents.upload.DocumentUploadMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
]
DATABASES = {"default": {
    "ENGINE": "django.db.backends.postgresql",
    "NAME": os.environ.get("B12_DB_NAME", "prototype"),
    "USER": os.environ.get("B12_DB_USER", "prototype"),
    "PASSWORD": os.environ.get("B12_DB_PASSWORD", ""),
    "HOST": "127.0.0.1",
    "PORT": os.environ.get("B12_DB_PORT", "55432"),
}}
AUTH_USER_MODEL = "identity.User"
CONSULTATION_EXTENSION_POLICY = {
    "before_end": 5,
    "after_end": 5,
    "lawyer_response": 5,
    "payment": 5,
    "max_restart": 30,
    "max_reapprovals": 1,
}
CONSULTATION_START_GRACE_MINUTES = {"immediate": 10, "scheduled": 15}
USE_TZ = True
TIME_ZONE = "UTC"
SESSION_COOKIE_AGE = 900
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Strict"
CSRF_COOKIE_SAMESITE = "Strict"
REST_FRAMEWORK = {"DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"]}

CSRF_FAILURE_VIEW = "foundation.errors.csrf_failure"
REST_FRAMEWORK["EXCEPTION_HANDLER"] = "foundation.errors.api_error"

MIDDLEWARE.insert(0, "foundation.errors.CorrelationMiddleware")
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"safe": {"()": "foundation.logging.SafeFormatter"}},
    "handlers": {"safe": {"class": "logging.StreamHandler", "formatter": "safe"}},
    "root": {"handlers": ["safe"], "level": "WARNING"},
    "loggers": {
        "django": {"handlers": [], "level": "WARNING", "propagate": True},
        "django.server": {"handlers": [], "level": "INFO", "propagate": True},
    },
}

TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "APP_DIRS": True,
}]

# Upload units are binary MiB. Audio and video have no admission route.
DOCUMENT_UPLOAD_LIMITS = {
    "pdf": 30 * 1024**2, "jpg": 15 * 1024**2, "png": 15 * 1024**2,
    "docx": 20 * 1024**2, "count": 10, "total": 100 * 1024**2,
}
DOCUMENT_SYNTHETIC_DOWNLOADS = False
DOCUMENT_SYNTHETIC_UPLOADS = False

MESSAGING_SYNTHETIC_ENABLED = False
MESSAGING_MAX_CHARS = 4000
MESSAGING_SEND_PER_MINUTE = 30
MESSAGING_ACCOUNT_SEND_PER_MINUTE = 90
MESSAGING_MAX_REQUEST_BYTES = 65536
MESSAGING_PAGE_SIZE = 50

REPRESENTATION_SYNTHETIC_ENABLED = False
REPRESENTATION_SYNTHETIC_TARIFFS = {}
REPRESENTATION_SYNTHETIC_PROFILES = {}
REPRESENTATION_POLICY = {
    "direct_hours": 24, "public_minutes": 30, "presence_seconds": 120,
    "step_percent": 10, "steps": 5, "cap_percent": 50,
}
