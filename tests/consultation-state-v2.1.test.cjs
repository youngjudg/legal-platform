"use strict";

// Consultation State Management Tests
// Version 2.1

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");

const configSource = fs.readFileSync(
    path.join(root, "js/config.js"),
    "utf8"
);

const stateSource = fs.readFileSync(
    path.join(root, "js/consultation-state-v2.1.js"),
    "utf8"
);

let passed = 0;
let failed = 0;

const SECOND = 1000;
const MINUTE = 60000;
const HOUR = 60 * MINUTE;


/* محیط مستقل هر آزمون */

function createEnvironment(options = {}) {

    let time = 1800000000000;
    let scheduleAvailable = true;
    let demoMode = true;
    let clockReads = 0;

    const context = vm.createContext({

        console: {
            log() {},
            warn() {},
            error() {}
        },

        document: {
            readyState: "loading",
            addEventListener() {},
            querySelectorAll() {
                return [];
            }
        },

        testClock: () => {

            clockReads++;

            return time;

        },

        testSchedule: () => scheduleAvailable,

        testDemoMode: () => demoMode

    });

    vm.runInContext(configSource, context);

    vm.runInContext(stateSource, context);

    vm.runInContext(
        "isPlatformDemo = testDemoMode;",
        context
    );

    const config = JSON.parse(
        vm.runInContext(
            "JSON.stringify(getConsultationConfig())",
            context
        )
    );

    if (options.initialDurationMinutes) {

        config.initialDurationMinutes =
            options.initialDurationMinutes;

    }

    if (options.responseTimeoutSeconds) {

        config.extension.lawyerResponseTimeoutSeconds =
            options.responseTimeoutSeconds;

    }

    if (typeof options.modifyConfig === "function") {

        options.modifyConfig(config);

    }

    context.testConfig = config;

    const manager = vm.runInContext(`

        createConsultationStateManagerV21({

            config: testConfig,

            now: testClock,

            checkSchedule: testSchedule

        })

    `, context);

    return {

        manager,

        config,

        now: () => time,

        clockReads: () => clockReads,

        advance(milliseconds) {

            time += milliseconds;

            manager.tick();

        },

        advanceWithoutTick(milliseconds) {

            time += milliseconds;

        },

        setSchedule(value) {

            scheduleAvailable = value;

        },

        setDemoMode(value) {

            demoMode = value;

        }

    };

}


/* اجرای آزمون */

function test(name, callback) {

    try {

        callback();

        passed++;

        console.log("PASS:", name);

    } catch (error) {

        failed++;

        console.error("FAIL:", name);

        console.error(error.message);

    }

}


/* ابزارهای کمکی */

function requestId(manager) {

    return manager.getSnapshot()
        .extensionRequest.id;

}


function reachBooking(manager) {

    assert.equal(
        manager.transition("selecting"),
        true
    );

    assert.equal(
        manager.bindLawyer("LAWYER-001"),
        true
    );

    assert.equal(
        manager.transition("booking"),
        true
    );

}


function reachPayment(manager) {

    reachBooking(manager);

    assert.equal(
        manager.transition("invoice"),
        true
    );

    assert.equal(
        manager.transition("payment"),
        true
    );

}


function reachReserved(environment) {

    const manager = environment.manager;

    reachBooking(manager);

    const scheduledAt =
        environment.now() + HOUR;

    assert.equal(
        manager.setReservation(scheduledAt),
        true
    );

    assert.equal(
        manager.transition("invoice"),
        true
    );

    assert.equal(
        manager.transition("payment"),
        true
    );

    assert.equal(

        manager.confirmInitialPayment(
            "TEST-RESERVED",
            "PAY-001",
            false
        ),

        true

    );

    return manager;

}


function reachActive(environment) {

    const manager = environment.manager;

    reachPayment(manager);

    assert.equal(

        manager.confirmInitialPayment(
            "TEST-001",
            "PAY-001",
            true
        ),

        true

    );

    assert.equal(
        manager.startSession(),
        true
    );

    return manager;

}


function reachEnded(environment) {

    const manager = reachActive(environment);

    environment.advance(

        environment.config.initialDurationMinutes *
        MINUTE

    );

    assert.equal(
        manager.getState(),
        "ended"
    );

    return manager;

}


function approveRequest(manager, minutes = 15) {

    assert.equal(
        manager.requestExtension(minutes, true),
        true
    );

    const id = requestId(manager);

    assert.equal(
        manager.approveExtension(id),
        true
    );

    return id;

}


/* آزمون ۱ */

test("01 - Initial state is valid", () => {

    const { manager } = createEnvironment();

    const snapshot = manager.getSnapshot();

    assert.equal(snapshot.state, "idle");

    assert.equal(snapshot.extensionState, "none");

    assert.equal(
        snapshot.reviewState,
        "not_available"
    );

    assert.equal(snapshot.activeSession, false);

    assert.equal(snapshot.paymentBarrier, false);

});


/* آزمون ۲ */

test("02 - Valid initial transitions", () => {

    const { manager } = createEnvironment();

    reachPayment(manager);

    assert.equal(manager.getState(), "payment");

});


