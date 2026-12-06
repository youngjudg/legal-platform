"use strict";

// Consultation Controller
// Version 1.1

function createConsultationControllerV11(
    options = {}
) {

    const S = CONSULTATION_V22_STATES;

    const config =
        options.config || getConsultationConfig();

    const manager =
        createConsultationStateManagerV22({

            config,

            now: options.now,

            checkSchedule:
                options.checkSchedule,

            precheckSchedule: true,

            checkStart: options.checkBooking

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


    /* کنترل هماهنگی وکیل ـ V1.1 */

    function hasConsistentLawyer(state) {

        return (

            selectedLawyer !== null &&

            typeof selectedLawyer.id === "string" &&

            selectedLawyer.id.length > 0 &&

            state.lawyerId ===
                selectedLawyer.id

        );

    }


    /* کنترل هماهنگی رزرو ـ V1.1 */

    function hasConsistentBooking(state) {

        if (

            !hasConsistentLawyer(state) ||

            !booking ||

            booking.lawyerId !==
                selectedLawyer.id

        ) {

            return false;

        }

        if (booking.mode === "immediate") {

            return (

                booking.scheduledAt === null &&

                state.reservation === null

            );

        }

        if (booking.mode === "reserved") {

            return (

                Number.isSafeInteger(
                    booking.scheduledAt
                ) &&

                booking.scheduledAt >
                    state.snapshotAt &&

                state.reservation !== null &&

                state.reservation.lawyerId ===
                    selectedLawyer.id &&

                state.reservation.scheduledAt ===
                    booking.scheduledAt &&

                state.reservation.startedAt === null

            );

        }

        return false;

    }


    /* کنترل هماهنگی صورتحساب ـ V1.1 */

    function hasConsistentInvoice(state) {

        return (

            hasConsistentBooking(state) &&

            invoice !== null &&

            invoice.consultationId ===
                state.consultationId &&

            invoice.lawyerId ===
                selectedLawyer.id &&

            invoice.durationMinutes ===
                initialDurationMinutes &&

            validAmount(invoice.amount) &&

            invoice.demo === true

        );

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


    /* انتخاب موضوع ـ اصلاح V1.1 */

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

                if (!manager.clearLawyer()) {

                    return false;

                }

                topic = normalized;

                consultationType = "";

                clearSelection();

            }

            return true;

        });

    }


    /* انتخاب نوع مشاوره ـ اصلاح V1.1 */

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

                if (!manager.clearLawyer()) {

                    return false;

                }

                consultationType = normalized;

                clearSelection();

            }

            return true;

        });

    }


    /* انتخاب وکیل آزمایشی ـ اصلاح V1.1 */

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

                manager.clearLawyer();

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


    /* بازگشت به انتخاب وکیل ـ V1.1 */

    function changeLawyer() {

        return execute(() => {

            if (

                manager.getState() !==
                    S.BOOKING ||

                !manager.transition(S.SELECTING)

            ) {

                return false;

            }

            // ماشین حالت V2.2 هنگام انتقال
            // به SELECTING وکیل و رزرو را پاک می‌کند.

            clearSelection();

            return true;

        });

    }


    /* انتخاب مشاوره فوری ـ اصلاح V1.1 */

    function bookImmediate(
        lawyerAvailable
    ) {

        return execute(() => {

            const state =
                manager.getSnapshot();

            if (

                state.state !== S.BOOKING ||

                !hasConsistentLawyer(state) ||

                lawyerAvailable !== true ||
                !canUseBookingSlot(state.lawyerId, state.snapshotAt)

            ) {

                return false;

            }

            if (!manager.clearReservation()) {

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


    function canUseBookingSlot(lawyerId, start) {
        if (!options.checkBooking) return true;
        try {
            return options.checkBooking({
                lawyerId,
                start,
                end: start + initialDurationMinutes * 60000
            }) === true;
        } catch {
            return false;
        }
    }

    /* انتخاب مشاوره رزروشده ـ V1.1 */

    function bookReserved(scheduledAt) {

        return execute(() => {

            const state =
                manager.getSnapshot();

            if (

                state.state !== S.BOOKING ||

                !hasConsistentLawyer(state) ||

                !canUseBookingSlot(state.lawyerId, scheduledAt) ||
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


    /* ایجاد صورتحساب آزمایشی ـ V1.1 */

    function createInvoice(amount) {

        return execute(() => {

            const state =
                manager.getSnapshot();

            if (

                state.state !== S.BOOKING ||

                !hasConsistentBooking(state) ||

                !validAmount(amount)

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


    /* ورود به پرداخت آزمایشی ـ V1.1 */

    function beginPayment() {

        return execute(() => {

            const state =
                manager.getSnapshot();

            if (

                state.state !== S.INVOICE ||

                !acceptedRules ||

                !hasConsistentInvoice(state)

            ) {

                return false;

            }

            return manager.transition(
                S.PAYMENT
            );

        });

    }


    /* تأیید پرداخت اولیه آزمایشی ـ V1.1 */

    function confirmPayment(
        trackingCode,
        paymentId
    ) {

        return execute(() => {

            const state =
                manager.getSnapshot();

            if (

                state.state !== S.PAYMENT ||

                !acceptedRules ||

                !hasConsistentInvoice(state)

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


    /* تلاش مجدد برای پرداخت ـ V1.1 */

    function retryPayment() {

        return execute(() => {

            const state =
                manager.getSnapshot();

            if (

                state.state !== S.PAYMENT_FAILED ||

                !acceptedRules ||

                !hasConsistentInvoice(state)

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

    function failExtensionPayment(requestId) {
        return execute(() => manager.failExtensionPayment(requestId));
    }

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


    /* رابط عمومی کنترل‌کننده V1.1 */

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
        failExtensionPayment,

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


// END consultation-controller-v1.1.js V1.1
