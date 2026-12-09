from django.urls import path

from consultations import views as consultations
from communications import views as communications
from documents import views as documents
from identity.demo import issue_challenge, verify_challenge
from identity.views import session
from payments.views import extension_payment, receipt as payment_receipt, tariffs
from qualification import views as qualification
from representation import views as representation
from scheduling import capacity_views
from scheduling.views import create, detail

urlpatterns = [
    path("api/v1/representation/requests/", representation.drafts),
    path("api/v1/representation/requests/<uuid:identifier>/", representation.detail),
    path("api/v1/representation/requests/<uuid:identifier>/lawyers/", representation.directory),
    path("api/v1/representation/requests/<uuid:identifier>/pricing/", representation.pricing),
    path("api/v1/representation/requests/<uuid:identifier>/commands/", representation.commands),
    path("api/v1/representation/opportunities/", representation.opportunities),
    path("api/v1/service-presence/", representation.presence),
    path("api/v1/consultations/<uuid:identifier>/messages/", communications.messages),
    path("api/v1/consultations/<uuid:identifier>/messages/<uuid:message_id>/ack/", communications.acknowledge),
    path("api/v1/notices/", communications.notices),
    path("api/v1/documents/", documents.upload),
    path("api/v1/documents/<uuid:identifier>/versions/", documents.upload),
    path("api/v1/documents/<uuid:identifier>/versions/<int:number>/", documents.retrieve),
    path("api/v1/tariffs/", tariffs),
    path("api/v1/consultations/<uuid:identifier>/extensions/<uuid:extension_id>/simulated-payment/",
         extension_payment),
    path("api/v1/reservations/<uuid:identifier>/simulated-payment/", payment_receipt),
    path("api/v1/consultations/<uuid:identifier>/", consultations.recover),
    path("api/v1/consultations/<uuid:identifier>/ready/", consultations.ready),
    path("api/v1/consultations/<uuid:identifier>/start/", consultations.start),
    path("api/v1/consultations/<uuid:identifier>/end/", consultations.end),
    path("api/v1/consultations/<uuid:identifier>/extensions/", consultations.request_extension),
    path("api/v1/consultations/<uuid:identifier>/extensions/<uuid:extension_id>/review/",
         consultations.review_extension),
    path("api/v1/demo/customers/", qualification.customers),
    path("api/v1/demo/lawyers/", qualification.lawyers),
    path("api/v1/demo/challenges/", issue_challenge),
    path("api/v1/demo/challenges/verify/", verify_challenge),
    path("api/v1/account/", qualification.own_account),
    path("api/v1/qualification/renewal/", qualification.renewal),
    path("api/v1/qualification/declare/", qualification.declare_status),
    path("api/v1/management/qualifications/", qualification.review_queue),
    path("api/v1/management/qualifications/<uuid:application_id>/", qualification.review_item,
         name="qualification-review-item"),
    path("management/qualification/", qualification.review_panel),
    path("api/v1/session/", session),
    path("api/v1/reservations/", create),
    path("api/v1/work-windows/", capacity_views.work_windows),
    path("api/v1/work-windows/<uuid:identifier>/", capacity_views.work_window),
    path("api/v1/capacity/holds/", capacity_views.holds),
    path("api/v1/capacity/holds/<uuid:identifier>/", capacity_views.recover_hold),
    path("api/v1/capacity/holds/<uuid:identifier>/confirm/", capacity_views.confirm_hold),
    path("api/v1/reservations/<uuid:reservation_id>/", detail),
]

handler500 = "foundation.errors.server_error"