/* آزمون ۳ */

test("03 - Invalid transitions are rejected", () => {

    const { manager } = createEnvironment();

    for (const state of [

        "active",
        "paid",
        "closed",
        "ended",
        "unknown",
        "__proto__",
        "constructor",
        null,
        undefined

    ]) {

        assert.equal(
            manager.transition(state),
            false
        );

    }

    assert.equal(manager.getState(), "idle");

});


/* آزمون ۴ */

test("04 - Payment cannot be bypassed", () => {

    const { manager } = createEnvironment();

    reachPayment(manager);

    assert.equal(
        manager.transition("paid"),
        false
    );

    assert.equal(
        manager.transition("reserved"),
        false
    );

    assert.equal(
        manager.startSession(),
        false
    );

});


/* آزمون ۵ */

test("05 - Initial demo payment succeeds", () => {

    const { manager } = createEnvironment();

    reachPayment(manager);

    assert.equal(

        manager.confirmInitialPayment(
            "TEST-001",
            "PAY-001",
            true
        ),

        true

    );

    assert.equal(manager.getState(), "paid");

    assert.equal(manager.hasPaymentBarrier(), true);

});


/* آزمون ۶ */

test("06 - Reservation remains inactive", () => {

    const environment = createEnvironment();

    const manager = reachReserved(environment);

    assert.equal(manager.getState(), "reserved");

    assert.equal(manager.startSession(), false);

    assert.equal(manager.hasActiveSession(), false);

});


/* آزمون ۷ */

test("07 - Initial duration follows configuration", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    assert.equal(

        manager.getRemainingSeconds(),

        environment.config.initialDurationMinutes * 60

    );

    assert.equal(
        manager.getSnapshot().totalDurationMinutes,
        30
    );

});


/* آزمون ۸ */

test("08 - Session ends at exact deadline", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    environment.advance(30 * MINUTE - 1);

    assert.equal(manager.getState(), "active");

    environment.advance(1);

    assert.equal(manager.getState(), "ended");

    assert.equal(manager.getRemainingSeconds(), 0);

});


/* آزمون ۹ */

test("09 - Invalid extension durations are rejected", () => {

    const manager = reachActive(createEnvironment());

    for (const duration of [

        0,
        -15,
        10,
        60,
        "15",
        null,
        NaN

    ]) {

        assert.equal(
            manager.requestExtension(duration, true),
            false
        );

    }

});


/* آزمون ۱۰ */

test("10 - Active session accepts 15 minute extension", () => {

    const manager = reachActive(createEnvironment());

    const originalDeadline =
        manager.getSnapshot().sessionDeadline;

    const id = approveRequest(manager, 15);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    assert.equal(

        manager.getSnapshot().sessionDeadline,

        originalDeadline + 15 * MINUTE

    );

});


/* آزمون ۱۱ */

test("11 - Active session accepts 30 minute extension", () => {

    const manager = reachActive(createEnvironment());

    const id = approveRequest(manager, 30);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    assert.equal(
        manager.getSnapshot().totalDurationMinutes,
        60
    );

});


/* آزمون ۱۲ */

test("12 - Extension request does not pause session", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    assert.equal(
        manager.requestExtension(15, true),
        true
    );

    environment.advance(30 * SECOND);

    assert.equal(manager.getState(), "active");

    assert.equal(manager.getRemainingSeconds(), 1770);

});


/* آزمون ۱۳ */

test("13 - Extension after session end", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(20 * MINUTE);

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    assert.equal(manager.getState(), "active");

    assert.equal(manager.getRemainingSeconds(), 900);

});


/* آزمون ۱۴ */

test("14 - Extension window expires after one hour", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(HOUR - 1);

    assert.equal(manager.canRequestExtension(), true);

    environment.advance(1);

    assert.equal(manager.getState(), "closed");

    assert.equal(manager.canRequestExtension(), false);

});


/* آزمون ۱۵ */

test("15 - Unavailable lawyer does not start response timer", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    assert.equal(
        manager.requestExtension(15, false),
        true
    );

    environment.advance(20 * MINUTE);

    const snapshot = manager.getSnapshot();

    assert.equal(
        snapshot.extensionState,
        "waiting_for_lawyer"
    );

    assert.equal(
        snapshot.extensionRequest.responseDeadline,
        null
    );

});


/* آزمون ۱۶ */

test("16 - Lawyer availability starts response timer", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, false);

    environment.advance(10 * MINUTE);

    assert.equal(
        manager.notifyLawyerAvailable(requestId(manager)),
        true
    );

    assert.equal(

        manager.getSnapshot()
            .extensionRequest.responseDeadline,

        environment.now() + 60 * SECOND

    );

});


/* آزمون ۱۷ */

test("17 - Lawyer response expires at 60 seconds", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, true);

    const id = requestId(manager);

    environment.advance(60 * SECOND);

    assert.equal(
        manager.getSnapshot().extensionState,
        "expired"
    );

    assert.equal(manager.approveExtension(id), false);

});


/* آزمون ۱۸ */

