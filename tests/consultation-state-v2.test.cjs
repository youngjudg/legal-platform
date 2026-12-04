"use strict";

// Consultation State Management Tests
// Version 2.0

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
    path.join(root, "js/consultation-state-v2.js"),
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

        testClock: () => time,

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

    context.testConfig = config;

    const manager = vm.runInContext(`

        createConsultationStateManagerV2({

            config: testConfig,

            now: testClock,

            checkSchedule: testSchedule

        })

    `, context);

    return {

        manager,

        config,

        now: () => time,

        advance(milliseconds) {

            time += milliseconds;

            manager.tick();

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

function reachPayment(manager) {

    for (const state of [

        "selecting",
        "booking",
        "invoice",
        "payment"

    ]) {

        assert.equal(
            manager.transition(state),
            true
        );

    }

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

    assert.equal(
        manager.approveExtension(),
        true
    );

    return manager.getSnapshot()
        .extensionRequest.id;

}


/* آزمون ۱ */

test("Initial state is valid", () => {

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

test("Valid initial transitions", () => {

    const { manager } = createEnvironment();

    reachPayment(manager);

    assert.equal(manager.getState(), "payment");

});


/* آزمون ۳ */

test("Invalid transitions are rejected", () => {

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

test("Payment cannot be bypassed", () => {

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

test("Initial demo payment succeeds", () => {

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

test("Reservation remains inactive", () => {

    const { manager } = createEnvironment();

    reachPayment(manager);

    assert.equal(

        manager.confirmInitialPayment(
            "TEST-RESERVED",
            "PAY-001",
            false
        ),

        true

    );

    assert.equal(manager.getState(), "reserved");

    assert.equal(manager.startSession(), false);

    assert.equal(manager.hasActiveSession(), false);

});


/* آزمون ۷ */

test("Initial duration follows configuration", () => {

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

test("Session ends at exact deadline", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    environment.advance(30 * MINUTE - 1);

    assert.equal(manager.getState(), "active");

    environment.advance(1);

    assert.equal(manager.getState(), "ended");

    assert.equal(manager.getRemainingSeconds(), 0);

});


/* آزمون ۹ */

test("Invalid extension durations are rejected", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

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

test("Active session accepts 15 minute extension", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const originalDeadline =
        manager.getSnapshot().sessionDeadline;

    const id = approveRequest(manager, 15);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        true

    );

    assert.equal(

        manager.getSnapshot().sessionDeadline,

        originalDeadline + 15 * MINUTE

    );

});


/* آزمون ۱۱ */

test("Active session accepts 30 minute extension", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager, 30);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        true

    );

    assert.equal(
        manager.getSnapshot().totalDurationMinutes,
        60
    );

});


/* آزمون ۱۲ */

test("Extension request does not pause session", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    manager.requestExtension(15, true);

    environment.advance(30 * SECOND);

    assert.equal(manager.getState(), "active");

    assert.equal(
        manager.getRemainingSeconds(),
        1770
    );

});


/* آزمون ۱۳ */

test("Extension after session end", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(20 * MINUTE);

    const id = approveRequest(manager);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        true

    );

    assert.equal(manager.getState(), "active");

    assert.equal(manager.getRemainingSeconds(), 900);

});


/* آزمون ۱۴ */

test("Extension window expires after one hour", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(HOUR - 1);

    assert.equal(manager.canRequestExtension(), true);

    environment.advance(1);

    assert.equal(manager.getState(), "closed");

    assert.equal(manager.canRequestExtension(), false);

});


/* آزمون ۱۵ */

test("Unavailable lawyer does not start response timer", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, false);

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

test("Lawyer availability starts response timer", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, false);

    environment.advance(10 * MINUTE);

    assert.equal(manager.notifyLawyerAvailable(), true);

    assert.equal(

        manager.getSnapshot()
            .extensionRequest.responseDeadline,

        environment.now() + 60 * SECOND

    );

});


/* آزمون ۱۷ */

test("Lawyer response expires at 60 seconds", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, true);

    environment.advance(60 * SECOND);

    assert.equal(

        manager.getSnapshot().extensionState,

        "expired"

    );

    assert.equal(manager.approveExtension(), false);

});


/* آزمون ۱۸ */

