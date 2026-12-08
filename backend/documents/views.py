from django.http import HttpResponse
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from scheduling.capacity_views import for_role

from .models import Document
from .service import PARTICIPANTS, download, store
from .validation import inspect_uploads

PRIVATE = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}


@api_view(["POST"])
@parser_classes([MultiPartParser])
@for_role(*PARTICIPANTS)
def upload(request, identifier=None):
    uploads = request.FILES.getlist("files")
    if getattr(request, "document_upload_rejected", False):
        return Response({"code": "document_upload_limit"}, status=413, headers=PRIVATE)
    classification = request.data.get("classification")
    required = {"files"} if identifier else {"files", "classification"}
    if (set(request.data) != required or (identifier and len(uploads) != 1)
            or (not identifier and classification not in Document.Classification.values)):
        return Response({"code": "invalid_input"}, status=400, headers=PRIVATE)
    # Complete inspection before taking database locks or storing the batch.
    checked = list(inspect_uploads(uploads))
    versions = store(request.user, classification, checked, identifier)
    return Response([{"id": str(item.document_id), "version": item.number, "security": item.security}
                     for item in versions], status=201, headers=PRIVATE)


@api_view(["GET"])
@for_role(*PARTICIPANTS)
def retrieve(request, identifier, number):
    data = download(request.user, identifier, number)
    return HttpResponse(data, content_type="application/octet-stream", headers={
        **PRIVATE, "Content-Disposition": 'attachment; filename="document.bin"',
        "Content-Security-Policy": "sandbox", "Cross-Origin-Resource-Policy": "same-origin",
    })
