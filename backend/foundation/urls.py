from django.urls import path

from identity.views import session
from scheduling.views import create, detail

urlpatterns = [
    path("api/v1/session/", session),
    path("api/v1/reservations/", create),
    path("api/v1/reservations/<uuid:reservation_id>/", detail),
]

handler500 = "foundation.errors.server_error"