test("18 - Response timer cannot restart", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, true);

    const id = requestId(manager);

    const deadline = manager.getSnapshot()
        .extensionRequest.responseDeadline;

    environment.advance(20 * SECOND);

    assert.equal(
        manager.notifyLawyerAvailable(id),
        false
    );

    assert.equal(

        manager.getSnapshot()
            .extensionRequest.responseDeadline,

        deadline

    );

});


/* آزمون ۱۹ */

test("19 - Last second availability receives full response time", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, false);

    const id = requestId(manager);

    environment.advance(HOUR - SECOND);

    assert.equal(
        manager.notifyLawyerAvailable(id),
        true
    );

    environment.advance(59 * SECOND);

    assert.equal(manager.approveExtension(id), true);

});


/* آزمون ۲۰ */

test("20 - Unavailable lawyer request expires at window end", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, false);

    const id = requestId(manager);

    environment.advance(HOUR);

    assert.equal(
        manager.getSnapshot().extensionState,
        "expired"
    );

    assert.equal(manager.getState(), "closed");

    assert.equal(
        manager.notifyLawyerAvailable(id),
        false
    );

});


/* آزمون ۲۱ */

test("21 - Payment deadline is five minutes", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    approveRequest(manager);

    assert.equal(

        manager.getSnapshot()
            .extensionRequest.paymentDeadline,

        environment.now() + 5 * MINUTE

    );

});


/* آزمون ۲۲ */

test("22 - Payment succeeds before deadline", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    const id = approveRequest(manager);

    environment.advance(5 * MINUTE - 1);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

});


/* آزمون ۲۳ */

test("23 - Payment expires at exact deadline", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    const id = approveRequest(manager);

    environment.advance(5 * MINUTE);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        false
    );

    assert.equal(
        manager.getSnapshot().extensionState,
        "expired"
    );

});


/* آزمون ۲۴ */

test("24 - Payment timer cannot restart", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    const id = approveRequest(manager);

    const deadline = manager.getSnapshot()
        .extensionRequest.paymentDeadline;

    environment.advance(MINUTE);

    assert.equal(manager.approveExtension(id), false);

    assert.equal(

        manager.getSnapshot()
            .extensionRequest.paymentDeadline,

        deadline

    );

});


/* آزمون ۲۵ */

test("25 - Duplicate extension requests are rejected", () => {

    const manager = reachActive(createEnvironment());

    assert.equal(
        manager.requestExtension(15, true),
        true
    );

    assert.equal(
        manager.requestExtension(30, true),
        false
    );

});


/* آزمون ۲۶ */

test("26 - Duplicate payment is rejected", () => {

    const manager = reachActive(createEnvironment());

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        false
    );

    assert.equal(
        manager.getSnapshot().totalDurationMinutes,
        45
    );

});


/* آزمون ۲۷ */

test("27 - Previously used payment ID cannot be reused", () => {

    const manager = reachActive(createEnvironment());

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-001"),
        false
    );

});


/* آزمون ۲۸ */

test("28 - Incorrect extension request ID is rejected", () => {

    const manager = reachActive(createEnvironment());

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id + 1, "PAY-002"),
        false
    );

});


/* آزمون ۲۹ */

test("29 - Schedule conflict prevents approval", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    manager.requestExtension(15, true);

    const id = requestId(manager);

    environment.setSchedule(false);

    assert.equal(manager.approveExtension(id), false);

    assert.equal(
        manager.getSnapshot().extensionState,
        "rejected"
    );

});


/* آزمون ۳۰ */

test("30 - Schedule conflict is checked again before payment", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager);

    environment.setSchedule(false);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        false
    );

    assert.equal(
        manager.getSnapshot().totalDurationMinutes,
        30
    );

});


/* آزمون ۳۱ */

test("31 - Lawyer can reject extension", () => {

    const manager = reachActive(createEnvironment());

    manager.requestExtension(15, true);

    assert.equal(
        manager.rejectExtension(requestId(manager)),
        true
    );

    assert.equal(
        manager.getSnapshot().extensionState,
        "rejected"
    );

    assert.equal(manager.getState(), "active");

});


/* آزمون ۳۲ */

test("32 - Customer can cancel unpaid extension", () => {

    const manager = reachActive(createEnvironment());

    const id = approveRequest(manager);

    assert.equal(manager.cancelExtension(id), true);

    assert.equal(
        manager.getSnapshot().extensionState,
        "cancelled"
    );

});


/* آزمون ۳۳ */

test("33 - Retry is allowed within valid window", () => {

    const manager = reachEnded(createEnvironment());

    manager.requestExtension(15, true);

    assert.equal(
        manager.rejectExtension(requestId(manager)),
        true
    );

    assert.equal(
        manager.requestExtension(30, true),
        true
    );

});


/* آزمون ۳۴ */

test("34 - Tracking code is preserved", () => {

    const manager = reachEnded(createEnvironment());

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    assert.equal(
        manager.getSnapshot().trackingCode,
        "TEST-001"
    );

});


/* آزمون ۳۵ */

