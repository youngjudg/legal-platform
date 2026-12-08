import os
import subprocess
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile

from scheduling.capacity import CapacityError

from .policy import MEDIA, limits


def inspect_uploads(uploads):
    policy = limits()
    if not uploads or len(uploads) > policy["count"]:
        raise CapacityError("invalid_document_count", 400)
    if sum(upload.size for upload in uploads) > policy["total"]:
        raise CapacityError("document_batch_too_large", 413)
    for upload in uploads:
        extension = Path(upload.name).suffix.lower().removeprefix(".")
        if extension not in MEDIA:
            raise CapacityError("document_type_not_allowed", 400)
        kind = "jpg" if extension == "jpeg" else extension
        if not 0 < upload.size <= policy[kind]:
            raise CapacityError("invalid_document_size", 413)
        try:
            with NamedTemporaryFile() as staging:
                size = 0
                for chunk in upload.chunks():
                    size += len(chunk)
                    if size > policy[kind] or size > upload.size:
                        raise CapacityError("invalid_document_size", 413)
                    staging.write(chunk)
                if size != upload.size:
                    raise CapacityError("invalid_document_size", 413)
                staging.flush()
                result = subprocess.run(
                    [sys.executable, os.fspath(Path(__file__).with_name("inspect_file.py")), kind, staging.name],
                    env={"PATH": os.defpath}, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    timeout=12, check=False,
                )
                if result.returncode:
                    raise CapacityError("invalid_document_content", 400)
        except (OSError, subprocess.TimeoutExpired) as error:
            raise CapacityError("document_inspection_unavailable", 503) from error
        upload.seek(0)
        yield upload, MEDIA[extension]
