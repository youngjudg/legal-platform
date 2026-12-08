"""Private local PostgreSQL storage, committed with its metadata."""
from .models import Content


def put(version, data):
    Content.objects.create(version=version, data=data)


def read(version):
    row = Content.objects.filter(version=version).first()
    return bytes(row.data) if row else None
