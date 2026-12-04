"use strict";

// Consultation State Management Module
// Version 2.0

/* وضعیت اصلی مشاوره */

const CONSULTATION_V2_STATES = Object.freeze({

    IDLE: "idle",
    SELECTING: "selecting",
    BOOKING: "booking",
    INVOICE: "invoice",
    PAYMENT: "payment",
    PAYMENT_FAILED: "payment_failed",
    PAID: "paid",
    RESERVED: "reserved",
    ACTIVE: "active",
    ENDED: "ended",
    CLOSED: "closed",
    CANCELLED: "cancelled"

});


/* وضعیت مستقل تمدید */

const CONSULTATION_V2_EXTENSION = Object.freeze({

    NONE: "none",
    WAITING_FOR_LAWYER: "waiting_for_lawyer",
    PENDING_APPROVAL: "pending_approval",
    AWAITING_PAYMENT: "awaiting_payment",
    APPROVED_AND_PAID: "approved_and_paid",
    REJECTED: "rejected",
    EXPIRED: "expired",
    CANCELLED: "cancelled"

});


/* وضعیت مستقل ارزیابی */

const CONSULTATION_V2_REVIEW = Object.freeze({

    NOT_AVAILABLE: "not_available",
    AVAILABLE: "available",
    SUBMITTED: "submitted",
    EDITABLE: "editable"

});


/* انتقال‌های اولیه مشاوره */

const CONSULTATION_V2_TRANSITIONS = Object.freeze({

    idle: Object.freeze(["selecting"]),

    selecting: Object.freeze([
        "idle",
        "booking"
    ]),

    booking: Object.freeze([
        "selecting",
        "invoice",
        "cancelled"
    ]),

    invoice: Object.freeze([
        "booking",
        "payment",
        "cancelled"
    ]),

    payment: Object.freeze([
        "invoice",
        "payment_failed",
        "paid",
        "reserved",
        "cancelled"
    ]),

    payment_failed: Object.freeze([
        "invoice",
        "payment",
        "cancelled"
    ]),

    paid: Object.freeze([]),

    reserved: Object.freeze([]),

    active: Object.freeze([]),

    ended: Object.freeze([]),

    closed: Object.freeze([]),

    cancelled: Object.freeze(["idle"])

});


/* ایجاد مدیر مستقل وضعیت */

