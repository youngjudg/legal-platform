from pathlib import PurePath

from django.conf import settings
from django.core.files.uploadhandler import FileUploadHandler, StopUpload
from django.http import JsonResponse

from scheduling.capacity import CapacityError

from .policy import limits


class LimitUpload(FileUploadHandler):
    def __init__(self, request, policy):
        super().__init__(request)
        self.policy = policy
        self.count = self.size = 0

    def new_file(self, field_name, file_name, *args, **kwargs):
        extension = PurePath(file_name).suffix.lower().removeprefix(".")
        kind = "jpg" if extension == "jpeg" else extension
        self.file_size = 0
        self.file_limit = self.policy.get(kind) if kind in ("pdf", "jpg", "png", "docx") else None
        self.count += 1
        if self.count > self.policy["count"]:
            self.reject()

    def receive_data_chunk(self, raw_data, start):
        self.size += len(raw_data)
        self.file_size += len(raw_data)
        if (self.size > self.policy["total"]
                or self.file_limit is not None and self.file_size > self.file_limit):
            self.reject()
        return raw_data

    def file_complete(self, file_size):
        return None

    def reject(self):
        self.request.document_upload_rejected = True
        raise StopUpload(connection_reset=True)


class DocumentUploadMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method == "POST" and request.path.startswith("/api/v1/documents/"):
            if getattr(settings, "DOCUMENT_SYNTHETIC_UPLOADS", False) is not True:
                return JsonResponse({"code": "not_found"}, status=404)
            length = request.META.get("CONTENT_LENGTH", "")
            try:
                if int(length) > 101 * 1024**2:
                    return JsonResponse({"code": "document_upload_limit"}, status=413)
            except ValueError:
                pass
            try:
                policy = limits()
            except CapacityError as error:
                return JsonResponse({"code": error.code}, status=error.status)
            request.upload_handlers.insert(0, LimitUpload(request, policy))
        return self.get_response(request)
