"use strict";

// Consultation State Management Module
// Version 1.0

/* وضعیت‌های مجاز چرخه مشاوره */

const CONSULTATION_STATES = Object.freeze({

    IDLE: "idle",

    SELECTING: "selecting",

    BOOKING: "booking",

    INVOICE: "invoice",

    PAYMENT: "payment",

    PAYMENT_FAILED: "payment_failed",

    PAID: "paid",

    RESERVED: "reserved",

    ACTIVE: "active",

    EXTENDING: "extending",

    REVIEW: "review",

    COMPLETED: "completed",

    CANCELLED: "cancelled"

});


/* انتقال‌های مجاز میان وضعیت‌ها */

const CONSULTATION_TRANSITIONS = Object.freeze({

    idle: Object.freeze([
        "selecting"
    ]),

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

    paid: Object.freeze([
        "active"
    ]),

    reserved: Object.freeze([]),

    active: Object.freeze([
        "extending",
        "review"
    ]),

    extending: Object.freeze([
        "active",
        "review"
    ]),

    review: Object.freeze([
        "completed"
    ]),

    completed: Object.freeze([]),

    cancelled: Object.freeze([
        "idle"
    ])

});


/* صفحات مجاز برای هر وضعیت */

const CONSULTATION_STATE_PAGES = Object.freeze({

    idle: Object.freeze([
        "home"
    ]),

    selecting: Object.freeze([
        "topics",
        "types",
        "lawyers",
        "profile"
    ]),

    booking: Object.freeze([
        "booking"
    ]),

    invoice: Object.freeze([
        "invoice"
    ]),

    payment: Object.freeze([
        "payment"
    ]),

    payment_failed: Object.freeze([
        "failed"
    ]),

    paid: Object.freeze([
        "receipt"
    ]),

    reserved: Object.freeze([
        "receipt"
    ]),

    active: Object.freeze([
        "room"
    ]),

    extending: Object.freeze([
        "extension"
    ]),

    review: Object.freeze([
        "review"
    ]),

    completed: Object.freeze([
        "completed"
    ]),

    cancelled: Object.freeze([
        "home"
    ])

});


/* مدیریت مستقل وضعیت */

const consultationStateManager = (() => {

    let currentState =
        CONSULTATION_STATES.IDLE;

    let stateHistory = [];

    let updatedAt = Date.now();

    let revision = 0;

    const HISTORY_LIMIT = 100;


    /* اعتبارسنجی وضعیت */

    function isValidState(state) {

        return (

            typeof state === "string" &&

            Object.prototype.hasOwnProperty.call(
                CONSULTATION_TRANSITIONS,
                state
            )

        );

    }


    /* دریافت وضعیت فعلی */

    function getState() {

        return currentState;

    }


    /* بررسی امکان انتقال */

    function canTransition(nextState) {

        if (!isValidState(nextState)) {

            return false;

        }

        if (nextState === currentState) {

            return true;

        }

        return CONSULTATION_TRANSITIONS[
            currentState
        ].includes(nextState);

    }


    /* ثبت انتقال */

    function transition(nextState) {

        if (!canTransition(nextState)) {

            console.warn(
                "Consultation state transition rejected:",
                currentState,
                nextState
            );

            return false;

        }

        if (nextState === currentState) {

            return true;

        }

        const previousState = currentState;

        currentState = nextState;

        updatedAt = Date.now();

        revision++;

        stateHistory.push({

            from: previousState,

            to: nextState,

            timestamp: updatedAt,

            revision: revision

        });

        if (stateHistory.length > HISTORY_LIMIT) {

            stateHistory.shift();

        }

        return true;

    }


    /* بررسی مجاز بودن صفحه */

    function isPageAllowed(pageId) {

        if (typeof pageId !== "string") {

            return false;

        }

        return CONSULTATION_STATE_PAGES[
            currentState
        ].includes(pageId);

    }


    /* بررسی عبور از مرحله پرداخت */

    function hasPaymentBarrier() {

        return [

            CONSULTATION_STATES.PAID,

            CONSULTATION_STATES.RESERVED,

            CONSULTATION_STATES.ACTIVE,

            CONSULTATION_STATES.EXTENDING,

            CONSULTATION_STATES.REVIEW,

            CONSULTATION_STATES.COMPLETED

        ].includes(currentState);

    }


    /* بررسی فعال بودن جلسه */

    function hasActiveSession() {

        return [

            CONSULTATION_STATES.ACTIVE,

            CONSULTATION_STATES.EXTENDING

        ].includes(currentState);

    }


    /* بررسی پایان جلسه */

    function hasCompletionBarrier() {

        return [

            CONSULTATION_STATES.REVIEW,

            CONSULTATION_STATES.COMPLETED

        ].includes(currentState);

    }


    /* بررسی امکان لغو درخواست */

    function canCancel() {

        return [

            CONSULTATION_STATES.BOOKING,

            CONSULTATION_STATES.INVOICE,

            CONSULTATION_STATES.PAYMENT,

            CONSULTATION_STATES.PAYMENT_FAILED

        ].includes(currentState);

    }


    /* بررسی امکان شروع درخواست جدید */

    function canStartNewRequest() {

        return [

            CONSULTATION_STATES.IDLE,

            CONSULTATION_STATES.CANCELLED,

            CONSULTATION_STATES.COMPLETED

        ].includes(currentState);

    }


    /* دریافت تاریخچه مستقل */

    function getHistory() {

        return stateHistory.map(
            entry => ({ ...entry })
        );

    }


    /* دریافت خلاصه وضعیت */

    function getSnapshot() {

        return {

            state: currentState,

            updatedAt: updatedAt,

            revision: revision,

            paymentBarrier:
                hasPaymentBarrier(),

            activeSession:
                hasActiveSession(),

            completionBarrier:
                hasCompletionBarrier(),

            canCancel:
                canCancel(),

            canStartNewRequest:
                canStartNewRequest()

        };

    }


    /* بازنشانی برای درخواست جدید */

    function reset() {

        if (!canStartNewRequest()) {

            console.warn(
                "Consultation state reset rejected:",
                currentState
            );

            return false;

        }

        currentState =
            CONSULTATION_STATES.IDLE;

        stateHistory = [];

        updatedAt = Date.now();

        revision++;

        return true;

    }


    /* رابط عمومی ماژول */

    return Object.freeze({

        getState,

        isValidState,

        canTransition,

        transition,

        isPageAllowed,

        hasPaymentBarrier,

        hasActiveSession,

        hasCompletionBarrier,

        canCancel,

        canStartNewRequest,

        getHistory,

        getSnapshot,

        reset

    });

})();


// END consultation-state.js V1.0
