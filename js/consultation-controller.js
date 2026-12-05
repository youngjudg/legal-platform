"use strict";

// Consultation Controller
// Version 1.0

function createConsultationController(
    options = {}
) {

    const S = CONSULTATION_V21_STATES;

    const config =
        options.config || getConsultationConfig();

    const manager =
        createConsultationStateManagerV21({

            config,

            now: options.now,

            checkSchedule:
                options.checkSchedule

        });

    const initialDurationMinutes =
        config.initialDurationMinutes;

    const allowedExtensionDurations =
        Object.freeze([
            ...config.extension.allowedDurationsMinutes
        ]);

    let topic = "";

    let consultationType = "";

    let selectedLawyer = null;

    let booking = null;

    let invoice = null;

    let acceptedRules = false;

    let messages = [];

    let messageSequence = 0;

    let controllerRevision = 0;

    const MESSAGE_LIMIT = 500;

    const listeners = new Set();

    let notifying = false;

    let operating = false;


    /* ابزارهای اعتبارسنجی */

    function normalizeText(
        value,
        maximumLength
    ) {

        if (typeof value !== "string") {

            return "";

        }

        const text = value.trim();

        return text.length <= maximumLength
            ? text
            : "";

    }


    function normalizeLawyerId(value) {

        if (

            Number.isSafeInteger(value) &&

            value > 0

        ) {

            return String(value);

        }

        return normalizeText(value, 200);

    }


    function validAmount(value) {

        return (

            Number.isSafeInteger(value) &&

            value >= 0

        );

    }


    /* کنترل محیط آزمایشی */

    function isDemo() {

        return isPlatformDemo() === true;

    }


    /* پاکسازی اطلاعات پیش از پرداخت */

    function clearInvoice() {

        invoice = null;

        acceptedRules = false;

    }


    function clearBooking() {

        booking = null;

        clearInvoice();

    }


    function clearSelection() {

        selectedLawyer = null;

        clearBooking();

    }


    function clearConsultationData() {

        topic = "";

        consultationType = "";

        selectedLawyer = null;

        booking = null;

        invoice = null;

        acceptedRules = false;

        messages = [];

    }


    /* دریافت وضعیت یکپارچه */

    function getSnapshot() {

        const state = manager.getSnapshot();

        return {

            ...state,

            controllerRevision,

            demoMode: isDemo(),

            topic,

            consultationType,

            selectedLawyer:
                selectedLawyer
                    ? { ...selectedLawyer }
                    : null,

            booking:
                booking
                    ? { ...booking }
                    : null,

            invoice:
                invoice
                    ? { ...invoice }
                    : null,

            acceptedRules,

            initialDurationMinutes,

            allowedExtensionDurations: [
                ...allowedExtensionDurations
            ],

            messageCount:
                messages.length,

            canSendMessage:

                isDemo() &&

                state.activeSession

        };

    }


    /* اطلاع‌رسانی تغییرات */

    function publish() {

        if (notifying) {

            return;

        }

        notifying = true;

        try {

            for (const listener of [...listeners]) {

                try {

                    listener(
                        getSnapshot()
                    );

                } catch (error) {

                    // خطای رابط کاربری نباید
                    // وضعیت مشاوره را تغییر دهد.

                }

            }

        } finally {

            notifying = false;

        }

    }


    /* اجرای کنترل‌شده عملیات */

    function execute(action) {

        if (

            !isDemo() ||

            operating ||

            notifying

        ) {

            return false;

        }

        operating = true;

        let result = false;

        try {

            result = action() === true;

            if (result) {

                controllerRevision++;

            }

            return result;

        } finally {

            operating = false;

            publish();

        }

    }


    /* اشتراک تغییرات */

    function subscribe(listener) {

        if (

            typeof listener !== "function" ||

            notifying ||

            operating

        ) {

            return null;

        }

        listeners.add(listener);

        return function unsubscribe() {

            listeners.delete(listener);

        };

    }


    /* شروع درخواست مشاوره */

    function beginConsultation() {

        return execute(() => {

            const state =
                manager.getState();

            if (state !== S.IDLE) {

                return false;

            }

            if (
                !manager.transition(S.SELECTING)
            ) {

                return false;

            }

            clearConsultationData();

            return true;

        });

    }


    /* انتخاب موضوع */

    function selectTopic(value) {

        return execute(() => {

            const normalized =
                normalizeText(value, 200);

            if (

                !normalized ||

                manager.getState() !==
                    S.SELECTING

            ) {

                return false;

            }

            if (topic !== normalized) {

                topic = normalized;

                consultationType = "";

                clearSelection();

            }

            return true;

        });

    }


    /* انتخاب نوع مشاوره */

    function selectType(value) {

        return execute(() => {

            const normalized =
                normalizeText(value, 100);

            if (

                !normalized ||

                !topic ||

                manager.getState() !==
                    S.SELECTING

            ) {

                return false;

            }

            if (
                consultationType !== normalized
            ) {

                consultationType = normalized;

                clearSelection();

            }

            return true;

        });

    }


    /* انتخاب وکیل آزمایشی */

    function selectLawyer(lawyer) {

        return execute(() => {

            if (

                !lawyer ||

                typeof lawyer !== "object" ||

                !topic ||

                !consultationType ||

                manager.getState() !==
                    S.SELECTING

            ) {

                return false;

            }

            const id =
                normalizeLawyerId(lawyer.id);

            const name =
                normalizeText(lawyer.name, 200);

            if (!id || !name) {

                return false;

            }

            if (!manager.bindLawyer(id)) {

                return false;

            }

            if (
                !manager.transition(S.BOOKING)
            ) {

                return false;

            }

            selectedLawyer = {

                id,

                name

            };

            clearBooking();

            return true;

        });

    }


    /* بازگشت به انتخاب وکیل */

    function changeLawyer() {

        return execute(() => {

            if (

                manager.getState() !==
                    S.BOOKING ||

                !manager.transition(S.SELECTING)

            ) {

                return false;

            }

            clearSelection();

            return true;

        });

    }


    /* انتخاب مشاوره فوری */

    function bookImmediate(
        lawyerAvailable
    ) {

        return execute(() => {

            if (

                manager.getState() !==
                    S.BOOKING ||

                !selectedLawyer ||

                lawyerAvailable !== true

            ) {

                return false;

            }

            booking = {

                mode: "immediate",

                lawyerId:
                    selectedLawyer.id,

                scheduledAt: null

            };

            clearInvoice();

            return true;

        });

    }


    /* انتخاب مشاوره رزروشده */

    function bookReserved(scheduledAt) {

        return execute(() => {

            if (

                manager.getState() !==
                    S.BOOKING ||

                !selectedLawyer ||

                !manager.setReservation(
                    scheduledAt
                )

            ) {

                return false;

            }

            booking = {

                mode: "reserved",

                lawyerId:
                    selectedLawyer.id,

                scheduledAt

            };

            clearInvoice();

            return true;

        });

    }


    /* ایجاد صورتحساب آزمایشی */

    function createInvoice(amount) {

        return execute(() => {

            if (

                manager.getState() !==
                    S.BOOKING ||

                !selectedLawyer ||

                !booking ||

                !validAmount(amount)

            ) {

                return false;

            }

            const state =
                manager.getSnapshot();

            if (

                booking.mode === "reserved" &&

                (

                    !state.reservation ||

                    booking.scheduledAt <=
                        state.snapshotAt

                )

            ) {

                return false;

            }

            if (
                !manager.transition(S.INVOICE)
            ) {

                return false;

            }

            invoice = {

                consultationId:
                    state.consultationId,

                lawyerId:
                    selectedLawyer.id,

                amount,

                durationMinutes:
                    initialDurationMinutes,

                currency: "تومان",

                demo: true

            };

            acceptedRules = false;

            return true;

        });

    }


    /* بازگشت به رزرو */

    function returnToBooking() {

        return execute(() => {

            if (

                manager.getState() !==
                    S.INVOICE ||

                !manager.transition(S.BOOKING)

            ) {

                return false;

            }

            clearInvoice();

            return true;

        });

    }


    /* پذیرش مقررات */

    function acceptRules(value) {

        return execute(() => {

            if (

                manager.getState() !==
                    S.INVOICE ||

                !invoice ||

                typeof value !== "boolean"

            ) {

                return false;

            }

            acceptedRules = value;

            return true;

        });

    }


    /* ورود به پرداخت آزمایشی */

    function beginPayment() {

        return execute(() => {

            if (

                manager.getState() !==
                    S.INVOICE ||

                !invoice ||

                !booking ||

                !acceptedRules

            ) {

                return false;

            }

            const state =
                manager.getSnapshot();

            if (

                booking.mode === "reserved" &&

                booking.scheduledAt <=
                    state.snapshotAt

            ) {

                return false;

            }

            return manager.transition(
                S.PAYMENT
            );

        });

    }


    /* تأیید پرداخت اولیه آزمایشی */

    function confirmPayment(
        trackingCode,
        paymentId
    ) {

        return execute(() => {

            if (

                !invoice ||

                !booking ||

                !acceptedRules ||

                !selectedLawyer ||

                manager.getState() !==
                    S.PAYMENT

            ) {

                return false;

            }

            return manager.confirmInitialPayment(

                trackingCode,

                paymentId,

                booking.mode === "immediate"

            );

        });

    }


    /* پرداخت ناموفق */

    function failPayment() {

        return execute(() => {

            if (
                manager.getState() !== S.PAYMENT
            ) {

                return false;

            }

            return manager.transition(
                S.PAYMENT_FAILED
            );

        });

    }


    /* تلاش مجدد برای پرداخت */

    function retryPayment() {

        return execute(() => {

            if (

                manager.getState() !==
                    S.PAYMENT_FAILED ||

                !invoice ||

                !acceptedRules ||

                !booking

            ) {

                return false;

            }

            const state =
                manager.getSnapshot();

            if (

                booking.mode === "reserved" &&

                booking.scheduledAt <=
                    state.snapshotAt

            ) {

                return false;

            }

            return manager.transition(
                S.PAYMENT
            );

        });

    }


    /* بازگشت از پرداخت */

    function returnToInvoice() {

        return execute(() => {

            if (

                ![

                    S.PAYMENT,

                    S.PAYMENT_FAILED

                ].includes(
                    manager.getState()
                ) ||

                !invoice

            ) {

                return false;

            }

            if (
                !manager.transition(S.INVOICE)
            ) {

                return false;

            }

            acceptedRules = false;

            return true;

        });

    }


    /* لغو درخواست اولیه */

    function cancelConsultation() {

        return execute(() => {

            const state =
                manager.getState();

            if (state === S.SELECTING) {

                if (
                    !manager.transition(S.IDLE)
                ) {

                    return false;

                }

                clearConsultationData();

                return true;

            }

            if (!manager.canCancel()) {

                return false;

            }

            return manager.transition(
                S.CANCELLED
            );

        });

    }


    /* شروع مشاوره فوری */

    function startSession() {

        return execute(() =>

            manager.startSession()

        );

    }


    /* شروع مشاوره رزروشده */

    function startReservedSession(
        customerReady,
        lawyerReady
    ) {

        return execute(() =>

            manager.startReservedSession(

                customerReady,

                lawyerReady

            )

        );

    }


    /* پایان جلسه */

    function endSession() {

        return execute(() =>

            manager.endSession()

        );

    }


    /* درخواست تمدید */

    function requestExtension(
        minutes,
        lawyerAvailable
    ) {

        return execute(() =>

            manager.requestExtension(

                minutes,

                lawyerAvailable

            )

        );

    }


    /* اعلام آمادگی وکیل */

    function notifyLawyerAvailable(
        requestId
    ) {

        return execute(() =>

            manager.notifyLawyerAvailable(
                requestId
            )

        );

    }


    /* تأیید تمدید */

    function approveExtension(
        requestId
    ) {

        return execute(() =>

            manager.approveExtension(
                requestId
            )

        );

    }


    /* رد تمدید */

    function rejectExtension(
        requestId
    ) {

        return execute(() =>

            manager.rejectExtension(
                requestId
            )

        );

    }


    /* لغو تمدید */

    function cancelExtension(
        requestId
    ) {

        return execute(() =>

            manager.cancelExtension(
                requestId
            )

        );

    }


    /* پرداخت آزمایشی تمدید */

    function confirmExtensionPayment(
        requestId,
        paymentId
    ) {

        return execute(() =>

            manager.confirmExtensionPayment(

                requestId,

                paymentId

            )

        );

    }


    /* ثبت پیام آزمایشی */

    function addMessage(
        sender,
        value
    ) {

        return execute(() => {

            const text =
                normalizeText(value, 5000);

            if (

                !text ||

                ![

                    "customer",

                    "lawyer",

                    "system"

                ].includes(sender) ||

                messages.length >=
                    MESSAGE_LIMIT

            ) {

                return false;

            }

            const state =
                manager.getSnapshot();

            if (!state.activeSession) {

                return false;

            }

            messageSequence++;

            messages.push({

                id: messageSequence,

                consultationId:
                    state.consultationId,

                trackingCode:
                    state.trackingCode,

                sender,

                text,

                timestamp:
                    state.snapshotAt,

                demo: true

            });

            return true;

        });

    }


    /* ارسال پیام مشتری */

    function sendMessage(text) {

        return addMessage(

            "customer",

            text

        );

    }


    /* دریافت پیام آزمایشی وکیل */

    function receiveDemoLawyerMessage(
        text
    ) {

        return addMessage(

            "lawyer",

            text

        );

    }


    /* دریافت تاریخچه گفتگو */

    function getMessages() {

        return messages.map(
            item => ({ ...item })
        );

    }


    /* ثبت یا ویرایش ارزیابی */

    function submitReview(
        rating,
        text = ""
    ) {

        return execute(() =>

            manager.submitReview(

                rating,

                text

            )

        );

    }


    /* کنترل دسترسی به صفحات */

    function isPageAllowed(pageId) {

        if (!isDemo()) {

            return false;

        }

        return manager.isPageAllowed(
            pageId
        );

    }


    /* بررسی زمان و اطلاع‌رسانی */

    function tick() {

        if (

            operating ||

            notifying

        ) {

            return getSnapshot();

        }

        const snapshot =
            getSnapshot();

        publish();

        return snapshot;

    }


    /* دریافت تاریخچه وضعیت */

    function getHistory() {

        return manager.getHistory();

    }


    /* دریافت سوابق تمدید */

    function getExtensionHistory() {

        return manager.getExtensionHistory();

    }


    /* دریافت بایگانی مشاوره‌ها */

    function getConsultationArchive() {

        return manager.getConsultationArchive();

    }


    /* دریافت اطلاع‌رسانی‌های آزمایشی */

    function getNotificationEvents() {

        return manager.getNotificationEvents();

    }


    /* بازنشانی برای درخواست جدید */

    function reset() {

        return execute(() => {

            if (!manager.reset()) {

                return false;

            }

            clearConsultationData();

            return true;

        });

    }


    /* رابط عمومی کنترل‌کننده */

    return Object.freeze({

        beginConsultation,

        selectTopic,

        selectType,

        selectLawyer,

        changeLawyer,

        bookImmediate,

        bookReserved,

        createInvoice,

        returnToBooking,

        acceptRules,

        beginPayment,

        confirmPayment,

        failPayment,

        retryPayment,

        returnToInvoice,

        cancelConsultation,

        startSession,

        startReservedSession,

        endSession,

        requestExtension,

        notifyLawyerAvailable,

        approveExtension,

        rejectExtension,

        cancelExtension,

        confirmExtensionPayment,

        sendMessage,

        receiveDemoLawyerMessage,

        getMessages,

        submitReview,

        isPageAllowed,

        getSnapshot,

        getHistory,

        getExtensionHistory,

        getConsultationArchive,

        getNotificationEvents,

        subscribe,

        tick,

        reset

    });

}


// END consultation-controller.js V1.0