test("35 - Inactive time is excluded from resumed session", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(40 * MINUTE);

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    assert.equal(manager.getRemainingSeconds(), 900);

    assert.equal(
        manager.getSnapshot().totalDurationMinutes,
        45
    );

});


/* آزمون ۳۶ */

test("36 - Successful extension renews the extension window", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(40 * MINUTE);

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    environment.advance(15 * MINUTE);

    assert.equal(

        manager.getSnapshot().extensionWindowDeadline,

        environment.now() + HOUR

    );

});


/* آزمون ۳۷ */

test("37 - Review is available immediately after session end", () => {

    const manager = reachEnded(createEnvironment());

    assert.equal(
        manager.getSnapshot().reviewState,
        "available"
    );

    assert.equal(
        manager.submitReview(5, "Test review"),
        true
    );

});


/* آزمون ۳۸ */

test("38 - Review does not prevent extension", () => {

    const manager = reachEnded(createEnvironment());

    assert.equal(
        manager.submitReview(5, "Test review"),
        true
    );

    assert.equal(manager.canRequestExtension(), true);

    assert.equal(
        manager.requestExtension(15, true),
        true
    );

});


/* آزمون ۳۹ */

test("39 - Duplicate review is rejected", () => {

    const manager = reachEnded(createEnvironment());

    assert.equal(manager.submitReview(5), true);

    assert.equal(manager.submitReview(4), false);

});


/* آزمون ۴۰ */

test("40 - Review becomes editable after successful extension", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.submitReview(4, "Initial review");

    const originalCreatedAt =
        manager.getSnapshot().review.createdAt;

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    environment.advance(15 * MINUTE);

    assert.equal(
        manager.getSnapshot().reviewState,
        "editable"
    );

    assert.equal(
        manager.submitReview(5, "Updated review"),
        true
    );

    assert.equal(

        manager.getSnapshot().review.createdAt,

        originalCreatedAt

    );

    assert.equal(
        manager.getSnapshot().review.rating,
        5
    );

});


/* آزمون ۴۱ */

test("41 - Invalid review values are rejected", () => {

    const manager = reachEnded(createEnvironment());

    assert.equal(manager.submitReview(0), false);

    assert.equal(manager.submitReview(6), false);

    assert.equal(manager.submitReview(2.5), false);

    assert.equal(manager.submitReview("5"), false);

    assert.equal(
        manager.submitReview(5, "x".repeat(1001)),
        false
    );

});


/* آزمون ۴۲ */

test("42 - Messages are blocked after session end", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    assert.equal(manager.canSendMessage(), true);

    environment.advance(30 * MINUTE);

    assert.equal(manager.canSendMessage(), false);

});


/* آزمون ۴۳ */

test("43 - Closed consultation cannot reopen", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(HOUR);

    assert.equal(manager.getState(), "closed");

    assert.equal(
        manager.requestExtension(15, true),
        false
    );

    assert.equal(manager.startSession(), false);

    assert.equal(manager.transition("active"), false);

});


/* آزمون ۴۴ */

test("44 - Snapshot mutation does not alter internal state", () => {

    const manager = reachActive(createEnvironment());

    manager.requestExtension(15, true);

    const snapshot = manager.getSnapshot();

    snapshot.state = "closed";

    snapshot.extensionRequest.minutes = 999;

    assert.equal(manager.getState(), "active");

    assert.equal(
        manager.getSnapshot().extensionRequest.minutes,
        15
    );

});


/* آزمون ۴۵ */

test("45 - History is protected from external mutation", () => {

    const manager = reachActive(createEnvironment());

    const history = manager.getHistory();

    assert.ok(history.length > 0);

    const originalEvent = history[0].event;

    history[0].event = "modified";

    assert.equal(
        manager.getHistory()[0].event,
        originalEvent
    );

});


/* آزمون ۴۶ */

test("46 - History revisions increase correctly", () => {

    const manager = reachActive(createEnvironment());

    const history = manager.getHistory();

    for (let i = 1; i < history.length; i++) {

        assert.ok(
            history[i].revision >
            history[i - 1].revision
        );

    }

});


/* آزمون ۴۷ */

test("47 - Initial duration follows modified configuration", () => {

    const environment = createEnvironment({

        initialDurationMinutes: 45

    });

    const manager = reachActive(environment);

    assert.equal(manager.getRemainingSeconds(), 2700);

});


/* آزمون ۴۸ */

test("48 - Response timeout follows modified configuration", () => {

    const environment = createEnvironment({

        responseTimeoutSeconds: 90

    });

    const manager = reachActive(environment);

    manager.requestExtension(15, true);

    assert.equal(

        manager.getSnapshot()
            .extensionRequest.responseDeadline,

        environment.now() + 90 * SECOND

    );

});


/* آزمون ۴۹ */

test("49 - Demo payment is blocked in production mode", () => {

    const environment = createEnvironment();

    const manager = environment.manager;

    reachPayment(manager);

    environment.setDemoMode(false);

    assert.equal(

        manager.confirmInitialPayment(
            "TEST-001",
            "PAY-001",
            true
        ),

        false

    );

});


