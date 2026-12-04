"use strict";

// Consultation State Management Tests
// Version 1.0

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

const source = fs.readFileSync(
    path.join(root, "js/consultation-state.js"),
    "utf8"
);

let passed = 0;
let failed = 0;


/* ایجاد محیط مستقل برای هر آزمون */

function createManager() {

    const context = vm.createContext({

        console: {

            log() {},

            warn() {},

            error() {}

        }

    });

    vm.runInContext(source, context, {

        filename: "consultation-state.js"

    });

    return vm.runInContext(
        "consultationStateManager",
        context
    );

}


/* اجرای آزمون مستقل */

function test(title, callback) {

    try {

        const manager = createManager();

        callback(manager);

        passed++;

        console.log("PASS: " + title);

    } catch (error) {

        failed++;

        console.error("FAIL: " + title);

        console.error(error.message);

    }

}


/* انتقال متوالی میان وضعیت‌ها */

function advance(manager, states) {

    for (const state of states) {

        assert.equal(

            manager.transition(state),

            true,

            "Transition failed: " + state

        );

        assert.equal(
            manager.getState(),
            state
        );

    }

}


/* مسیر استاندارد پرداخت */

function reachPayment(manager) {

    advance(manager, [

        "selecting",

        "booking",

        "invoice",

        "payment"

    ]);

}


/* مسیر استاندارد جلسه فعال */

function reachActiveSession(manager) {

    reachPayment(manager);

    advance(manager, [

        "paid",

        "active"

    ]);

}


/* آزمون شماره ۱ */

test("Initial state is valid", manager => {

    assert.equal(
        manager.getState(),
        "idle"
    );

    assert.equal(
        manager.isPageAllowed("home"),
        true
    );

    assert.equal(
        manager.hasPaymentBarrier(),
        false
    );

    assert.equal(
        manager.hasActiveSession(),
        false
    );

    assert.equal(
        manager.getHistory().length,
        0
    );

});


/* آزمون شماره ۲ */

test("Valid transitions are accepted", manager => {

    advance(manager, [

        "selecting",

        "booking",

        "invoice",

        "booking",

        "selecting",

        "idle"

    ]);

});


/* آزمون شماره ۳ */

test("Invalid transitions are rejected", manager => {

    assert.equal(
        manager.transition("paid"),
        false
    );

    assert.equal(
        manager.transition("active"),
        false
    );

    assert.equal(
        manager.transition("completed"),
        false
    );

    assert.equal(
        manager.getState(),
        "idle"
    );

    assert.equal(
        manager.getHistory().length,
        0
    );

});


/* آزمون شماره ۴ */

test("Invalid state values are rejected", manager => {

    const invalidStates = [

        null,

        undefined,

        "",

        123,

        {},

        "unknown",

        "__proto__",

        "constructor",

        "toString"

    ];

    for (const state of invalidStates) {

        assert.equal(
            manager.isValidState(state),
            false
        );

        assert.equal(
            manager.transition(state),
            false
        );

    }

    assert.equal(
        manager.getState(),
        "idle"
    );

});


/* آزمون شماره ۵ */

test("Immediate consultation lifecycle", manager => {

    reachActiveSession(manager);

    advance(manager, [

        "review",

        "completed"

    ]);

    assert.equal(
        manager.hasCompletionBarrier(),
        true
    );

    assert.equal(
        manager.hasActiveSession(),
        false
    );

});


/* آزمون شماره ۶ */

test("Reservation lifecycle", manager => {

    reachPayment(manager);

    advance(manager, [
        "reserved"
    ]);

    assert.equal(
        manager.isPageAllowed("receipt"),
        true
    );

    assert.equal(
        manager.hasPaymentBarrier(),
        true
    );

    assert.equal(
        manager.hasActiveSession(),
        false
    );

    assert.equal(
        manager.transition("active"),
        false
    );

});


/* آزمون شماره ۷ */

test("Failed payment is handled correctly", manager => {

    reachPayment(manager);

    advance(manager, [
        "payment_failed"
    ]);

    assert.equal(
        manager.isPageAllowed("failed"),
        true
    );

    assert.equal(
        manager.hasPaymentBarrier(),
        false
    );

    assert.equal(
        manager.transition("active"),
        false
    );

});


/* آزمون شماره ۸ */

test("Payment retry is allowed", manager => {

    reachPayment(manager);

    advance(manager, [

        "payment_failed",

        "payment",

        "paid"

    ]);

    assert.equal(
        manager.hasPaymentBarrier(),
        true
    );

});