test("Response timer cannot restart", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, true);

    const deadline = manager.getSnapshot()
        .extensionRequest.responseDeadline;

    environment.advance(20 * SECOND);

    assert.equal(manager.notifyLawyerAvailable(), false);

    assert.equal(

        manager.getSnapshot()
            .extensionRequest.responseDeadline,

        deadline

    );

});


/* آزمون ۱۹ */

test("Last second availability receives full response time", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, false);

    environment.advance(HOUR - SECOND);

    assert.equal(manager.notifyLawyerAvailable(), true);

    environment.advance(59 * SECOND);

    assert.equal(manager.approveExtension(), true);

});


/* آزمون ۲۰ */

test("Unavailable lawyer request expires at window end", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, false);

    environment.advance(HOUR);

    assert.equal(

        manager.getSnapshot().extensionState,

        "expired"

    );

    assert.equal(manager.getState(), "closed");

    assert.equal(manager.notifyLawyerAvailable(), false);

});


/* آزمون ۲۱ */

test("Payment deadline is five minutes", () => {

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

test("Payment succeeds before deadline", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    const id = approveRequest(manager);

    environment.advance(5 * MINUTE - 1);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        true

    );

});


/* آزمون ۲۳ */

test("Payment expires at exact deadline", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    const id = approveRequest(manager);

    environment.advance(5 * MINUTE);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        false

    );

    assert.equal(

        manager.getSnapshot().extensionState,

        "expired"

    );

});


/* آزمون ۲۴ */

test("Payment timer cannot restart", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    approveRequest(manager);

    const deadline = manager.getSnapshot()
        .extensionRequest.paymentDeadline;

    environment.advance(MINUTE);

    assert.equal(manager.approveExtension(), false);

    assert.equal(

        manager.getSnapshot()
            .extensionRequest.paymentDeadline,

        deadline

    );

});


/* آزمون ۲۵ */

test("Duplicate extension requests are rejected", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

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

test("Duplicate payment is rejected", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        true

    );

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        false

    );

    assert.equal(
        manager.getSnapshot().totalDurationMinutes,
        45
    );

});


/* آزمون ۲۷ */

test("Previously used payment ID cannot be reused", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-001"
        ),

        false

    );

});


/* آزمون ۲۸ */

test("Incorrect extension request ID is rejected", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager);

    assert.equal(

        manager.confirmExtensionPayment(
            id + 1,
            "PAY-002"
        ),

        false

    );

});


/* آزمون ۲۹ */

test("Schedule conflict prevents approval", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    manager.requestExtension(15, true);

    environment.setSchedule(false);

    assert.equal(manager.approveExtension(), false);

    assert.equal(

        manager.getSnapshot().extensionState,

        "rejected"

    );

});


/* آزمون ۳۰ */

test("Schedule conflict is checked again before payment", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager);

    environment.setSchedule(false);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        false

    );

    assert.equal(
        manager.getSnapshot().totalDurationMinutes,
        30
    );

});


/* آزمون ۳۱ */

test("Lawyer can reject extension", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    manager.requestExtension(15, true);

    assert.equal(manager.rejectExtension(), true);

    assert.equal(

        manager.getSnapshot().extensionState,

        "rejected"

    );

    assert.equal(manager.getState(), "active");

});


/* آزمون ۳۲ */

test("Customer can cancel unpaid extension", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    approveRequest(manager);

    assert.equal(manager.cancelExtension(), true);

    assert.equal(

        manager.getSnapshot().extensionState,

        "cancelled"

    );

});


/* آزمون ۳۳ */

test("Retry is allowed within valid window", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.requestExtension(15, true);

    manager.rejectExtension();

    assert.equal(

        manager.requestExtension(30, true),

        true

    );

});


/* آزمون ۳۴ */

test("Tracking code is preserved", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    const id = approveRequest(manager);

    manager.confirmExtensionPayment(
        id,
        "PAY-002"
    );

    assert.equal(

        manager.getSnapshot().trackingCode,

        "TEST-001"

    );

});


/* آزمون ۳۵ */