/* آزمون ۵۰ */

test("50 - Extension payment is blocked in production mode", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager);

    environment.setDemoMode(false);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        false
    );

});


/* آزمون ۵۱ */

test("51 - Reset is blocked during active consultation", () => {

    const manager = reachActive(createEnvironment());

    assert.equal(manager.reset(), false);

    assert.equal(manager.getState(), "active");

});


/* آزمون ۵۲ */

test("52 - Closed consultation permits a new request", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(HOUR);

    assert.equal(manager.canStartNewRequest(), true);

    assert.equal(manager.reset(), true);

    assert.equal(manager.getState(), "idle");

    assert.equal(
        manager.getSnapshot().trackingCode,
        ""
    );

});


/* آزمون ۵۳ */

test("53 - Active session can end while extension is pending", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    environment.advance(29 * MINUTE + 50 * SECOND);

    manager.requestExtension(15, true);

    const id = requestId(manager);

    environment.advance(10 * SECOND);

    assert.equal(manager.getState(), "ended");

    assert.equal(
        manager.getSnapshot().extensionState,
        "pending_approval"
    );

    assert.equal(manager.approveExtension(id), true);

});


/* آزمون ۵۴ */

test("54 - Late timer execution preserves actual session end", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const originalDeadline =
        manager.getSnapshot().sessionDeadline;

    environment.advance(45 * MINUTE);

    assert.equal(
        manager.getSnapshot().lastSessionEndedAt,
        originalDeadline
    );

    assert.equal(
        manager.getSnapshot().extensionWindowDeadline,
        originalDeadline + HOUR
    );

});


/* آزمون ۵۵ */

test("55 - Extension payment retains full approved payment period", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(HOUR - SECOND);

    const id = approveRequest(manager);

    environment.advance(4 * MINUTE);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    assert.equal(manager.getState(), "active");

});


/* آزمون‌های اختصاصی نسخه 2.1 */


/* آزمون ۵۶ */

test("56 - Extension request ID is mandatory", () => {

    const manager = reachActive(createEnvironment());

    manager.requestExtension(15, false);

    assert.equal(manager.notifyLawyerAvailable(), false);

    assert.equal(manager.cancelExtension(), false);

    assert.equal(
        manager.notifyLawyerAvailable(requestId(manager)),
        true
    );

    assert.equal(manager.approveExtension(), false);

    assert.equal(manager.rejectExtension(), false);

    assert.equal(manager.cancelExtension(), false);

    assert.equal(
        manager.getSnapshot().extensionState,
        "pending_approval"
    );

});


/* آزمون ۵۷ */

test("57 - Stale extension events cannot affect a new request", () => {

    const manager = reachActive(createEnvironment());

    manager.requestExtension(15, true);

    const oldId = requestId(manager);

    assert.equal(manager.rejectExtension(oldId), true);

    manager.requestExtension(30, false);

    const newId = requestId(manager);

    assert.ok(newId > oldId);

    assert.equal(
        manager.notifyLawyerAvailable(oldId),
        false
    );

    assert.equal(
        manager.notifyLawyerAvailable(newId),
        true
    );

    assert.equal(manager.approveExtension(oldId), false);

    assert.equal(manager.rejectExtension(oldId), false);

    assert.equal(manager.cancelExtension(oldId), false);

    assert.equal(
        manager.getSnapshot().extensionState,
        "pending_approval"
    );

    assert.equal(manager.approveExtension(newId), true);

    assert.equal(
        manager.confirmExtensionPayment(oldId, "PAY-OLD"),
        false
    );

});


/* آزمون ۵۸ */

test("58 - Approval creates a demo capacity reservation", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager);

    const capacity = manager.getCapacityReservation();

    assert.ok(capacity);

    assert.equal(capacity.requestId, id);

    assert.equal(capacity.lawyerId, "LAWYER-001");

    assert.equal(capacity.minutes, 15);

    assert.equal(capacity.status, "held");

    assert.equal(
        capacity.expiresAt,
        environment.now() + 5 * MINUTE
    );

});


/* آزمون ۵۹ */

test("59 - Cancellation releases demo capacity", () => {

    const manager = reachActive(createEnvironment());

    const id = approveRequest(manager);

    assert.ok(manager.getCapacityReservation());

    assert.equal(manager.cancelExtension(id), true);

    assert.equal(manager.getCapacityReservation(), null);

    assert.equal(
        manager.getSnapshot().extensionState,
        "cancelled"
    );

});


/* آزمون ۶۰ */

test("60 - Payment expiration releases demo capacity", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    approveRequest(manager);

    environment.advance(5 * MINUTE);

    assert.equal(manager.getCapacityReservation(), null);

    assert.equal(
        manager.getSnapshot().extensionState,
        "expired"
    );

});


/* آزمون ۶۱ */

test("61 - Schedule conflict releases demo capacity", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager);

    environment.setSchedule(false);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        false
    );

    assert.equal(manager.getCapacityReservation(), null);

    assert.equal(
        manager.getSnapshot().extensionState,
        "rejected"
    );

});


/* آزمون ۶۲ */

