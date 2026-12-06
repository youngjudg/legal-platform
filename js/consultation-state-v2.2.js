"use strict";

// Consultation State Management Module
// Version 2.2

const CONSULTATION_V22_STATES = Object.freeze({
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

const CONSULTATION_V22_EXTENSION = Object.freeze({
    NONE: "none",
    WAITING_FOR_LAWYER: "waiting_for_lawyer",
    PENDING_APPROVAL: "pending_approval",
    AWAITING_PAYMENT: "awaiting_payment",
    APPROVED_AND_PAID: "approved_and_paid",
    REJECTED: "rejected",
    EXPIRED: "expired",
    CANCELLED: "cancelled"
});

const CONSULTATION_V22_REVIEW = Object.freeze({
    NOT_AVAILABLE: "not_available",
    AVAILABLE: "available",
    SUBMITTED: "submitted",
    EDITABLE: "editable"
});

const CONSULTATION_V22_TRANSITIONS = Object.freeze({
    idle: Object.freeze(["selecting"]),
    selecting: Object.freeze(["idle", "booking"]),
    booking: Object.freeze([
        "selecting", "invoice", "cancelled"
    ]),
    invoice: Object.freeze([
        "booking", "payment", "cancelled"
    ]),
    payment: Object.freeze([
        "invoice", "payment_failed", "cancelled"
    ]),
    payment_failed: Object.freeze([
        "invoice", "payment", "cancelled"
    ]),
    paid: Object.freeze([]),
    reserved: Object.freeze([]),
    active: Object.freeze([]),
    ended: Object.freeze([]),
    closed: Object.freeze([]),
    cancelled: Object.freeze(["idle"])
});

function createConsultationStateManagerV22(
    options = {}
) {

    const S = CONSULTATION_V22_STATES;
    const E = CONSULTATION_V22_EXTENSION;
    const R = CONSULTATION_V22_REVIEW;

    const sourceConfig =
        options.config || getConsultationConfig();

    const positiveInteger = value =>
        Number.isSafeInteger(value) &&
        value > 0;

    const validTimestamp = value =>
        Number.isSafeInteger(value) &&
        value >= 0;

    const normalizeId = value =>
        typeof value === "string"
            ? value.trim()
            : "";

    /* اعتبارسنجی تنظیمات */

    if (
        !sourceConfig ||
        !sourceConfig.extension ||
        !sourceConfig.review
    ) {
        throw new Error(
            "Invalid consultation configuration"
        );
    }

    const sourceExtension =
        sourceConfig.extension;

    if (
        !positiveInteger(
            sourceConfig.initialDurationMinutes
        ) ||
        !positiveInteger(
            sourceConfig.warningBeforeEndMinutes
        ) ||
        sourceConfig.warningBeforeEndMinutes >
            sourceConfig.initialDurationMinutes ||
        !positiveInteger(
            sourceExtension.postSessionWindowMinutes
        ) ||
        !positiveInteger(
            sourceExtension.lawyerResponseTimeoutSeconds
        ) ||
        !positiveInteger(
            sourceExtension.paymentTimeoutSeconds
        ) ||
        !Array.isArray(
            sourceExtension.allowedDurationsMinutes
        ) ||
        sourceExtension.allowedDurationsMinutes.length === 0 ||
        !sourceExtension.allowedDurationsMinutes.every(
            positiveInteger
        ) ||
        new Set(
            sourceExtension.allowedDurationsMinutes
        ).size !==
            sourceExtension.allowedDurationsMinutes.length
    ) {
        throw new Error(
            "Invalid consultation timing configuration"
        );
    }

    const extensionConfig = Object.freeze({
        ...sourceExtension,
        allowedDurationsMinutes: Object.freeze([
            ...sourceExtension.allowedDurationsMinutes
        ])
    });

    const reviewConfig = Object.freeze({
        ...sourceConfig.review
    });

    const config = Object.freeze({
        initialDurationMinutes:
            sourceConfig.initialDurationMinutes,
        warningBeforeEndMinutes:
            sourceConfig.warningBeforeEndMinutes,
        extension: extensionConfig,
        review: reviewConfig
    });

    /* کنترل سیاست‌های الزامی */

    const requiredExtensionPolicies = [
        "renewWindowAfterSuccessfulExtension",
        "requireLawyerApproval",
        "waitForLawyerAvailability",
        "allowFullResponseTimeAfterAvailability",
        "requireSuccessfulPayment",
        "reserveLawyerCapacityDuringPayment",
        "preventDuplicateRequests",
        "preventDuplicatePayments",
        "requireScheduleConflictCheck",
        "allowRetryWithinValidWindow",
        "preserveTrackingCode",
        "preserveConversationHistory",
        "readOnlyBetweenSessions",
        "excludeInactiveTimeFromDuration",
        "retainExtensionHistory"
    ];

    const forbiddenExtensionPolicies = [
        "pauseResponseTimerOnOffline",
        "resetResponseTimerOnReconnect",
        "resetPaymentTimerOnNavigation",
        "pauseSessionTimerDuringExtension",
        "allowReopeningAfterFinalClosure"
    ];

    for (const key of requiredExtensionPolicies) {
        if (extensionConfig[key] !== true) {
            throw new Error(
                "Unsupported extension policy: " + key
            );
        }
    }

    for (const key of forbiddenExtensionPolicies) {
        if (extensionConfig[key] !== false) {
            throw new Error(
                "Unsupported extension policy: " + key
            );
        }
    }

    if (
        extensionConfig.windowStartsFrom !==
            "latestSessionEnd" ||
        extensionConfig.responseTimerStartsFrom !==
            "lawyerAvailable" ||
        extensionConfig.availabilityDeadline !==
            "postSessionWindowEnd" ||
        extensionConfig.paymentTimerStartsFrom !==
            "lawyerApproval"
    ) {
        throw new Error(
            "Unsupported consultation timing policy"
        );
    }

    const configurableBooleanPolicies = [
        "enabled",
        "allowDuringActiveSession",
        "allowAfterSessionEnd",
        "allowCancellationBeforePayment",
        "notifyLawyerOnRequest",
        "notifyCustomerOnApproval",
        "notifyCustomerOnRejection",
        "notifyCustomerOnExpiration"
    ];

    for (const key of configurableBooleanPolicies) {
        if (
            typeof extensionConfig[key] !== "boolean"
        ) {
            throw new Error(
                "Invalid extension policy: " + key
            );
        }
    }

    const requiredReviewPolicies = [
        "allowImmediatelyAfterSessionEnd",
        "preventReviewFromBlockingExtension",
        "allowEditAfterSuccessfulExtension",
        "preventDuplicateReviews"
    ];

    for (const key of requiredReviewPolicies) {
        if (reviewConfig[key] !== true) {
            throw new Error(
                "Unsupported review policy: " + key
            );
        }
    }

    /* ساعت قابل تزریق */

    const clock =
        typeof options.now === "function"
            ? options.now
            : Date.now;

    let lastClockTime = null;

    function readTime() {
        const time = clock();

        if (!validTimestamp(time)) {
            throw new Error(
                "Invalid consultation clock"
            );
        }

        if (
            lastClockTime !== null &&
            time < lastClockTime
        ) {
            return lastClockTime;
        }

        lastClockTime = time;

        return time;
    }

    function addTime(time, duration) {
        const result = time + duration;

        if (!validTimestamp(result)) {
            throw new Error(
                "Invalid consultation deadline"
            );
        }

        return result;
    }

    const checkSchedule =
        typeof options.checkSchedule === "function"
            ? options.checkSchedule
            : () => false;

    /* متغیرهای داخلی */

    const HISTORY_LIMIT = 500;

    let state = S.IDLE;
    let extensionState = E.NONE;
    let reviewState = R.NOT_AVAILABLE;

    let trackingCode = "";
    let receipt = null;
    let lawyerId = "";
    let reservation = null;

    let sessionStartedAt = null;
    let sessionDeadline = null;
    let lastSessionEndedAt = null;
    let extensionWindowDeadline = null;

    let totalDurationMinutes = 0;
    let elapsedSessionMilliseconds = 0;

    let extensionRequest = null;
    let extensionSequence = 0;
    let consultationSequence = 1;
    let revision = 0;

    let history = [];
    let extensionHistory = [];
    let consultationArchive = [];
    let notificationEvents = [];

    let capacityReservation = null;

    const usedPaymentIds = new Set();
    const usedTrackingCodes = new Set();

    let reviewData = null;

    /* ثبت رویداد */

    function record(
        event,
        details = {},
        time = readTime()
    ) {
        revision++;

        history.push({
            event,
            timestamp: time,
            revision,
            consultationId: consultationSequence,
            state,
            extensionState,
            reviewState,
            details: { ...details }
        });

        if (history.length > HISTORY_LIMIT) {
            history.shift();
        }
    }

    function queueNotification(
        event,
        recipient,
        time
    ) {
        notificationEvents.push({
            event,
            recipient,
            timestamp: time,
            consultationId: consultationSequence,
            requestId: extensionRequest
                ? extensionRequest.id
                : null,
            trackingCode,
            lawyerId,
            status: "demo_pending"
        });
    }

    function setState(nextState, time) {
        if (state === nextState) {
            return;
        }

        const previous = state;

        state = nextState;

        record(
            "state_changed",
            {
                from: previous,
                to: nextState
            },
            time
        );
    }

    function setExtensionState(
        nextState,
        time
    ) {
        if (extensionState === nextState) {
            return;
        }

        const previous = extensionState;

        extensionState = nextState;

        record(
            "extension_state_changed",
            {
                from: previous,
                to: nextState
            },
            time
        );
    }

    function setReviewState(nextState, time) {
        if (reviewState === nextState) {
            return;
        }

        const previous = reviewState;

        reviewState = nextState;

        record(
            "review_state_changed",
            {
                from: previous,
                to: nextState
            },
            time
        );
    }

    function hasPendingExtensionInternal() {
        return [
            E.WAITING_FOR_LAWYER,
            E.PENDING_APPROVAL,
            E.AWAITING_PAYMENT
        ].includes(extensionState);
    }

    function matchesExtensionRequest(
        requestId
    ) {
        return (
            Number.isSafeInteger(requestId) &&
            extensionRequest !== null &&
            extensionRequest.id === requestId
        );
    }

    function isValidState(value) {
        return (
            typeof value === "string" &&
            Object.prototype.hasOwnProperty.call(
                CONSULTATION_V22_TRANSITIONS,
                value
            )
        );
    }

    function canTransitionInternal(
        nextState
    ) {
        return (
            isValidState(nextState) &&
            (
                nextState === state ||
                CONSULTATION_V22_TRANSITIONS[
                    state
                ].includes(nextState)
            )
        );
    }

    function canTransition(nextState) {
        tick();

        return canTransitionInternal(
            nextState
        );
    }

    /* پاکسازی داخلی رزرو ـ V2.2 */

    function clearReservationAt(time) {
        if (reservation === null) {
            return true;
        }

        const previous = reservation;

        reservation = null;

        record(
            "demo_reservation_cleared",
            {
                lawyerId: previous.lawyerId,
                scheduledAt: previous.scheduledAt
            },
            time
        );

        return true;
    }

    /* پاکسازی داخلی وکیل ـ V2.2 */

    function clearLawyerAt(time) {
        clearReservationAt(time);

        if (!lawyerId) {
            return true;
        }

        const previousLawyerId = lawyerId;

        lawyerId = "";

        record(
            "demo_lawyer_cleared",
            {
                lawyerId: previousLawyerId
            },
            time
        );

        return true;
    }

    /* پاکسازی عمومی رزرو ـ V2.2 */

    function clearReservation() {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            ![
                S.SELECTING,
                S.BOOKING
            ].includes(state)
        ) {
            return false;
        }

        return clearReservationAt(time);
    }

    /* پاکسازی عمومی وکیل ـ V2.2 */

    function clearLawyer() {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            state !== S.SELECTING
        ) {
            return false;
        }

        return clearLawyerAt(time);
    }

    /* انتقال عمومی اصلاح‌شده ـ V2.2 */

    function transition(nextState) {
        const time = readTime();

        tickAt(time);

        if (!canTransitionInternal(nextState)) {
            return false;
        }

        if (
            state === S.CANCELLED &&
            nextState === S.IDLE
        ) {
            return reset();
        }

        if (
            (
                state === S.BOOKING &&
                nextState === S.SELECTING
            ) ||
            (
                state === S.SELECTING &&
                nextState === S.IDLE
            )
        ) {
            clearLawyerAt(time);
        }

        setState(nextState, time);

        return true;
    }

    /* ثبت وکیل انتخاب‌شده */

    function bindLawyer(value) {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            ![
                S.SELECTING,
                S.BOOKING
            ].includes(state)
        ) {
            return false;
        }

        const id =
            Number.isSafeInteger(value) &&
            value > 0
                ? String(value)
                : normalizeId(value);

        if (!id) {
            return false;
        }

        if (lawyerId !== id) {
            clearReservationAt(time);
        }

        lawyerId = id;

        record(
            "demo_lawyer_bound",
            { lawyerId },
            time
        );

        return true;
    }

    /* تعیین زمان رزرو آزمایشی */

    function setReservation(scheduledAt) {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            state !== S.BOOKING ||
            !lawyerId ||
            !validTimestamp(scheduledAt) ||
            scheduledAt <= time
        ) {
            return false;
        }

        reservation = {
            scheduledAt,
            lawyerId,
            startedAt: null
        };

        record(
            "demo_reservation_created",
            { scheduledAt },
            time
        );

        return true;
    }

    /* بررسی ظرفیت تمدید */

    function isScheduleAvailable(time, candidate = extensionRequest) {
        if (!candidate || !lawyerId) {
            return false;
        }

        try {
            return checkSchedule({
                consultationId:
                    consultationSequence,
                requestId:
                    candidate.id,
                lawyerId,
                minutes:
                    candidate.minutes,
                sessionDeadline,
                currentTime: time,
                trackingCode,
                capacityReservation:
                    capacityReservation
                        ? { ...capacityReservation }
                        : null
            }) === true;
        } catch (error) {
            return false;
        }
    }

    function reserveLawyerCapacity(
        requestId,
        paymentDeadline,
        time
    ) {
        if (
            !matchesExtensionRequest(requestId) ||
            capacityReservation !== null ||
            !isScheduleAvailable(time)
        ) {
            return false;
        }

        capacityReservation = {
            requestId,
            consultationId:
                consultationSequence,
            lawyerId,
            minutes:
                extensionRequest.minutes,
            reservedAt: time,
            expiresAt: paymentDeadline,
            status: "held"
        };

        record(
            "demo_capacity_reserved",
            { requestId },
            time
        );

        return true;
    }

    function releaseLawyerCapacity(
        requestId,
        reason,
        time
    ) {
        if (
            !capacityReservation ||
            capacityReservation.requestId !==
                requestId
        ) {
            return false;
        }

        capacityReservation = null;

        record(
            "demo_capacity_released",
            {
                requestId,
                reason
            },
            time
        );

        return true;
    }

    function confirmLawyerCapacity(
        requestId,
        time
    ) {
        if (
            !capacityReservation ||
            capacityReservation.requestId !==
                requestId ||
            capacityReservation.lawyerId !==
                lawyerId ||
            time >=
                capacityReservation.expiresAt ||
            !isScheduleAvailable(time)
        ) {
            return false;
        }

        capacityReservation = null;

        record(
            "demo_capacity_confirmed",
            { requestId },
            time
        );

        return true;
    }

    /* بایگانی تمدید */

    function archiveExtension() {
        if (!extensionRequest) {
            return;
        }

        if (
            extensionHistory.some(
                item =>
                    item.id === extensionRequest.id
            )
        ) {
            return;
        }

        extensionHistory.push({
            ...extensionRequest,
            finalState: extensionState
        });
    }

    function terminateExtension(
        nextState,
        reason,
        time
    ) {
        if (
            !hasPendingExtensionInternal() ||
            !extensionRequest
        ) {
            return false;
        }

        extensionRequest.finishedAt = time;
        extensionRequest.reason = reason;

        releaseLawyerCapacity(
            extensionRequest.id,
            reason,
            time
        );

        setExtensionState(
            nextState,
            time
        );

        archiveExtension();

        record(
            "extension_finished",
            {
                requestId:
                    extensionRequest.id,
                reason
            },
            time
        );

        if (
            nextState === E.REJECTED &&
            extensionConfig
                .notifyCustomerOnRejection
        ) {
            queueNotification(
                "extension_rejected",
                "customer",
                time
            );
        }

        if (
            nextState === E.EXPIRED &&
            extensionConfig
                .notifyCustomerOnExpiration
        ) {
            queueNotification(
                "extension_expired",
                "customer",
                time
            );
        }

        return true;
    }

    /* پایان جلسه فعال */

    function finishActiveSessionAt(endedAt) {
        if (state !== S.ACTIVE) {
            return false;
        }

        elapsedSessionMilliseconds +=
            Math.max(
                0,
                endedAt - sessionStartedAt
            );

        lastSessionEndedAt = endedAt;

        extensionWindowDeadline = addTime(
            endedAt,
            extensionConfig
                .postSessionWindowMinutes * 60000
        );

        sessionDeadline = null;

        setState(S.ENDED, endedAt);

        setReviewState(
            reviewData
                ? R.EDITABLE
                : R.AVAILABLE,
            endedAt
        );

        record(
            "session_ended",
            {
                endedAt,
                extensionWindowDeadline
            },
            endedAt
        );

        return true;
    }

    /* بررسی زمان */

    function tickAt(time) {
        if (
            state === S.ACTIVE &&
            sessionDeadline !== null &&
            time >= sessionDeadline
        ) {
            finishActiveSessionAt(
                sessionDeadline
            );
        }

        if (
            extensionState ===
                E.WAITING_FOR_LAWYER &&
            state === S.ENDED &&
            time >= extensionWindowDeadline
        ) {
            terminateExtension(
                E.EXPIRED,
                "availability_timeout",
                extensionWindowDeadline
            );
        }

        if (
            extensionState ===
                E.PENDING_APPROVAL &&
            extensionRequest &&
            time >=
                extensionRequest.responseDeadline
        ) {
            terminateExtension(
                E.EXPIRED,
                "response_timeout",
                extensionRequest.responseDeadline
            );
        }

        if (
            extensionState ===
                E.AWAITING_PAYMENT &&
            extensionRequest &&
            time >=
                extensionRequest.paymentDeadline
        ) {
            terminateExtension(
                E.EXPIRED,
                "payment_timeout",
                extensionRequest.paymentDeadline
            );
        }

        if (
            state === S.ENDED &&
            time >= extensionWindowDeadline &&
            !hasPendingExtensionInternal()
        ) {
            setState(S.CLOSED, time);

            record(
                "consultation_closed",
                {},
                time
            );
        }

        return state;
    }

    function tick() {
        return tickAt(readTime());
    }

    function getState() {
        return tick();
    }

    /* پرداخت اولیه آزمایشی */

    function confirmInitialPayment(
        code,
        paymentId,
        immediate
    ) {
        const time = readTime();

        tickAt(time);

        const normalizedCode =
            normalizeId(code);

        const normalizedPaymentId =
            normalizeId(paymentId);

        if (
            !isPlatformDemo() ||
            state !== S.PAYMENT ||
            !lawyerId ||
            !normalizedCode ||
            !normalizedPaymentId ||
            typeof immediate !== "boolean" ||
            usedPaymentIds.has(
                normalizedPaymentId
            ) ||
            usedTrackingCodes.has(
                normalizedCode
            )
        ) {
            return false;
        }

        if (
            !immediate &&
            (
                !reservation ||
                reservation.lawyerId !== lawyerId ||
                reservation.scheduledAt <= time
            )
        ) {
            return false;
        }

        trackingCode = normalizedCode;
        receipt = { paidAt: time, status: immediate ? S.PAID : S.RESERVED };

        usedPaymentIds.add(
            normalizedPaymentId
        );

        usedTrackingCodes.add(
            normalizedCode
        );

        if (immediate) {
            clearReservationAt(time);
        }

        setState(
            immediate
                ? S.PAID
                : S.RESERVED,
            time
        );

        record(
            "initial_demo_payment_confirmed",
            {},
            time
        );

        return true;
    }

    /* آغاز جلسه */

    function activateSession(time) {
        const duration =
            config.initialDurationMinutes;

        const newDeadline = addTime(
            time,
            duration * 60000
        );

        sessionStartedAt = time;
        sessionDeadline = newDeadline;
        totalDurationMinutes = duration;
        elapsedSessionMilliseconds = 0;

        setState(S.ACTIVE, time);

        record(
            "session_started",
            {},
            time
        );

        return true;
    }

    function canStartInCalendar(time) {
        if (typeof options.checkStart !== "function") return true;
        try {
            return options.checkStart({
                lawyerId,
                start: time,
                end: addTime(time, config.initialDurationMinutes * 60000)
            }) === true;
        } catch {
            return false;
        }
    }

    function startSession() {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            state !== S.PAID ||
            !trackingCode ||
            !lawyerId ||
            !canStartInCalendar(time)
        ) {
            return false;
        }

        return activateSession(time);
    }

    function startReservedSession(
        customerReady,
        lawyerReady
    ) {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            state !== S.RESERVED ||
            !reservation ||
            !trackingCode ||
            reservation.lawyerId !== lawyerId ||
            reservation.startedAt !== null ||
            customerReady !== true ||
            lawyerReady !== true ||
            time < reservation.scheduledAt ||
            !canStartInCalendar(time)
        ) {
            return false;
        }

        activateSession(time);

        reservation.startedAt = time;

        record(
            "reserved_session_started",
            {
                scheduledAt:
                    reservation.scheduledAt,
                startedAt: time
            },
            time
        );

        return true;
    }

    function endSession() {
        const time = readTime();

        tickAt(time);

        return finishActiveSessionAt(time);
    }

    /* امکان درخواست تمدید */

    function canRequestExtensionAt(time) {
        if (
            !isPlatformDemo() ||
            extensionConfig.enabled !== true ||
            hasPendingExtensionInternal()
        ) {
            return false;
        }

        if (state === S.ACTIVE) {
            return extensionConfig
                .allowDuringActiveSession === true;
        }

        return (
            state === S.ENDED &&
            extensionConfig
                .allowAfterSessionEnd === true &&
            time < extensionWindowDeadline
        );
    }

    function canRequestExtension() {
        const time = readTime();

        tickAt(time);

        return canRequestExtensionAt(time);
    }

    /* آغاز مهلت پاسخ وکیل */

    function beginLawyerResponse(
        requestId,
        time
    ) {
        if (
            !isPlatformDemo() ||
            !matchesExtensionRequest(requestId) ||
            extensionState !==
                E.WAITING_FOR_LAWYER
        ) {
            return false;
        }

        if (
            state === S.ENDED &&
            time >= extensionWindowDeadline
        ) {
            return false;
        }

        extensionRequest.lawyerAvailableAt =
            time;

        extensionRequest.responseDeadline =
            addTime(
                time,
                extensionConfig
                    .lawyerResponseTimeoutSeconds *
                    1000
            );

        setExtensionState(
            E.PENDING_APPROVAL,
            time
        );

        record(
            "lawyer_response_timer_started",
            { requestId },
            time
        );

        return true;
    }

    /* ایجاد درخواست تمدید */

    function requestExtension(
        minutes,
        lawyerAvailable
    ) {
        const time = readTime();

        tickAt(time);

        if (
            !canRequestExtensionAt(time) ||
            !lawyerId ||
            !extensionConfig
                .allowedDurationsMinutes
                .includes(minutes) ||
            typeof lawyerAvailable !== "boolean"
        ) {
            return false;
        }

        if (options.precheckSchedule &&
            !isScheduleAvailable(time, { id: extensionSequence + 1, minutes })) {
            return false;
        }

        extensionSequence++;

        extensionRequest = {
            id: extensionSequence,
            consultationId:
                consultationSequence,
            lawyerId,
            trackingCode,
            minutes,
            requestedAt: time,
            lawyerAvailableAt: null,
            responseDeadline: null,
            approvedAt: null,
            paymentDeadline: null,
            paidAt: null,
            finishedAt: null,
            reason: null
        };

        setExtensionState(
            E.WAITING_FOR_LAWYER,
            time
        );

        record(
            "extension_requested",
            {
                requestId:
                    extensionSequence,
                minutes
            },
            time
        );

        if (
            extensionConfig
                .notifyLawyerOnRequest
        ) {
            queueNotification(
                "extension_requested",
                "lawyer",
                time
            );
        }

        if (lawyerAvailable) {
            beginLawyerResponse(
                extensionSequence,
                time
            );
        }

        return true;
    }

    function notifyLawyerAvailable(requestId) {
        const time = readTime();

        tickAt(time);

        return beginLawyerResponse(
            requestId,
            time
        );
    }

    /* تأیید تمدید */

    function approveExtension(requestId) {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            !matchesExtensionRequest(requestId) ||
            extensionState !==
                E.PENDING_APPROVAL
        ) {
            return false;
        }

        const paymentDeadline = addTime(
            time,
            extensionConfig
                .paymentTimeoutSeconds * 1000
        );

        if (
            !reserveLawyerCapacity(
                requestId,
                paymentDeadline,
                time
            )
        ) {
            terminateExtension(
                E.REJECTED,
                "schedule_conflict",
                time
            );

            tickAt(time);

            return false;
        }

        extensionRequest.approvedAt = time;

        extensionRequest.paymentStatus = "pending";
        extensionRequest.paymentDeadline =
            paymentDeadline;

        setExtensionState(
            E.AWAITING_PAYMENT,
            time
        );

        record(
            "extension_approved",
            { requestId },
            time
        );

        if (
            extensionConfig
                .notifyCustomerOnApproval
        ) {
            queueNotification(
                "extension_approved",
                "customer",
                time
            );
        }

        return true;
    }

    function rejectExtension(requestId) {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            !matchesExtensionRequest(requestId) ||
            extensionState !==
                E.PENDING_APPROVAL
        ) {
            return false;
        }

        const result = terminateExtension(
            E.REJECTED,
            "lawyer_rejected",
            time
        );

        tickAt(time);

        return result;
    }

    function cancelExtension(requestId) {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            !matchesExtensionRequest(requestId) ||
            extensionConfig
                .allowCancellationBeforePayment !==
                true
        ) {
            return false;
        }

        const result = terminateExtension(
            E.CANCELLED,
            "customer_cancelled",
            time
        );

        tickAt(time);

        return result;
    }

    /* پرداخت آزمایشی تمدید */

    function failExtensionPayment(requestId) {
        const time = readTime();
        tickAt(time);
        if (!isPlatformDemo() || !matchesExtensionRequest(requestId) ||
            extensionState !== E.AWAITING_PAYMENT ||
            extensionRequest.paymentStatus === "failed") {
            return false;
        }

        extensionRequest.paymentStatus = "failed";
        record("extension_demo_payment_failed", { requestId }, time);
        return true;
    }

    function confirmExtensionPayment(
        requestId,
        paymentId
    ) {
        const time = readTime();

        tickAt(time);

        const normalizedPaymentId =
            normalizeId(paymentId);

        if (
            !isPlatformDemo() ||
            !matchesExtensionRequest(requestId) ||
            extensionState !==
                E.AWAITING_PAYMENT ||
            !normalizedPaymentId ||
            usedPaymentIds.has(
                normalizedPaymentId
            ) ||
            ![
                S.ACTIVE,
                S.ENDED
            ].includes(state)
        ) {
            return false;
        }

        const minutes =
            extensionRequest.minutes;

        const wasActive =
            state === S.ACTIVE;

        const newDeadline = addTime(
            wasActive
                ? sessionDeadline
                : time,
            minutes * 60000
        );

        const newTotalDuration =
            totalDurationMinutes + minutes;

        if (
            !positiveInteger(newTotalDuration)
        ) {
            return false;
        }

        if (
            !confirmLawyerCapacity(
                requestId,
                time
            )
        ) {
            terminateExtension(
                E.REJECTED,
                "schedule_conflict",
                time
            );

            tickAt(time);

            return false;
        }

        usedPaymentIds.add(
            normalizedPaymentId
        );

        if (!wasActive) {
            sessionStartedAt = time;
        }

        sessionDeadline = newDeadline;

        totalDurationMinutes =
            newTotalDuration;

        extensionWindowDeadline = null;

        extensionRequest.paymentStatus = "paid";
        extensionRequest.paidAt = time;
        extensionRequest.finishedAt = time;
        extensionRequest.reason = "paid";

        setState(S.ACTIVE, time);

        setExtensionState(
            E.APPROVED_AND_PAID,
            time
        );

        setReviewState(
            R.NOT_AVAILABLE,
            time
        );

        archiveExtension();

        record(
            "extension_demo_payment_confirmed",
            {
                requestId,
                minutes,
                resumedSession:
                    !wasActive
            },
            time
        );

        return true;
    }

    /* ثبت و ویرایش ارزیابی */

    function submitReview(
        rating,
        text = ""
    ) {
        const time = readTime();

        tickAt(time);

        if (
            !isPlatformDemo() ||
            ![
                S.ENDED,
                S.CLOSED
            ].includes(state) ||
            ![
                R.AVAILABLE,
                R.EDITABLE
            ].includes(reviewState) ||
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
                : time,
            updatedAt: time
        };

        setReviewState(
            R.SUBMITTED,
            time
        );

        record(
            previous
                ? "review_updated"
                : "review_submitted",
            {},
            time
        );

        return true;
    }

    /* کنترل وضعیت‌ها */

    function canSendMessage() {
        tick();

        return (
            isPlatformDemo() &&
            state === S.ACTIVE
        );
    }

    function hasPaymentBarrierInternal() {
        return [
            S.PAID,
            S.RESERVED,
            S.ACTIVE,
            S.ENDED,
            S.CLOSED
        ].includes(state);
    }

    function hasPaymentBarrier() {
        tick();

        return hasPaymentBarrierInternal();
    }

    function hasActiveSession() {
        tick();

        return state === S.ACTIVE;
    }

    function hasCompletionBarrier() {
        tick();

        return state === S.CLOSED;
    }

    function hasPendingExtension() {
        tick();

        return hasPendingExtensionInternal();
    }

    /* محاسبه زمان باقی‌مانده */

    function remainingSecondsAt(time) {
        if (
            state !== S.ACTIVE ||
            sessionDeadline === null
        ) {
            return 0;
        }

        return Math.max(
            0,
            Math.ceil(
                (sessionDeadline - time) / 1000
            )
        );
    }

    function getRemainingSeconds() {
        const time = readTime();

        tickAt(time);

        return remainingSecondsAt(time);
    }

    function elapsedSecondsAt(time) {
        let elapsed =
            elapsedSessionMilliseconds;

        if (
            state === S.ACTIVE &&
            sessionStartedAt !== null
        ) {
            elapsed += Math.max(
                0,
                Math.min(
                    time,
                    sessionDeadline
                ) - sessionStartedAt
            );
        }

        return Math.floor(elapsed / 1000);
    }

    function getElapsedSeconds() {
        const time = readTime();

        tickAt(time);

        return elapsedSecondsAt(time);
    }

    function shouldShowSessionWarning() {
        const time = readTime();

        tickAt(time);

        const remaining =
            remainingSecondsAt(time);

        return (
            state === S.ACTIVE &&
            remaining > 0 &&
            remaining <=
                config.warningBeforeEndMinutes *
                60
        );
    }

    /* کنترل لغو و شروع درخواست جدید */

    function canCancelInternal() {
        return [
            S.BOOKING,
            S.INVOICE,
            S.PAYMENT,
            S.PAYMENT_FAILED
        ].includes(state);
    }

    function canCancel() {
        tick();

        return canCancelInternal();
    }

    function canStartNewRequestInternal() {
        return [
            S.IDLE,
            S.CANCELLED,
            S.CLOSED
        ].includes(state);
    }

    function canStartNewRequest() {
        tick();

        return canStartNewRequestInternal();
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
            extensionState ===
                E.AWAITING_PAYMENT
        ) {
            return true;
        }

        return pages[state].includes(pageId);
    }

    /* دریافت تاریخچه */

    function getHistory() {
        tick();

        return history.map(entry => ({
            ...entry,
            details: {
                ...entry.details
            }
        }));
    }

    function getExtensionHistory() {
        tick();

        return extensionHistory.map(
            entry => ({ ...entry })
        );
    }

    function getConsultationArchive() {
        return consultationArchive.map(
            entry => ({
                ...entry,
                reservation: entry.reservation
                    ? { ...entry.reservation }
                    : null,
                review: entry.review
                    ? { ...entry.review }
                    : null,
                extensions: entry.extensions.map(
                    item => ({ ...item })
                )
            })
        );
    }

    function getNotificationEvents() {
        tick();

        return notificationEvents.map(
            entry => ({ ...entry })
        );
    }

    function getCapacityReservation() {
        tick();

        return capacityReservation
            ? { ...capacityReservation }
            : null;
    }

    /* دریافت وضعیت یکپارچه */

    function getSnapshot() {
        const time = readTime();

        tickAt(time);

        const remaining =
            remainingSecondsAt(time);

        return {
            consultationId:
                consultationSequence,
            snapshotAt: time,
            state,
            extensionState,
            reviewState,
            trackingCode,
            receipt: receipt ? { ...receipt } : null,
            lawyerId,
            revision,
            reservation: reservation
                ? { ...reservation }
                : null,
            sessionStartedAt,
            sessionDeadline,
            lastSessionEndedAt,
            extensionWindowDeadline,
            totalDurationMinutes,
            elapsedSeconds:
                elapsedSecondsAt(time),
            remainingSeconds:
                remaining,
            warning:
                state === S.ACTIVE &&
                remaining > 0 &&
                remaining <=
                    config.warningBeforeEndMinutes *
                    60,
            extensionRequest:
                extensionRequest
                    ? { ...extensionRequest }
                    : null,
            capacityReservation:
                capacityReservation
                    ? { ...capacityReservation }
                    : null,
            review: reviewData
                ? { ...reviewData }
                : null,
            activeSession:
                state === S.ACTIVE,
            pendingExtension:
                hasPendingExtensionInternal(),
            paymentBarrier:
                hasPaymentBarrierInternal(),
            completionBarrier:
                state === S.CLOSED,
            canCancel:
                canCancelInternal(),
            canStartNewRequest:
                canStartNewRequestInternal(),
            canRequestExtension:
                canRequestExtensionAt(time)
        };
    }

    /* بازنشانی برای درخواست جدید */

    function reset() {
        const time = readTime();

        tickAt(time);

        if (
            !canStartNewRequestInternal()
        ) {
            return false;
        }

        if (
            trackingCode ||
            extensionHistory.length > 0 ||
            state === S.CANCELLED
        ) {
            consultationArchive.push({
                consultationId:
                    consultationSequence,
                trackingCode,
                lawyerId,
                finalState: state,
                archivedAt: time,
                totalDurationMinutes,
                elapsedSeconds:
                    elapsedSecondsAt(time),
                reservation: reservation
                    ? { ...reservation }
                    : null,
                review: reviewData
                    ? { ...reviewData }
                    : null,
                extensions:
                    extensionHistory.map(
                        item => ({ ...item })
                    )
            });
        }

        consultationSequence++;

        state = S.IDLE;
        extensionState = E.NONE;
        reviewState = R.NOT_AVAILABLE;

        trackingCode = "";
        receipt = null;
        lawyerId = "";
        reservation = null;

        sessionStartedAt = null;
        sessionDeadline = null;
        lastSessionEndedAt = null;
        extensionWindowDeadline = null;

        totalDurationMinutes = 0;
        elapsedSessionMilliseconds = 0;

        extensionRequest = null;
        capacityReservation = null;
        reviewData = null;

        extensionHistory = [];
        notificationEvents = [];
        history = [];

        record(
            "consultation_reset",
            {},
            time
        );

        return true;
    }

    /* رابط عمومی نسخه 2.2 */

    return Object.freeze({
        getState,
        isValidState,
        canTransition,
        transition,
        bindLawyer,
        clearLawyer,
        clearReservation,
        setReservation,
        confirmInitialPayment,
        startSession,
        startReservedSession,
        endSession,
        tick,
        canRequestExtension,
        requestExtension,
        notifyLawyerAvailable,
        approveExtension,
        rejectExtension,
        cancelExtension,
        confirmExtensionPayment,
        failExtensionPayment,
        submitReview,
        canSendMessage,
        hasPaymentBarrier,
        hasActiveSession,
        hasCompletionBarrier,
        hasPendingExtension,
        getRemainingSeconds,
        getElapsedSeconds,
        shouldShowSessionWarning,
        canCancel,
        canStartNewRequest,
        isPageAllowed,
        getHistory,
        getExtensionHistory,
        getConsultationArchive,
        getNotificationEvents,
        getCapacityReservation,
        getSnapshot,
        reset
    });
}

// END consultation-state-v2.2.js V2.2