function createConsultationStateManagerV2(options = {}) {

    const S = CONSULTATION_V2_STATES;
    const E = CONSULTATION_V2_EXTENSION;
    const R = CONSULTATION_V2_REVIEW;

    const config = options.config ||
        getConsultationConfig();

    const extensionConfig = config.extension;

    const now = typeof options.now === "function"
        ? options.now
        : Date.now;

    const checkSchedule =
        typeof options.checkSchedule === "function"
            ? options.checkSchedule
            : () => false;

    const positiveInteger = value =>
        Number.isSafeInteger(value) && value > 0;

    if (

        !positiveInteger(config.initialDurationMinutes) ||

        !positiveInteger(
            extensionConfig.postSessionWindowMinutes
        ) ||

        !positiveInteger(
            extensionConfig.lawyerResponseTimeoutSeconds
        ) ||

        !positiveInteger(
            extensionConfig.paymentTimeoutSeconds
        ) ||

        !Array.isArray(
            extensionConfig.allowedDurationsMinutes
        ) ||

        extensionConfig.allowedDurationsMinutes.length === 0 ||

        !extensionConfig.allowedDurationsMinutes.every(
            positiveInteger
        )

    ) {

        throw new Error(
            "Invalid consultation configuration"
        );

    }


    const allowedDurations = [
        ...extensionConfig.allowedDurationsMinutes
    ];

    const HISTORY_LIMIT = 500;

    let state = S.IDLE;

    let extensionState = E.NONE;

    let reviewState = R.NOT_AVAILABLE;

    let trackingCode = "";

    let sessionStartedAt = null;

    let sessionDeadline = null;

    let lastSessionEndedAt = null;

    let extensionWindowDeadline = null;

    let totalDurationMinutes = 0;

    let extensionRequest = null;

    let extensionSequence = 0;

    let revision = 0;

    let history = [];

    let usedPaymentIds = new Set();

    let reviewData = null;


    /* ثبت تاریخچه */

    function record(event, details = {}) {

        revision++;

        history.push({

            event,

            timestamp: now(),

            revision,

            state,

            extensionState,

            reviewState,

            details: { ...details }

        });

        if (history.length > HISTORY_LIMIT) {

            history.shift();

        }

    }


    /* تغییر وضعیت اصلی */

    function setState(nextState) {

        if (state === nextState) {

            return;

        }

        const previous = state;

        state = nextState;

        record("state_changed", {

            from: previous,

            to: nextState

        });

    }


    /* تغییر وضعیت تمدید */

    function setExtensionState(nextState) {

        if (extensionState === nextState) {

            return;

        }

        const previous = extensionState;

        extensionState = nextState;

        record("extension_state_changed", {

            from: previous,

            to: nextState

        });

    }


    /* تغییر وضعیت ارزیابی */

    function setReviewState(nextState) {

        if (reviewState === nextState) {

            return;

        }

        const previous = reviewState;

        reviewState = nextState;

        record("review_state_changed", {

            from: previous,

            to: nextState

        });

    }


    /* اعتبارسنجی وضعیت */

    function isValidState(value) {

        return typeof value === "string" &&

            Object.prototype.hasOwnProperty.call(
                CONSULTATION_V2_TRANSITIONS,
                value
            );

    }


    function canTransition(nextState) {

        if (!isValidState(nextState)) {

            return false;

        }

        return nextState === state ||

            CONSULTATION_V2_TRANSITIONS[
                state
            ].includes(nextState);

    }


    function transition(nextState) {

        if (!canTransition(nextState)) {

            return false;

        }

        /* پرداخت موفق فقط از مسیر اختصاصی */

        if (

            nextState !== state &&

            [S.PAID, S.RESERVED].includes(nextState)

        ) {

            return false;

        }

        setState(nextState);

        return true;

    }


    /* تشخیص درخواست تمدید باز */

    function hasPendingExtension() {

        return [

            E.WAITING_FOR_LAWYER,

            E.PENDING_APPROVAL,

            E.AWAITING_PAYMENT

        ].includes(extensionState);

    }


    /* خاتمه درخواست تمدید */

    function terminateExtension(nextState, reason) {

        if (!hasPendingExtension()) {

            return false;

        }

        if (extensionRequest) {

            extensionRequest.finishedAt = now();

            extensionRequest.reason = reason;

        }

        setExtensionState(nextState);

        record("extension_finished", { reason });

        return true;

    }


    /* پایان جلسه فعال */

    function finishActiveSessionAt(endedAt) {

        if (state !== S.ACTIVE) {

            return false;

        }

        lastSessionEndedAt = endedAt;

        extensionWindowDeadline = endedAt +

            extensionConfig.postSessionWindowMinutes *
            60000;

        sessionDeadline = null;

        setState(S.ENDED);

        setReviewState(

            reviewData
                ? R.EDITABLE
                : R.AVAILABLE

        );

        record("session_ended", {

            endedAt,

            extensionWindowDeadline

        });

        return true;

    }


    /* بررسی زمان و انقضای مهلت‌ها */

    function tick() {

        const time = now();

        if (

            state === S.ACTIVE &&

            sessionDeadline !== null &&

            time >= sessionDeadline

        ) {

            finishActiveSessionAt(sessionDeadline);

        }

        if (

            extensionState === E.WAITING_FOR_LAWYER &&

            state === S.ENDED &&

            time >= extensionWindowDeadline

        ) {

            terminateExtension(
                E.EXPIRED,
                "availability_timeout"
            );

        }

        if (

            extensionState === E.PENDING_APPROVAL &&

            extensionRequest &&

            time >= extensionRequest.responseDeadline

        ) {

            terminateExtension(
                E.EXPIRED,
                "response_timeout"
            );

        }

        if (

            extensionState === E.AWAITING_PAYMENT &&

            extensionRequest &&

            time >= extensionRequest.paymentDeadline

        ) {

            terminateExtension(
                E.EXPIRED,
                "payment_timeout"
            );

        }

        if (

            state === S.ENDED &&

            time >= extensionWindowDeadline &&

            !hasPendingExtension()

        ) {

            setState(S.CLOSED);

            record("consultation_closed");

        }

        return state;

    }


    /* دریافت وضعیت فعلی */

    function getState() {

        tick();

        return state;

    }


    /* ثبت پرداخت اولیه آزمایشی */

    function confirmInitialPayment(
        code,
        paymentId,
        immediate
    ) {

        if (

            !isPlatformDemo() ||

            state !== S.PAYMENT ||

            typeof code !== "string" ||

            !code.trim() ||

            typeof paymentId !== "string" ||

            !paymentId.trim() ||

            typeof immediate !== "boolean" ||

            usedPaymentIds.has(paymentId)

        ) {

            return false;

        }

        trackingCode = code;

        usedPaymentIds.add(paymentId);

        setState(

            immediate
                ? S.PAID
                : S.RESERVED

        );

        record("initial_demo_payment_confirmed");

        return true;

    }


    /* شروع جلسه */

    function startSession() {

        tick();

        if (

            !isPlatformDemo() ||

            state !== S.PAID ||

            !trackingCode

        ) {

            return false;

        }

        sessionStartedAt = now();

        totalDurationMinutes =
            config.initialDurationMinutes;

        sessionDeadline = sessionStartedAt +

            totalDurationMinutes * 60000;

        setState(S.ACTIVE);

        record("session_started");

        return true;

    }


    /* پایان اختیاری جلسه */

    function endSession() {

        tick();

        return finishActiveSessionAt(now());

    }


    /* بررسی امکان درخواست تمدید */

    function canRequestExtension() {

        tick();

        if (

            !isPlatformDemo() ||

            extensionConfig.enabled !== true ||

            hasPendingExtension()

        ) {

            return false;

        }

        if (state === S.ACTIVE) {

            return extensionConfig
                .allowDuringActiveSession === true;

        }

        return state === S.ENDED &&

            extensionConfig.allowAfterSessionEnd === true &&

            now() < extensionWindowDeadline;

    }


    /* آغاز مهلت پاسخ وکیل */

    function beginLawyerResponse() {

        tick();

        if (

            extensionState !== E.WAITING_FOR_LAWYER ||

            !extensionRequest

        ) {

            return false;

        }

        if (

            state === S.ENDED &&

            now() >= extensionWindowDeadline

        ) {

            return false;

        }

        const time = now();

        extensionRequest.lawyerAvailableAt = time;

        extensionRequest.responseDeadline = time +

            extensionConfig.lawyerResponseTimeoutSeconds *
            1000;

        setExtensionState(E.PENDING_APPROVAL);

        record("lawyer_response_timer_started");

        return true;

    }


    /* ثبت درخواست تمدید */

    function requestExtension(minutes, lawyerAvailable) {

        if (

            !canRequestExtension() ||

            !allowedDurations.includes(minutes) ||

            typeof lawyerAvailable !== "boolean"

        ) {

            return false;

        }

        extensionSequence++;

        extensionRequest = {

            id: extensionSequence,

            minutes,

            requestedAt: now(),

            lawyerAvailableAt: null,

            responseDeadline: null,

            approvedAt: null,

            paymentDeadline: null,

            paidAt: null,

            finishedAt: null,

            reason: null

        };

        setExtensionState(E.WAITING_FOR_LAWYER);

        record("extension_requested", {

            id: extensionSequence,

            minutes

        });

        if (lawyerAvailable) {

            beginLawyerResponse();

        }

        return true;

    }


    /* اعلام آماده شدن وکیل */

    function notifyLawyerAvailable() {

        return beginLawyerResponse();

    }


    /* بررسی ظرفیت زمانی آزمایشی */

    function isScheduleAvailable() {

        if (!extensionRequest) {

            return false;

        }

        try {

            return checkSchedule({

                requestId: extensionRequest.id,

                minutes: extensionRequest.minutes,

                sessionDeadline,

                currentTime: now(),

                trackingCode

            }) === true;

        } catch (error) {

            return false;

        }

    }


    /* تأیید تمدید توسط وکیل */

    function approveExtension() {

        tick();

        if (

            extensionState !== E.PENDING_APPROVAL ||

            !extensionRequest

        ) {

            return false;

        }

        if (!isScheduleAvailable()) {

            terminateExtension(
                E.REJECTED,
                "schedule_conflict"
            );

            tick();

            return false;

        }

        const time = now();

        extensionRequest.approvedAt = time;

        extensionRequest.paymentDeadline = time +

            extensionConfig.paymentTimeoutSeconds *
            1000;

        setExtensionState(E.AWAITING_PAYMENT);

        record("extension_approved");

        return true;

    }


    /* رد درخواست تمدید */

    function rejectExtension() {

        tick();

        if (

            extensionState !== E.PENDING_APPROVAL

        ) {

            return false;

        }

        const result = terminateExtension(

            E.REJECTED,

            "lawyer_rejected"

        );

        tick();

        return result;

    }


    /* انصراف مشتری */

    function cancelExtension() {

        tick();

        if (

            extensionConfig
                .allowCancellationBeforePayment !== true

        ) {

            return false;

        }

        const result = terminateExtension(

            E.CANCELLED,

            "customer_cancelled"

        );

        tick();

        return result;

    }


    /* پرداخت موفق آزمایشی تمدید */

    function confirmExtensionPayment(
        requestId,
        paymentId
    ) {

        tick();

        if (

            !isPlatformDemo() ||

            extensionState !== E.AWAITING_PAYMENT ||

            !extensionRequest ||

            requestId !== extensionRequest.id ||

            typeof paymentId !== "string" ||

            !paymentId.trim() ||

            usedPaymentIds.has(paymentId) ||

            ![S.ACTIVE, S.ENDED].includes(state)

        ) {

            return false;

        }

        if (!isScheduleAvailable()) {

            terminateExtension(
                E.REJECTED,
                "schedule_conflict"
            );

            tick();

            return false;

        }

        const time = now();

        const minutes = extensionRequest.minutes;

        const wasActive = state === S.ACTIVE;

        usedPaymentIds.add(paymentId);

        if (wasActive) {

            sessionDeadline += minutes * 60000;

        } else {

            sessionStartedAt = time;

            sessionDeadline = time + minutes * 60000;

            setState(S.ACTIVE);

        }

        totalDurationMinutes += minutes;

        extensionWindowDeadline = null;

        extensionRequest.paidAt = time;

        extensionRequest.finishedAt = time;

        setExtensionState(E.APPROVED_AND_PAID);

        setReviewState(R.NOT_AVAILABLE);

        record("extension_demo_payment_confirmed", {

            requestId,

            minutes,

            resumedSession: !wasActive

        });

        return true;

    }


    /* ثبت یا ویرایش ارزیابی */

    function submitReview(rating, text = "") {

        tick();

        if (

            ![S.ENDED, S.CLOSED].includes(state) ||

            ![R.AVAILABLE, R.EDITABLE].includes(
                reviewState
            ) ||

            !Number.isInteger(rating) ||

            rating < 1 ||

            rating > 5 ||

            typeof text !== "string" ||

            text.trim().length > 1000

        ) {

            return false;

        }

        const previous = reviewData;

        reviewData = {

            rating,

            text: text.trim(),

            createdAt: previous
                ? previous.createdAt
                : now(),

            updatedAt: now()

        };

        setReviewState(R.SUBMITTED);

        record(

            previous
                ? "review_updated"
                : "review_submitted"

        );

        return true;

    }


    /* بررسی امکان ارسال پیام */

    function canSendMessage() {

        tick();

        return state === S.ACTIVE;

    }


    /* بررسی عبور از پرداخت اولیه */

    function hasPaymentBarrier() {

        tick();

        return [

            S.PAID,

            S.RESERVED,

            S.ACTIVE,

            S.ENDED,

            S.CLOSED

        ].includes(state);

    }


    /* بررسی فعال بودن جلسه */

    function hasActiveSession() {

        tick();

        return state === S.ACTIVE;

    }


    /* بررسی خاتمه قطعی */

    function hasCompletionBarrier() {

        tick();

        return state === S.CLOSED;

    }


    /* زمان باقی‌مانده */

    function getRemainingSeconds() {

        tick();

        if (

            state !== S.ACTIVE ||

            sessionDeadline === null

        ) {

            return 0;

        }

        return Math.max(

            0,

            Math.ceil(
                (sessionDeadline - now()) / 1000
            )

        );

    }


    /* بررسی امکان لغو درخواست اولیه */

    function canCancel() {

        return [

            S.BOOKING,

            S.INVOICE,

            S.PAYMENT,

            S.PAYMENT_FAILED

        ].includes(state);

    }


    /* بررسی امکان ثبت درخواست جدید */

    function canStartNewRequest() {

        tick();

        return [

            S.IDLE,

            S.CANCELLED,

            S.CLOSED

        ].includes(state);

    }


    /* کنترل صفحات مجاز */

    function isPageAllowed(pageId) {

        tick();

        if (typeof pageId !== "string") {

            return false;

        }

        const pages = {

            idle: ["home"],

            selecting: [
                "topics",
                "types",
                "lawyers",
                "profile"
            ],

            booking: ["booking"],

            invoice: ["invoice"],

            payment: ["payment"],

            payment_failed: ["failed"],

            paid: ["receipt"],

            reserved: ["receipt"],

            active: ["room", "extension"],

            ended: [
                "room",
                "extension",
                "review",
                "completed"
            ],

            closed: [
                "room",
                "review",
                "completed"
            ],

            cancelled: ["home"]

        };

        if (

            pageId === "extension-payment" &&

            extensionState === E.AWAITING_PAYMENT

        ) {

            return true;

        }

        return pages[state].includes(pageId);

    }


    /* دریافت تاریخچه مستقل */

    function getHistory() {

        return history.map(entry => ({

            ...entry,

            details: { ...entry.details }

        }));

    }


    /* دریافت خلاصه وضعیت */

    function getSnapshot() {

        tick();

        return {

            state,

            extensionState,

            reviewState,

            trackingCode,

            revision,

            sessionStartedAt,

            sessionDeadline,

            lastSessionEndedAt,

            extensionWindowDeadline,

            totalDurationMinutes,

            remainingSeconds: getRemainingSeconds(),

            extensionRequest: extensionRequest
                ? { ...extensionRequest }
                : null,

            review: reviewData
                ? { ...reviewData }
                : null,

            activeSession: state === S.ACTIVE,

            pendingExtension: hasPendingExtension(),

            paymentBarrier: hasPaymentBarrier(),

            completionBarrier: hasCompletionBarrier(),

            canCancel: canCancel(),

            canStartNewRequest: canStartNewRequest()

        };

    }


    /* بازنشانی برای درخواست جدید */

    function reset() {

        if (!canStartNewRequest()) {

            return false;

        }

        state = S.IDLE;

        extensionState = E.NONE;

        reviewState = R.NOT_AVAILABLE;

        trackingCode = "";

        sessionStartedAt = null;

        sessionDeadline = null;

        lastSessionEndedAt = null;

        extensionWindowDeadline = null;

        totalDurationMinutes = 0;

        extensionRequest = null;

        reviewData = null;

        history = [];

        record("consultation_reset");

        return true;

    }


    /* رابط عمومی نسخه دوم */

    return Object.freeze({

        getState,

        isValidState,

        canTransition,

        transition,

        confirmInitialPayment,

        startSession,

        endSession,

        tick,

        canRequestExtension,

        requestExtension,

        notifyLawyerAvailable,

        approveExtension,

        rejectExtension,

        cancelExtension,

        confirmExtensionPayment,

        submitReview,

        canSendMessage,

        hasPaymentBarrier,

        hasActiveSession,

        hasCompletionBarrier,

        hasPendingExtension,

        getRemainingSeconds,

        canCancel,

        canStartNewRequest,

        isPageAllowed,

        getHistory,

        getSnapshot,

        reset

    });

}


// END consultation-state-v2.js V2.0
