from django.conf import settings

from scheduling.capacity import CapacityError

MEDIA = {
    "pdf": "application/pdf",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
MIB = 1024 * 1024


def limits():
    value = getattr(settings, "DOCUMENT_UPLOAD_LIMITS", None)
    if (type(value) is not dict or set(value) != {"pdf", "jpg", "png", "docx", "count", "total"}
            or any(type(item) is not int or item <= 0 for item in value.values())
            or value["count"] > 10 or value["total"] > 100 * MIB
            or any(value[key] > value["total"] for key in ("pdf", "jpg", "png", "docx"))):
        raise CapacityError("document_policy_unconfigured", 503)
    return value