test("62 - Successful payment confirms demo capacity", () => {

    const manager = reachActive(createEnvironment());

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    assert.equal(manager.getCapacityReservation(), null);

    assert.ok(

        manager.getHistory().some(

            item =>
                item.event === "demo_capacity_confirmed" &&
                item.details.requestId === id

        )

    );

});


/* آزمون ۶۳ */

test("63 - Transition checks cannot bypass payment", () => {

    const { manager } = createEnvironment();

    reachPayment(manager);

    for (const state of ["paid", "reserved", "active"]) {

        assert.equal(manager.canTransition(state), false);

        assert.equal(manager.transition(state), false);

    }

    assert.equal(manager.canTransition("payment"), true);

    assert.equal(manager.transition("payment"), true);

    assert.equal(
        manager.canTransition("payment_failed"),
        true
    );

    assert.equal(
        manager.transition("payment_failed"),
        true
    );

});


/* آزمون ۶۴ */

test("64 - Pending extension check processes expiration", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    manager.requestExtension(15, true);

    assert.equal(manager.hasPendingExtension(), true);

    environment.advanceWithoutTick(60 * SECOND);

    assert.equal(manager.hasPendingExtension(), false);

    assert.equal(
        manager.getSnapshot().extensionState,
        "expired"
    );

});


/* آزمون ۶۵ */

test("65 - Structured extension history preserves all outcomes", () => {

    const manager = reachActive(createEnvironment());

    manager.requestExtension(15, true);

    const firstId = requestId(manager);

    manager.rejectExtension(firstId);

    const secondId = approveRequest(manager);

    manager.cancelExtension(secondId);

    const thirdId = approveRequest(manager, 30);

    manager.confirmExtensionPayment(thirdId, "PAY-002");

    const history = manager.getExtensionHistory();

    assert.equal(history.length, 3);

    assert.equal(history[0].id, firstId);

    assert.equal(history[0].finalState, "rejected");

    assert.equal(history[1].id, secondId);

    assert.equal(history[1].finalState, "cancelled");

    assert.equal(history[2].id, thirdId);

    assert.equal(
        history[2].finalState,
        "approved_and_paid"
    );

    assert.equal(history[2].minutes, 30);

    assert.equal(history[2].trackingCode, "TEST-001");

    assert.equal(history[2].lawyerId, "LAWYER-001");

});


/* آزمون ۶۶ */

test("66 - Extension history is protected from mutation", () => {

    const manager = reachActive(createEnvironment());

    manager.requestExtension(15, true);

    manager.rejectExtension(requestId(manager));

    const history = manager.getExtensionHistory();

    history[0].minutes = 999;

    history[0].finalState = "modified";

    assert.equal(
        manager.getExtensionHistory()[0].minutes,
        15
    );

    assert.equal(
        manager.getExtensionHistory()[0].finalState,
        "rejected"
    );

});


/* آزمون ۶۷ */

test("67 - Reset archives previous consultation", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, true);

    manager.rejectExtension(requestId(manager));

    manager.submitReview(5, "Demo review");

    environment.advance(HOUR);

    assert.equal(manager.reset(), true);

    const archive = manager.getConsultationArchive();

    assert.equal(archive.length, 1);

    assert.equal(archive[0].trackingCode, "TEST-001");

    assert.equal(archive[0].finalState, "closed");

    assert.equal(archive[0].extensions.length, 1);

    assert.equal(archive[0].review.rating, 5);

    assert.equal(manager.getExtensionHistory().length, 0);

    assert.equal(manager.getState(), "idle");

});


/* آزمون ۶۸ */

test("68 - Request IDs are not reused after reset", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, true);

    const oldId = requestId(manager);

    manager.rejectExtension(oldId);

    environment.advance(HOUR);

    assert.equal(manager.reset(), true);

    reachPayment(manager);

    assert.equal(

        manager.confirmInitialPayment(
            "TEST-002",
            "PAY-002",
            true
        ),

        true

    );

    assert.equal(manager.startSession(), true);

    manager.requestExtension(15, true);

    const newId = requestId(manager);

    assert.ok(newId > oldId);

    assert.equal(manager.approveExtension(oldId), false);

    assert.equal(manager.approveExtension(newId), true);

});


/* آزمون ۶۹ */

test("69 - Snapshot uses a single clock reading", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    environment.advanceWithoutTick(30 * MINUTE);

    const before = environment.clockReads();

    const snapshot = manager.getSnapshot();

    const after = environment.clockReads();

    assert.equal(after - before, 1);

    assert.equal(snapshot.state, "ended");

    assert.equal(snapshot.activeSession, false);

    assert.equal(snapshot.remainingSeconds, 0);

    assert.equal(snapshot.snapshotAt, environment.now());

});


/* آزمون ۷۰ */

test("70 - External configuration mutation has no effect", () => {

    const environment = createEnvironment();

    environment.config.initialDurationMinutes = 90;

    environment.config.extension.enabled = false;

    environment.config.extension.allowedDurationsMinutes[0] =
        99;

    const manager = reachActive(environment);

    assert.equal(manager.getRemainingSeconds(), 1800);

    assert.equal(
        manager.requestExtension(99, true),
        false
    );

    assert.equal(
        manager.requestExtension(15, true),
        true
    );

});