/* آزمون شماره ۹ */

test("Payment barrier prevents invalid return", manager => {

    reachPayment(manager);

    advance(manager, [
        "paid"
    ]);

    const blockedStates = [

        "idle",

        "selecting",

        "booking",

        "invoice",

        "payment",

        "payment_failed",

        "cancelled"

    ];

    for (const state of blockedStates) {

        assert.equal(
            manager.transition(state),
            false
        );

    }

    assert.equal(
        manager.isPageAllowed("payment"),
        false
    );

    assert.equal(
        manager.getState(),
        "paid"
    );

});


/* آزمون شماره ۱۰ */

test("Active session is detected", manager => {

    reachActiveSession(manager);

    assert.equal(
        manager.hasActiveSession(),
        true
    );

    assert.equal(
        manager.isPageAllowed("room"),
        true
    );

    assert.equal(
        manager.hasPaymentBarrier(),
        true
    );

    assert.equal(
        manager.canCancel(),
        false
    );

});


/* آزمون شماره ۱۱ */

test("Session extension lifecycle", manager => {

    reachActiveSession(manager);

    advance(manager, [
        "extending"
    ]);

    assert.equal(
        manager.hasActiveSession(),
        true
    );

    assert.equal(
        manager.isPageAllowed("extension"),
        true
    );

    advance(manager, [
        "active"
    ]);

    assert.equal(
        manager.isPageAllowed("room"),
        true
    );

});


/* آزمون شماره ۱۲ */

test("Session can end during extension", manager => {

    reachActiveSession(manager);

    advance(manager, [

        "extending",

        "review"

    ]);

    assert.equal(
        manager.hasActiveSession(),
        false
    );

    assert.equal(
        manager.hasCompletionBarrier(),
        true
    );

});


/* آزمون شماره ۱۳ */

test("Completed session cannot reopen", manager => {

    reachActiveSession(manager);

    advance(manager, [
        "review"
    ]);

    assert.equal(
        manager.transition("active"),
        false
    );

    assert.equal(
        manager.transition("extending"),
        false
    );

    advance(manager, [
        "completed"
    ]);

    assert.equal(
        manager.transition("active"),
        false
    );

    assert.equal(
        manager.transition("review"),
        false
    );

    assert.equal(
        manager.isPageAllowed("room"),
        false
    );

});


/* آزمون شماره ۱۴ */

test("Cancellation after payment is rejected", manager => {

    reachPayment(manager);

    advance(manager, [
        "paid"
    ]);

    assert.equal(
        manager.canCancel(),
        false
    );

    assert.equal(
        manager.transition("cancelled"),
        false
    );

    advance(manager, [
        "active"
    ]);

    assert.equal(
        manager.transition("cancelled"),
        false
    );

});


/* آزمون شماره ۱۵ */

test("Cancellation before payment is allowed", manager => {

    advance(manager, [

        "selecting",

        "booking",

        "invoice"

    ]);

    assert.equal(
        manager.canCancel(),
        true
    );

    advance(manager, [
        "cancelled"
    ]);

    assert.equal(
        manager.hasPaymentBarrier(),
        false
    );

    assert.equal(
        manager.isPageAllowed("home"),
        true
    );

});


/* آزمون شماره ۱۶ */

test("Cancelled request can be reset", manager => {

    advance(manager, [

        "selecting",

        "booking",

        "cancelled"

    ]);

    assert.equal(
        manager.canStartNewRequest(),
        true
    );

    assert.equal(
        manager.reset(),
        true
    );

    assert.equal(
        manager.getState(),
        "idle"
    );

    assert.equal(
        manager.getHistory().length,
        0
    );

});


/* آزمون شماره ۱۷ */

test("Completed request can be reset", manager => {

    reachActiveSession(manager);

    advance(manager, [

        "review",

        "completed"

    ]);

    assert.equal(
        manager.canStartNewRequest(),
        true
    );

    assert.equal(
        manager.reset(),
        true
    );

    assert.equal(
        manager.getState(),
        "idle"
    );

    assert.equal(
        manager.hasCompletionBarrier(),
        false
    );

    assert.equal(
        manager.getHistory().length,
        0
    );

});


/* آزمون شماره ۱۸ */

test("Protected request cannot be reset", manager => {

    reachPayment(manager);

    advance(manager, [
        "paid"
    ]);

    assert.equal(
        manager.reset(),
        false
    );

    advance(manager, [
        "active"
    ]);

    assert.equal(
        manager.reset(),
        false
    );

    advance(manager, [
        "extending"
    ]);

    assert.equal(
        manager.reset(),
        false
    );

    advance(manager, [
        "review"
    ]);

    assert.equal(
        manager.reset(),
        false
    );

    assert.equal(
        manager.getState(),
        "review"
    );

});