test("Inactive time is excluded from resumed session", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(40 * MINUTE);

    const id = approveRequest(manager);

    manager.confirmExtensionPayment(
        id,
        "PAY-002"
    );

    assert.equal(manager.getRemainingSeconds(), 900);

    assert.equal(
        manager.getSnapshot().totalDurationMinutes,
        45
    );

});


/* آزمون ۳۶ */

test("Successful extension renews the extension window", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(40 * MINUTE);

    const id = approveRequest(manager);

    manager.confirmExtensionPayment(
        id,
        "PAY-002"
    );

    environment.advance(15 * MINUTE);

    assert.equal(

        manager.getSnapshot().extensionWindowDeadline,

        environment.now() + HOUR

    );

});


/* آزمون ۳۷ */

test("Review is available immediately after session end", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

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

test("Review does not prevent extension", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.submitReview(5, "Test review");

    assert.equal(manager.canRequestExtension(), true);

    assert.equal(
        manager.requestExtension(15, true),
        true
    );

});


/* آزمون ۳۹ */

test("Duplicate review is rejected", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    assert.equal(manager.submitReview(5), true);

    assert.equal(manager.submitReview(4), false);

});


/* آزمون ۴۰ */

test("Review becomes editable after successful extension", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    manager.submitReview(4, "Initial review");

    const originalCreatedAt =
        manager.getSnapshot().review.createdAt;

    const id = approveRequest(manager);

    manager.confirmExtensionPayment(
        id,
        "PAY-002"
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

test("Invalid review values are rejected", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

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

test("Messages are blocked after session end", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    assert.equal(manager.canSendMessage(), true);

    environment.advance(30 * MINUTE);

    assert.equal(manager.canSendMessage(), false);

});


/* آزمون ۴۳ */

test("Closed consultation cannot reopen", () => {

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

test("Snapshot mutation does not alter internal state", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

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

test("History is protected from external mutation", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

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

test("History revisions increase correctly", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const history = manager.getHistory();

    for (let i = 1; i < history.length; i++) {

        assert.ok(

            history[i].revision >

            history[i - 1].revision

        );

    }

});


/* آزمون ۴۷ */

test("Initial duration follows modified configuration", () => {

    const environment = createEnvironment({

        initialDurationMinutes: 45

    });

    const manager = reachActive(environment);

    assert.equal(manager.getRemainingSeconds(), 2700);

});


/* آزمون ۴۸ */

test("Response timeout follows modified configuration", () => {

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

test("Demo payment is blocked in production mode", () => {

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

test("Extension payment is blocked in production mode", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    const id = approveRequest(manager);

    environment.setDemoMode(false);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        false

    );

});


/* آزمون ۵۱ */

test("Reset is blocked during active consultation", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    assert.equal(manager.reset(), false);

    assert.equal(manager.getState(), "active");

});


/* آزمون ۵۲ */

test("Closed consultation permits a new request", () => {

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

test("Active session can end while extension is pending", () => {

    const environment = createEnvironment();

    const manager = reachActive(environment);

    environment.advance(29 * MINUTE + 50 * SECOND);

    manager.requestExtension(15, true);

    environment.advance(10 * SECOND);

    assert.equal(manager.getState(), "ended");

    assert.equal(

        manager.getSnapshot().extensionState,

        "pending_approval"

    );

    assert.equal(manager.approveExtension(), true);

});


/* آزمون ۵۴ */

test("Late timer execution preserves actual session end", () => {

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

test("Extension payment retains full approved payment period", () => {

    const environment = createEnvironment();

    const manager = reachEnded(environment);

    environment.advance(HOUR - SECOND);

    const id = approveRequest(manager);

    environment.advance(4 * MINUTE);

    assert.equal(

        manager.confirmExtensionPayment(
            id,
            "PAY-002"
        ),

        true

    );

    assert.equal(manager.getState(), "active");

});


/* گزارش نهایی */

console.log("");

console.log(
    "Consultation State Management Tests V2.0"
);

console.log("Passed:", passed);

console.log("Failed:", failed);

console.log("Total:", passed + failed);

if (failed > 0) {

    console.error(
        "CONSULTATION STATE V2 TESTS FAILED"
    );

    process.exitCode = 1;

} else {

    console.log(
        "CONSULTATION STATE V2 TESTS PASSED"
    );

}


// END consultation-state-v2.test.cjs V2.0