/* آزمون ۷۱ */

test("71 - Invalid configuration is rejected", () => {

    for (const duration of [0, -1, 2.5, "30", NaN]) {

        assert.throws(() => {

            createEnvironment({

                modifyConfig(config) {

                    config.initialDurationMinutes =
                        duration;

                }

            });

        }, /Invalid consultation timing configuration/);

    }

    assert.throws(() => {

        createEnvironment({

            modifyConfig(config) {

                config.extension.allowedDurationsMinutes =
                    [15, 15];

            }

        });

    }, /Invalid consultation timing configuration/);

});


/* آزمون ۷۲ */

test("72 - Unsupported policy changes fail closed", () => {

    assert.throws(() => {

        createEnvironment({

            modifyConfig(config) {

                config.extension.requireLawyerApproval =
                    false;

            }

        });

    }, /Unsupported extension policy/);

    assert.throws(() => {

        createEnvironment({

            modifyConfig(config) {

                config.extension
                    .allowReopeningAfterFinalClosure = true;

            }

        });

    }, /Unsupported extension policy/);

    assert.throws(() => {

        createEnvironment({

            modifyConfig(config) {

                config.review.preventDuplicateReviews =
                    false;

            }

        });

    }, /Unsupported review policy/);

});


/* آزمون ۷۳ */

test("73 - Payment and tracking identifiers are normalized", () => {

    const { manager } = createEnvironment();

    reachPayment(manager);

    assert.equal(

        manager.confirmInitialPayment(
            "   ",
            "PAY-001",
            true
        ),

        false

    );

    assert.equal(

        manager.confirmInitialPayment(
            "TEST-001",
            "   ",
            true
        ),

        false

    );

    assert.equal(

        manager.confirmInitialPayment(
            " TEST-001 ",
            " PAY-001 ",
            true
        ),

        true

    );

    assert.equal(
        manager.getSnapshot().trackingCode,
        "TEST-001"
    );

    assert.equal(manager.startSession(), true);

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-001"),
        false
    );

    assert.equal(
        manager.confirmExtensionPayment(id, "   "),
        false
    );

    assert.equal(
        manager.confirmExtensionPayment(id, " PAY-002 "),
        true
    );

    const nextId = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(nextId, "PAY-002"),
        false
    );

});


/* آزمون ۷۴ */

test("74 - Reserved consultation requires a valid future time", () => {

    const environment = createEnvironment();

    const manager = environment.manager;

    reachBooking(manager);

    for (const value of [

        null,

        NaN,

        -1,

        "1800000000000",

        environment.now(),

        environment.now() - 1

    ]) {

        assert.equal(manager.setReservation(value), false);

    }

    manager.transition("invoice");

    manager.transition("payment");

    assert.equal(

        manager.confirmInitialPayment(
            "TEST-RESERVED",
            "PAY-001",
            false
        ),

        false

    );

});


/* آزمون ۷۵ */

test("75 - Reserved session cannot start before scheduled time", () => {

    const environment = createEnvironment();

    const manager = reachReserved(environment);

    environment.advance(HOUR - 1);

    assert.equal(
        manager.startReservedSession(true, true),
        false
    );

    assert.equal(manager.getState(), "reserved");

    environment.advance(1);

    assert.equal(
        manager.startReservedSession(true, true),
        true
    );

    assert.equal(manager.getState(), "active");

});


/* آزمون ۷۶ */

test("76 - Reserved session requires both parties to be ready", () => {

    const environment = createEnvironment();

    const manager = reachReserved(environment);

    environment.advance(HOUR);

    for (const readiness of [

        [false, false],

        [true, false],

        [false, true],

        [1, true],

        [true, "true"],

        [undefined, true]

    ]) {

        assert.equal(

            manager.startReservedSession(
                readiness[0],
                readiness[1]
            ),

            false

        );

    }

    assert.equal(manager.getState(), "reserved");

    assert.equal(
        manager.startReservedSession(true, true),
        true
    );

});


/* آزمون ۷۷ */

test("77 - Delayed reserved session receives full purchased duration", () => {

    const environment = createEnvironment();

    const manager = reachReserved(environment);

    environment.advance(HOUR + 20 * MINUTE);

    assert.equal(
        manager.startReservedSession(true, true),
        true
    );

    assert.equal(manager.getRemainingSeconds(), 1800);

    assert.equal(
        manager.getSnapshot().sessionStartedAt,
        environment.now()
    );

    assert.equal(
        manager.getSnapshot().reservation.startedAt,
        environment.now()
    );

});


/* آزمون ۷۸ */

test("78 - Reserved session cannot start twice", () => {

    const environment = createEnvironment();

    const manager = reachReserved(environment);

    environment.advance(HOUR);

    assert.equal(
        manager.startReservedSession(true, true),
        true
    );

    const originalDeadline =
        manager.getSnapshot().sessionDeadline;

    environment.advance(5 * MINUTE);

    assert.equal(
        manager.startReservedSession(true, true),
        false
    );

    assert.equal(
        manager.getSnapshot().sessionDeadline,
        originalDeadline
    );

    environment.advance(25 * MINUTE);

    assert.equal(
        manager.startReservedSession(true, true),
        false
    );

});