/* آزمون شماره ۱۹ */

test("Page access follows current state", manager => {

    const pages = [

        "home",
        "topics",
        "types",
        "lawyers",
        "profile",
        "booking",
        "invoice",
        "payment",
        "failed",
        "receipt",
        "room",
        "extension",
        "review",
        "completed"

    ];

    function checkPages(allowed) {

        for (const page of pages) {

            assert.equal(

                manager.isPageAllowed(page),

                allowed.includes(page),

                "Unexpected page access: " + page

            );

        }

        assert.equal(
            manager.isPageAllowed("unknown"),
            false
        );

        assert.equal(
            manager.isPageAllowed(null),
            false
        );

    }

    checkPages(["home"]);

    advance(manager, ["selecting"]);

    checkPages([
        "topics",
        "types",
        "lawyers",
        "profile"
    ]);

    advance(manager, ["booking"]);

    checkPages(["booking"]);

    advance(manager, ["invoice"]);

    checkPages(["invoice"]);

    advance(manager, ["payment"]);

    checkPages(["payment"]);

    advance(manager, ["payment_failed"]);

    checkPages(["failed"]);

    advance(manager, ["payment", "paid"]);

    checkPages(["receipt"]);

    advance(manager, ["active"]);

    checkPages(["room"]);

    advance(manager, ["extending"]);

    checkPages(["extension"]);

    advance(manager, ["review"]);

    checkPages(["review"]);

    advance(manager, ["completed"]);

    checkPages(["completed"]);

});


/* آزمون شماره ۲۰ */

test("State history is recorded correctly", manager => {

    advance(manager, [

        "selecting",

        "booking",

        "invoice"

    ]);

    const history = manager.getHistory();

    assert.equal(
        history.length,
        3
    );

    assert.equal(
        history[0].from,
        "idle"
    );

    assert.equal(
        history[0].to,
        "selecting"
    );

    assert.equal(
        history[2].from,
        "booking"
    );

    assert.equal(
        history[2].to,
        "invoice"
    );

    for (let index = 0; index < history.length; index++) {

        assert.equal(
            history[index].revision,
            index + 1
        );

        assert.ok(
            Number.isFinite(history[index].timestamp)
        );

    }

    const snapshot = manager.getSnapshot();

    assert.equal(
        snapshot.state,
        "invoice"
    );

    assert.equal(
        snapshot.revision,
        3
    );

    assert.equal(
        snapshot.canCancel,
        true
    );

    assert.equal(
        manager.transition("invoice"),
        true
    );

    assert.equal(
        manager.getHistory().length,
        3
    );

});


/* آزمون شماره ۲۱ */

test("History is protected from external mutation", manager => {

    advance(manager, [

        "selecting",

        "booking"

    ]);

    const history = manager.getHistory();

    history[0].to = "modified";

    history.pop();

    const freshHistory = manager.getHistory();

    assert.equal(
        freshHistory.length,
        2
    );

    assert.equal(
        freshHistory[0].to,
        "selecting"
    );

    const snapshot = manager.getSnapshot();

    snapshot.state = "modified";

    assert.equal(
        manager.getState(),
        "booking"
    );

});


/* آزمون شماره ۲۲ */

test("History limit is enforced", manager => {

    for (let index = 0; index < 60; index++) {

        advance(manager, [

            "selecting",

            "idle"

        ]);

    }

    const history = manager.getHistory();

    assert.equal(
        history.length,
        100
    );

    assert.equal(
        history[0].revision,
        21
    );

    assert.equal(
        history[99].revision,
        120
    );

    assert.equal(
        manager.getSnapshot().revision,
        120
    );

    assert.equal(
        manager.getState(),
        "idle"
    );

});


/* گزارش نهایی */

console.log("");

console.log(
    "========================================"
);

console.log(
    "Consultation State Management Tests V1.0"
);

console.log("Passed: " + passed);

console.log("Failed: " + failed);

console.log(
    "Total: " + (passed + failed)
);

console.log(
    "========================================"
);

if (failed > 0) {

    console.error(
        "CONSULTATION STATE TESTS FAILED"
    );

    process.exitCode = 1;

} else {

    console.log(
        "CONSULTATION STATE TESTS PASSED"
    );

}


// END consultation-state.test.cjs V1.0
