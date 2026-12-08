"""Isolated structural inspection worker. Its output is never sent to clients."""
import resource
import sys
import warnings
from pathlib import PurePosixPath
from zipfile import ZipFile

from defusedxml.ElementTree import fromstring
from PIL import Image
from pypdf import PdfReader
from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject

PDF_ACTIVE = {
    "/AA", "/OpenAction", "/A", "/AcroForm", "/Annots", "/JavaScript", "/JS", "/Launch",
    "/EmbeddedFiles", "/EF", "/RichMedia", "/XFA", "/SubmitForm", "/GoToR", "/URI", "/Names",
}
MAIN_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"
WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def inspect_pdf(stream):
    pdf = PdfReader(stream, strict=True)
    if pdf.is_encrypted or not pdf.pages:
        raise ValueError
    seen = set()
    queue = [pdf.trailer]
    remaining = 100_000
    while queue:
        obj = queue.pop()
        remaining -= 1
        if remaining <= 0:
            raise ValueError
        if isinstance(obj, IndirectObject):
            key = (obj.idnum, obj.generation)
            if key not in seen:
                seen.add(key)
                queue.append(obj.get_object())
        elif isinstance(obj, DictionaryObject):
            if PDF_ACTIVE.intersection(obj):
                raise ValueError
            queue.extend(obj.values())
        elif isinstance(obj, ArrayObject):
            queue.extend(obj)


def inspect_image(stream, kind):
    Image.MAX_IMAGE_PIXELS = 20_000_000
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        with Image.open(stream, formats=[kind]) as image:
            if getattr(image, "n_frames", 1) != 1:
                raise ValueError
            image.verify()
        stream.seek(0)
        with Image.open(stream, formats=[kind]) as image:
            image.load()


def inspect_docx(stream):
    with ZipFile(stream) as archive:
        members = archive.infolist()
        names = {member.filename for member in members}
        if (len(members) > 256 or len(names) != len(members)
                or sum(member.file_size for member in members) > 64 * 1024 * 1024
                or not {"[Content_Types].xml", "_rels/.rels", "word/document.xml"} <= names):
            raise ValueError
        for member in members:
            name = member.filename
            path = PurePosixPath(name)
            lower = name.lower()
            if (path.is_absolute() or "\\" in name or ".." in path.parts or member.flag_bits & 1
                    or lower.endswith((".bin", ".exe", ".html", ".svg"))
                    or any(part in lower for part in ("activex", "vbaproject", "embeddings"))
                    or member.file_size > 16 * 1024 * 1024):
                raise ValueError
            with archive.open(member) as part:
                data = part.read(16 * 1024 * 1024 + 1)
            if len(data) != member.file_size:
                raise ValueError
            if lower.endswith((".xml", ".rels")):
                root = fromstring(data)
                if name == "[Content_Types].xml" and not any(
                    part.get("PartName") == "/word/document.xml" and part.get("ContentType") == MAIN_TYPE
                    for part in root
                ):
                    raise ValueError
                if name == "_rels/.rels" and not any(
                    part.get("Type") == OFFICE_REL and part.get("Target") in ("word/document.xml", "/word/document.xml")
                    for part in root
                ):
                    raise ValueError
                for element in root.iter():
                    tag = element.tag.rsplit("}", 1)[-1]
                    if (tag in {"object", "altChunk", "instrText", "fldSimple", "control"}
                            or element.get("TargetMode", "").lower() == "external"
                            or "macroenabled" in element.get("ContentType", "").lower()):
                        raise ValueError
                if name == "word/document.xml" and root.tag != f"{{{WORD_NS}}}document":
                    raise ValueError
            elif not member.is_dir():
                if lower.endswith((".jpeg", ".jpg", ".png")):
                    from io import BytesIO

                    inspect_image(BytesIO(data), "PNG" if lower.endswith(".png") else "JPEG")
                else:
                    raise ValueError


def main():
    resource.setrlimit(resource.RLIMIT_AS, (512 * 1024**2, 512 * 1024**2))
    resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
    kind = sys.argv[1]
    with open(sys.argv[2], "rb") as stream:
        if kind == "pdf":
            inspect_pdf(stream)
        elif kind == "docx":
            inspect_docx(stream)
        else:
            inspect_image(stream, "PNG" if kind == "png" else "JPEG")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit(1)