/* آزمون ۷۹ */

test("79 - Selected lawyer cannot change after payment", () => {

    const manager = reachActive(createEnvironment());

    assert.equal(
        manager.bindLawyer("LAWYER-002"),
        false
    );

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    assert.equal(
        manager.getSnapshot().lawyerId,
        "LAWYER-001"
    );

    assert.equal(
        manager.getSnapshot().extensionRequest.lawyerId,
        "LAWYER-001"
    );

});


/* آزمون ۸۰ */

test("80 - Actual elapsed time excludes inactive intervals", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    assert.equal(manager.getElapsedSeconds(), 1800);

    environment.advance(40 * MINUTE);

    assert.equal(manager.getElapsedSeconds(), 1800);

    const id = approveRequest(manager);

    assert.equal(
        manager.confirmExtensionPayment(id, "PAY-002"),
        true
    );

    environment.advance(5 * MINUTE);

    assert.equal(manager.getElapsedSeconds(), 2100);

    environment.advance(10 * MINUTE);

    assert.equal(manager.getElapsedSeconds(), 2700);

});


/* آزمون ۸۱ */

test("81 - Session warning follows central configuration", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    assert.equal(manager.shouldShowSessionWarning(), false);

    environment.advance(25 * MINUTE - SECOND);

    assert.equal(manager.shouldShowSessionWarning(), false);

    environment.advance(SECOND);

    assert.equal(manager.shouldShowSessionWarning(), true);

    assert.equal(manager.getSnapshot().warning, true);

    environment.advance(5 * MINUTE);

    assert.equal(manager.shouldShowSessionWarning(), false);

    assert.equal(manager.getSnapshot().warning, false);

});


/* آزمون ۸۲ */

test("82 - Demo notification events are recorded", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    manager.requestExtension(15, true);

    const firstId = requestId(manager);

    manager.rejectExtension(firstId);

    const secondId = approveRequest(manager);

    environment.advance(5 * MINUTE);

    const events = manager.getNotificationEvents();

    assert.ok(events.some(

        event =>
            event.event === "extension_requested" &&
            event.recipient === "lawyer" &&
            event.requestId === firstId

    ));

    assert.ok(events.some(

        event =>
            event.event === "extension_rejected" &&
            event.recipient === "customer" &&
            event.requestId === firstId

    ));

    assert.ok(events.some(

        event =>
            event.event === "extension_approved" &&
            event.requestId === secondId

    ));

    assert.ok(events.some(

        event =>
            event.event === "extension_expired" &&
            event.requestId === secondId

    ));

    assert.ok(events.every(

        event => event.status === "demo_pending"

    ));

});


/* آزمون ۸۳ */

test("83 - Extension operations are blocked outside demo mode", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    manager.requestExtension(15, false);

    const id = requestId(manager);

    environment.setDemoMode(false);

    assert.equal(manager.canRequestExtension(), false);

    assert.equal(manager.requestExtension(30, true), false);

    assert.equal(manager.notifyLawyerAvailable(id), false);

    assert.equal(manager.cancelExtension(id), false);

    assert.equal(manager.canSendMessage(), false);

    environment.setDemoMode(true);

    assert.equal(manager.notifyLawyerAvailable(id), true);

    environment.setDemoMode(false);

    assert.equal(manager.approveExtension(id), false);

    assert.equal(manager.rejectExtension(id), false);

});


/* آزمون ۸۴ */

test("84 - Reserved session cannot start outside demo mode", () => {

    const environment = createEnvironment();

    const manager = reachReserved(environment);

    environment.advance(HOUR);

    environment.setDemoMode(false);

    assert.equal(
        manager.startReservedSession(true, true),
        false
    );

    assert.equal(manager.getState(), "reserved");

});


/* آزمون ۸۵ */

test("85 - Clock rollback cannot increase remaining session time", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    environment.advance(10 * MINUTE);

    const remaining = manager.getRemainingSeconds();

    assert.equal(remaining, 1200);

    environment.advanceWithoutTick(-5 * MINUTE);

    assert.equal(
        manager.getRemainingSeconds(),
        remaining
    );

});


/* گزارش نهایی */

console.log("");

console.log(
    "Consultation State Management Tests V2.1"
);

console.log("Passed:", passed);

console.log("Failed:", failed);

console.log("Total:", passed + failed);

if (passed + failed !== 85) {

    console.error(
        "Unexpected number of V2.1 tests"
    );

    process.exitCode = 1;

}

if (failed > 0) {

    console.error(
        "CONSULTATION STATE V2.1 TESTS FAILED"
    );

    process.exitCode = 1;

} else if (passed === 85) {

    console.log(
        "CONSULTATION STATE V2.1 TESTS PASSED"
    );

}


// END consultation-state-v2.1.test.cjs V2.1
