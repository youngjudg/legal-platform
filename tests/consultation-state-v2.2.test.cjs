"use strict";

// Consultation State Management Tests
// Version 2.2

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");

const previousTestPath = path.join(
    __dirname,
    "consultation-state-v2.1.test.cjs"
);

const newStatePath = path.join(
    root,
    "js/consultation-state-v2.2.js"
);

const previousTestSource = fs.readFileSync(
    previousTestPath,
    "utf8"
);

if (!fs.existsSync(newStatePath)) {

    throw new Error(
        "Consultation State Manager V2.2 not found"
    );

}


/* کنترل ساختار آزمون‌های قبلی */

function replaceExactlyOnce(
    source,
    before,
    after
) {

    const first = source.indexOf(before);

    if (
        first === -1 ||
        source.indexOf(
            before,
            first + before.length
        ) !== -1
    ) {

        throw new Error(
            "Unexpected V2.1 test structure: " +
            before
        );

    }

    return source.replace(before, after);

}


const reportMarker = "/* گزارش نهایی */";

const reportIndex =
    previousTestSource.indexOf(reportMarker);

if (
    reportIndex === -1 ||
    previousTestSource.indexOf(
        reportMarker,
        reportIndex + reportMarker.length
    ) !== -1
) {

    throw new Error(
        "Invalid previous test report structure"
    );

}

if (
    !previousTestSource.trimEnd().endsWith(
        "// END consultation-state-v2.1.test.cjs V2.1"
    )
) {

    throw new Error(
        "Invalid V2.1 test end marker"
    );

}


/* انتقال آزمون‌های قبلی به ماشین حالت جدید */

let regressionSource =
    previousTestSource.slice(0, reportIndex);

regressionSource = replaceExactlyOnce(
    regressionSource,
    "js/consultation-state-v2.1.js",
    "js/consultation-state-v2.2.js"
);

regressionSource = replaceExactlyOnce(
    regressionSource,
    "createConsultationStateManagerV21",
    "createConsultationStateManagerV22"
);

regressionSource = replaceExactlyOnce(
    regressionSource,
    "// Version 2.1",
    "// Version 2.2"
);

const previousTestCount = (
    regressionSource.match(
        /^\s*test\s*\(/gm
    ) || []
).length;

assert.equal(
    previousTestCount,
    85,
    "Expected exactly 85 regression tests"
);


/* آزمون‌های اختصاصی نسخه 2.2 */

const additionalTests = `

assert.equal(
    passed + failed,
    85,
    "Regression test count mismatch"
);

const regressionPassed = passed;
const regressionFailed = failed;

console.log("");

console.log(
    "Starting 15 dedicated V2.2 tests"
);

console.log("");


/* ابزار کمکی رزرو */

function reachUnpaidReservation(environment) {

    const manager = environment.manager;

    reachBooking(manager);

    const scheduledAt =
        environment.now() + HOUR;

    assert.equal(
        manager.setReservation(scheduledAt),
        true
    );

    assert.equal(
        manager.getSnapshot().reservation.scheduledAt,
        scheduledAt
    );

    return manager;

}


/* آزمون ۸۶ */

test("86 - Returning to selection clears lawyer", () => {

    const { manager } = createEnvironment();

    reachBooking(manager);

    assert.equal(
        manager.getSnapshot().lawyerId,
        "LAWYER-001"
    );

    assert.equal(
        manager.transition("selecting"),
        true
    );

    const snapshot = manager.getSnapshot();

    assert.equal(snapshot.state, "selecting");

    assert.equal(snapshot.lawyerId, "");

    assert.equal(snapshot.reservation, null);

});


/* آزمون ۸۷ */

test("87 - Changing lawyer clears previous reservation", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

    assert.equal(
        manager.bindLawyer("LAWYER-002"),
        true
    );

    const snapshot = manager.getSnapshot();

    assert.equal(
        snapshot.lawyerId,
        "LAWYER-002"
    );

    assert.equal(snapshot.reservation, null);

    assert.equal(snapshot.state, "booking");

});


/* آزمون ۸۸ */

test("88 - Reselecting the same lawyer cannot restore old reservation", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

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

    const snapshot = manager.getSnapshot();

    assert.equal(
        snapshot.lawyerId,
        "LAWYER-001"
    );

    assert.equal(snapshot.reservation, null);

});


/* آزمون ۸۹ */

test("89 - Leaving selection clears bound lawyer", () => {

    const { manager } = createEnvironment();

    assert.equal(
        manager.transition("selecting"),
        true
    );

    assert.equal(
        manager.bindLawyer("LAWYER-001"),
        true
    );

    assert.equal(
        manager.transition("idle"),
        true
    );

    const snapshot = manager.getSnapshot();

    assert.equal(snapshot.state, "idle");

    assert.equal(snapshot.lawyerId, "");

    assert.equal(snapshot.reservation, null);

    assert.equal(snapshot.trackingCode, "");

});


/* آزمون ۹۰ */

test("90 - Reservation can be cleared before payment", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

    assert.equal(
        manager.clearReservation(),
        true
    );

    assert.equal(
        manager.getSnapshot().reservation,
        null
    );

    assert.equal(
        manager.getState(),
        "booking"
    );

    assert.equal(
        manager.setReservation(
            environment.now() + 2 * HOUR
        ),
        true
    );

    assert.equal(
        manager.getSnapshot().reservation.scheduledAt,
        environment.now() + 2 * HOUR
    );

});


/* آزمون ۹۱ */

test("91 - Clearing reservation preserves selected lawyer", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

    assert.equal(
        manager.clearReservation(),
        true
    );

    assert.equal(
        manager.getSnapshot().lawyerId,
        "LAWYER-001"
    );

    assert.equal(
        manager.getSnapshot().reservation,
        null
    );

});


/* آزمون ۹۲ */

test("92 - Returning from invoice preserves reservation", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

    const original =
        manager.getSnapshot().reservation;

    assert.equal(
        manager.transition("invoice"),
        true
    );

    assert.equal(
        manager.transition("booking"),
        true
    );

    const snapshot = manager.getSnapshot();

    assert.equal(snapshot.state, "booking");

    assert.equal(
        snapshot.lawyerId,
        original.lawyerId
    );

    assert.equal(
        snapshot.reservation.scheduledAt,
        original.scheduledAt
    );

    assert.equal(
        snapshot.reservation.startedAt,
        original.startedAt
    );

});


/* آزمون ۹۳ */

test("93 - Lawyer cannot be cleared after payment", () => {

    const environment = createEnvironment();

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

    assert.equal(manager.clearLawyer(), false);

    assert.equal(
        manager.getSnapshot().lawyerId,
        "LAWYER-001"
    );

    assert.equal(manager.startSession(), true);

    assert.equal(manager.clearLawyer(), false);

    environment.advance(30 * MINUTE);

    assert.equal(manager.clearLawyer(), false);

    environment.advance(HOUR);

    assert.equal(manager.clearLawyer(), false);

    assert.equal(
        manager.getSnapshot().lawyerId,
        "LAWYER-001"
    );

});


/* آزمون ۹۴ */

test("94 - Paid reservation cannot be cleared", () => {

    const environment = createEnvironment();

    const manager = reachReserved(environment);

    const original =
        manager.getSnapshot().reservation;

    assert.equal(
        manager.clearReservation(),
        false
    );

    assert.equal(
        manager.clearLawyer(),
        false
    );

    assert.equal(
        manager.getSnapshot().reservation.scheduledAt,
        original.scheduledAt
    );

    environment.advance(HOUR);

    assert.equal(
        manager.startReservedSession(true, true),
        true
    );

    assert.equal(
        manager.clearReservation(),
        false
    );

    assert.equal(
        manager.getSnapshot().reservation.scheduledAt,
        original.scheduledAt
    );

});


/* آزمون ۹۵ */

test("95 - Automatic and explicit clearing events are recorded", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

    const scheduledAt =
        manager.getSnapshot().reservation.scheduledAt;

    assert.equal(
        manager.transition("selecting"),
        true
    );

    const history = manager.getHistory();

    const reservationEvent = history.find(
        item =>
            item.event === "demo_reservation_cleared"
    );

    const lawyerEvent = history.find(
        item =>
            item.event === "demo_lawyer_cleared"
    );

    assert.ok(reservationEvent);

    assert.ok(lawyerEvent);

    assert.equal(
        reservationEvent.details.lawyerId,
        "LAWYER-001"
    );

    assert.equal(
        reservationEvent.details.scheduledAt,
        scheduledAt
    );

    assert.equal(
        lawyerEvent.details.lawyerId,
        "LAWYER-001"
    );

    assert.ok(
        reservationEvent.revision <
        lawyerEvent.revision
    );

    assert.equal(
        manager.bindLawyer("LAWYER-002"),
        true
    );

    assert.equal(
        manager.clearLawyer(),
        true
    );

    assert.equal(
        manager.getSnapshot().lawyerId,
        ""
    );

    assert.ok(
        manager.getHistory().some(
            item =>
                item.event === "demo_lawyer_cleared" &&
                item.details.lawyerId === "LAWYER-002"
        )
    );

});


/* آزمون ۹۶ */

test("96 - Repeated clearing does not create duplicate events", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

    assert.equal(
        manager.clearReservation(),
        true
    );

    const firstRevision =
        manager.getSnapshot().revision;

    assert.equal(
        manager.clearReservation(),
        true
    );

    assert.equal(
        manager.getSnapshot().revision,
        firstRevision
    );

    assert.equal(
        manager.transition("selecting"),
        true
    );

    assert.equal(
        manager.bindLawyer("LAWYER-002"),
        true
    );

    assert.equal(
        manager.clearLawyer(),
        true
    );

    const secondRevision =
        manager.getSnapshot().revision;

    assert.equal(
        manager.clearLawyer(),
        true
    );

    assert.equal(
        manager.getSnapshot().revision,
        secondRevision
    );

    const events = manager.getHistory();

    assert.equal(
        events.filter(
            item =>
                item.event === "demo_reservation_cleared"
        ).length,
        1
    );

    assert.equal(
        events.filter(
            item =>
                item.event === "demo_lawyer_cleared"
        ).length,
        2
    );

});


/* آزمون ۹۷ */

test("97 - Explicit clearing is blocked outside demo mode", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

    const original = manager.getSnapshot();

    environment.setDemoMode(false);

    assert.equal(
        manager.clearReservation(),
        false
    );

    assert.equal(
        manager.getSnapshot().reservation.scheduledAt,
        original.reservation.scheduledAt
    );

    environment.setDemoMode(true);

    assert.equal(
        manager.transition("selecting"),
        true
    );

    assert.equal(
        manager.bindLawyer("LAWYER-002"),
        true
    );

    environment.setDemoMode(false);

    const before = manager.getSnapshot();

    assert.equal(
        manager.clearLawyer(),
        false
    );

    assert.equal(
        manager.clearReservation(),
        false
    );

    const after = manager.getSnapshot();

    assert.equal(
        after.lawyerId,
        before.lawyerId
    );

    assert.equal(
        after.revision,
        before.revision
    );

});


/* آزمون ۹۸ */

test("98 - Cancelled reservation is preserved in archive", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

    const original =
        manager.getSnapshot().reservation;

    assert.equal(
        manager.transition("cancelled"),
        true
    );

    assert.equal(
        manager.getSnapshot().lawyerId,
        "LAWYER-001"
    );

    assert.equal(
        manager.getSnapshot().reservation.scheduledAt,
        original.scheduledAt
    );

    assert.equal(manager.reset(), true);

    const archive =
        manager.getConsultationArchive();

    assert.equal(archive.length, 1);

    assert.equal(
        archive[0].finalState,
        "cancelled"
    );

    assert.equal(
        archive[0].lawyerId,
        "LAWYER-001"
    );

    assert.equal(
        archive[0].reservation.scheduledAt,
        original.scheduledAt
    );

    assert.equal(
        manager.getSnapshot().lawyerId,
        ""
    );

    assert.equal(
        manager.getSnapshot().reservation,
        null
    );

});


/* آزمون ۹۹ */

test("99 - Immediate payment clears stale reservation", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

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
            "TEST-IMMEDIATE",
            "PAY-IMMEDIATE",
            true
        ),
        true
    );

    const snapshot = manager.getSnapshot();

    assert.equal(snapshot.state, "paid");

    assert.equal(snapshot.reservation, null);

    assert.equal(
        snapshot.lawyerId,
        "LAWYER-001"
    );

    assert.equal(
        snapshot.trackingCode,
        "TEST-IMMEDIATE"
    );

    assert.ok(
        manager.getHistory().some(
            item =>
                item.event === "demo_reservation_cleared"
        )
    );

    assert.equal(manager.startSession(), true);

});


/* آزمون ۱۰۰ */

test("100 - Clearing is blocked during invoice and payment", () => {

    const environment = createEnvironment();

    const manager =
        reachUnpaidReservation(environment);

    const original =
        manager.getSnapshot().reservation;

    assert.equal(
        manager.clearLawyer(),
        false
    );

    assert.equal(
        manager.transition("invoice"),
        true
    );

    assert.equal(
        manager.clearLawyer(),
        false
    );

    assert.equal(
        manager.clearReservation(),
        false
    );

    assert.equal(
        manager.transition("payment"),
        true
    );

    assert.equal(
        manager.clearLawyer(),
        false
    );

    assert.equal(
        manager.clearReservation(),
        false
    );

    assert.equal(
        manager.transition("payment_failed"),
        true
    );

    assert.equal(
        manager.clearLawyer(),
        false
    );

    assert.equal(
        manager.clearReservation(),
        false
    );

    assert.equal(
        manager.getSnapshot().reservation.scheduledAt,
        original.scheduledAt
    );

    assert.equal(
        manager.getSnapshot().lawyerId,
        "LAWYER-001"
    );

    assert.equal(
        manager.transition("invoice"),
        true
    );

    assert.equal(
        manager.transition("booking"),
        true
    );

    assert.equal(
        manager.clearReservation(),
        true
    );

    assert.equal(
        manager.getSnapshot().reservation,
        null
    );

});


/* گزارش نهایی نسخه 2.2 */

const dedicatedPassed =
    passed - regressionPassed;

const dedicatedFailed =
    failed - regressionFailed;

console.log("");

console.log(
    "========================================"
);

console.log(
    "Consultation State Management Tests V2.2"
);

console.log(
    "========================================"
);

console.log(
    "Regression Passed:",
    regressionPassed
);

console.log(
    "Regression Failed:",
    regressionFailed
);

console.log(
    "Dedicated Passed:",
    dedicatedPassed
);

console.log(
    "Dedicated Failed:",
    dedicatedFailed
);

console.log("");

console.log("Passed:", passed);

console.log("Failed:", failed);

console.log("Total:", passed + failed);

if (
    regressionPassed + regressionFailed !== 85 ||
    dedicatedPassed + dedicatedFailed !== 15 ||
    passed + failed !== 100
) {

    console.error(
        "Unexpected number of V2.2 tests"
    );

    process.exitCode = 1;

}

if (failed > 0) {

    console.error(
        "CONSULTATION STATE V2.2 TESTS FAILED"
    );

    process.exitCode = 1;

} else if (passed === 100) {

    console.log(
        "CONSULTATION STATE V2.2 TESTS PASSED"
    );

}

`;


/* اجرای یکپارچه آزمون‌ها */

const completeTestSource =
    regressionSource +
    "\n\n" +
    additionalTests;

const testContext = vm.createContext({

    require,

    console,

    process,

    __dirname,

    __filename

});

const script = new vm.Script(
    completeTestSource,
    {
        filename:
            "consultation-state-v2.2.combined.test.cjs"
    }
);

script.runInContext(testContext);


// END consultation-state-v2.2.test.cjs V2.2
