"use strict";

// Consultation Controller Tests
// Version 1.0

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");

const files = [

    "js/config.js",

    "js/consultation-state-v2.1.js",

    "js/consultation-controller.js"

];

const SECOND = 1000;
const MINUTE = 60000;
const HOUR = 60 * MINUTE;

let passed = 0;
let failed = 0;


/* ایجاد محیط مستقل آزمون */

function createEnvironment(options = {}) {

    let time = 1800000000000;

    let demoMode = true;

    let scheduleAvailable = true;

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

        testDemoMode: () => demoMode,

        testSchedule: () => scheduleAvailable

    });

    for (const file of files) {

        vm.runInContext(

            fs.readFileSync(
                path.join(root, file),
                "utf8"
            ),

            context,

            { filename: file }

        );

    }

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

    if (typeof options.modifyConfig === "function") {

        options.modifyConfig(config);

    }

    context.testConfig = config;

    const controller = vm.runInContext(

        `createConsultationController({

            config: testConfig,

            now: testClock,

            checkSchedule: testSchedule

        })`,

        context

    );

    return {

        controller,

        config,

        now() {
            return time;
        },

        advance(milliseconds) {

            time += milliseconds;

            return controller.tick();

        },

        setDemoMode(value) {

            demoMode = value;

        },

        setSchedule(value) {

            scheduleAvailable = value;

        }

    };

}


/* اجرای مستقل هر آزمون */

function test(name, action) {

    try {

        action();

        passed++;

        console.log(
            `PASS ${passed + failed}: ${name}`
        );

    } catch (error) {

        failed++;

        console.error(
            `FAIL ${passed + failed}: ${name}`
        );

        console.error(error.stack);

    }

}


/* داده‌های کاملاً آزمایشی */

function demoLawyer() {

    return {

        id: "LAWYER-001",

        name: "وکیل آزمایشی"

    };

}


/* توابع کمکی */

function reachBooking(controller) {

    assert.equal(
        controller.beginConsultation(),
        true
    );

    assert.equal(
        controller.selectTopic("حقوقی"),
        true
    );

    assert.equal(
        controller.selectType("متنی"),
        true
    );

    assert.equal(
        controller.selectLawyer(demoLawyer()),
        true
    );

}


function reachInvoice(controller) {

    reachBooking(controller);

    assert.equal(
        controller.bookImmediate(true),
        true
    );

    assert.equal(
        controller.createInvoice(300000),
        true
    );

}


function reachPayment(controller) {

    reachInvoice(controller);

    assert.equal(
        controller.acceptRules(true),
        true
    );

    assert.equal(
        controller.beginPayment(),
        true
    );

}


function reachPaid(controller) {

    reachPayment(controller);

    assert.equal(

        controller.confirmPayment(
            "TEST-001",
            "PAY-001"
        ),

        true

    );

}


function reachActive(controller) {

    reachPaid(controller);

    assert.equal(
        controller.startSession(),
        true
    );

}


function reachEnded(environment) {

    reachActive(environment.controller);

    environment.advance(

        environment.config.initialDurationMinutes *
        MINUTE

    );

    assert.equal(

        environment.controller.getSnapshot().state,

        "ended"

    );

}


function reachReserved(environment) {

    const controller = environment.controller;

    reachBooking(controller);

    assert.equal(

        controller.bookReserved(
            environment.now() + HOUR
        ),

        true

    );

    assert.equal(
        controller.createInvoice(300000),
        true
    );

    assert.equal(
        controller.acceptRules(true),
        true
    );

    assert.equal(
        controller.beginPayment(),
        true
    );

    assert.equal(

        controller.confirmPayment(
            "TEST-RESERVED",
            "PAY-RESERVED"
        ),

        true

    );

}


function approveExtension(controller, minutes = 15) {

    assert.equal(

        controller.requestExtension(
            minutes,
            true
        ),

        true

    );

    const id =
        controller.getSnapshot().extensionRequest.id;

    assert.equal(
        controller.approveExtension(id),
        true
    );

    return id;

}


/* ========================================
   انتخاب موضوع، نوع مشاوره و وکیل
   ======================================== */


/* Test 01 */

test("Initial controller state", () => {

    const { controller: c } = createEnvironment();

    const s = c.getSnapshot();

    assert.equal(s.state, "idle");
    assert.equal(s.topic, "");
    assert.equal(s.consultationType, "");
    assert.equal(s.selectedLawyer, null);
    assert.equal(s.booking, null);
    assert.equal(s.invoice, null);
    assert.equal(s.acceptedRules, false);
    assert.equal(s.messageCount, 0);
    assert.equal(s.demoMode, true);

});


/* Test 02 */

test("Begin consultation", () => {

    const { controller: c } = createEnvironment();

    assert.equal(c.beginConsultation(), true);

    assert.equal(
        c.getSnapshot().state,
        "selecting"
    );

    assert.equal(c.beginConsultation(), false);

});


/* Test 03 */

test("Selection blocked before consultation", () => {

    const { controller: c } = createEnvironment();

    assert.equal(c.selectTopic("حقوقی"), false);
    assert.equal(c.selectType("متنی"), false);
    assert.equal(c.selectLawyer(demoLawyer()), false);

});


/* Test 04 */

test("Topic validation", () => {

    const { controller: c } = createEnvironment();

    c.beginConsultation();

    for (const value of [

        "",
        "   ",
        null,
        undefined,
        123,
        "a".repeat(201)

    ]) {

        assert.equal(c.selectTopic(value), false);

    }

    assert.equal(
        c.selectTopic("  حقوقی  "),
        true
    );

    assert.equal(
        c.getSnapshot().topic,
        "حقوقی"
    );

});


/* Test 05 */

test("Consultation type requires topic", () => {

    const { controller: c } = createEnvironment();

    c.beginConsultation();

    assert.equal(c.selectType("متنی"), false);

    c.selectTopic("حقوقی");

    assert.equal(c.selectType("متنی"), true);

});


/* Test 06 */

test("Consultation type validation", () => {

    const { controller: c } = createEnvironment();

    c.beginConsultation();
    c.selectTopic("حقوقی");

    for (const value of [

        "",
        " ",
        null,
        123,
        "a".repeat(101)

    ]) {

        assert.equal(c.selectType(value), false);

    }

    assert.equal(c.selectType("  متنی  "), true);

    assert.equal(
        c.getSnapshot().consultationType,
        "متنی"
    );

});


/* Test 07 */

test("Changing topic clears consultation type", () => {

    const { controller: c } = createEnvironment();

    c.beginConsultation();
    c.selectTopic("حقوقی");
    c.selectType("متنی");

    assert.equal(c.selectTopic("کیفری"), true);

    assert.equal(
        c.getSnapshot().consultationType,
        ""
    );

});


/* Test 08 */

test("Lawyer requires topic and type", () => {

    const { controller: c } = createEnvironment();

    c.beginConsultation();

    assert.equal(c.selectLawyer(demoLawyer()), false);

    c.selectTopic("حقوقی");

    assert.equal(c.selectLawyer(demoLawyer()), false);

    c.selectType("متنی");

    assert.equal(c.selectLawyer(demoLawyer()), true);

});


/* Test 09 */

test("Lawyer input validation", () => {

    const { controller: c } = createEnvironment();

    c.beginConsultation();
    c.selectTopic("حقوقی");
    c.selectType("متنی");

    for (const value of [

        null,

        {},

        { id: "", name: "Test" },

        { id: "LAW-1", name: "" },

        { id: -1, name: "Test" },

        { id: "a".repeat(201), name: "Test" }

    ]) {

        assert.equal(c.selectLawyer(value), false);

    }

});


/* Test 10 */

test("Valid lawyer selection enters booking", () => {

    const { controller: c } = createEnvironment();

    reachBooking(c);

    const s = c.getSnapshot();

    assert.equal(s.state, "booking");

    assert.equal(
        s.selectedLawyer.id,
        "LAWYER-001"
    );

    assert.equal(
        s.lawyerId,
        s.selectedLawyer.id
    );

});


/* Test 11 */

test("Changing lawyer clears booking", () => {

    const { controller: c } = createEnvironment();

    reachBooking(c);

    c.bookImmediate(true);

    assert.equal(c.changeLawyer(), true);

    const s = c.getSnapshot();

    assert.equal(s.state, "selecting");
    assert.equal(s.selectedLawyer, null);
    assert.equal(s.booking, null);
    assert.equal(s.invoice, null);

    assert.equal(

        c.selectLawyer({

            id: "LAWYER-002",

            name: "وکیل دوم آزمایشی"

        }),

        true

    );

    assert.equal(
        c.getSnapshot().lawyerId,
        "LAWYER-002"
    );

});


/* ========================================
   رزرو و صورتحساب
   ======================================== */


/* Test 12 */

test("Immediate booking requires availability", () => {

    const { controller: c } = createEnvironment();

    reachBooking(c);

    assert.equal(c.bookImmediate(false), false);
    assert.equal(c.bookImmediate("true"), false);
    assert.equal(c.bookImmediate(true), true);

    assert.equal(
        c.getSnapshot().booking.mode,
        "immediate"
    );

});


/* Test 13 */

test("Reservation rejects invalid timestamps", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachBooking(c);

    for (const value of [

        null,
        -1,
        NaN,
        e.now(),
        e.now() - SECOND,
        String(e.now() + HOUR)

    ]) {

        assert.equal(c.bookReserved(value), false);

    }

});


/* Test 14 */

test("Valid future reservation", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachBooking(c);

    const scheduledAt = e.now() + HOUR;

    assert.equal(
        c.bookReserved(scheduledAt),
        true
    );

    const s = c.getSnapshot();

    assert.equal(s.booking.mode, "reserved");

    assert.equal(
        s.booking.scheduledAt,
        scheduledAt
    );

    assert.equal(
        s.reservation.scheduledAt,
        scheduledAt
    );

});


/* Test 15 */

test("Invoice requires booking", () => {

    const { controller: c } = createEnvironment();

    reachBooking(c);

    assert.equal(
        c.createInvoice(300000),
        false
    );

});


/* Test 16 */

test("Invoice amount validation", () => {

    const { controller: c } = createEnvironment();

    reachBooking(c);

    c.bookImmediate(true);

    for (const amount of [

        -1,
        1.5,
        NaN,
        Infinity,
        "300000",
        null,
        Number.MAX_SAFE_INTEGER + 1

    ]) {

        assert.equal(c.createInvoice(amount), false);

    }

});


/* Test 17 */

test("Valid invoice data", () => {

    const { controller: c } = createEnvironment();

    reachInvoice(c);

    const s = c.getSnapshot();

    assert.equal(s.state, "invoice");
    assert.equal(s.invoice.amount, 300000);
    assert.equal(s.invoice.currency, "تومان");
    assert.equal(s.invoice.demo, true);
    assert.equal(s.acceptedRules, false);

    assert.equal(
        s.invoice.durationMinutes,
        s.initialDurationMinutes
    );

});


/* Test 18 */

test("Expired reservation blocks invoice", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachBooking(c);

    c.bookReserved(e.now() + MINUTE);

    e.advance(MINUTE);

    assert.equal(
        c.createInvoice(300000),
        false
    );

});


/* Test 19 */

test("Return to booking clears invoice and rules", () => {

    const { controller: c } = createEnvironment();

    reachInvoice(c);

    c.acceptRules(true);

    assert.equal(c.returnToBooking(), true);

    const s = c.getSnapshot();

    assert.equal(s.state, "booking");
    assert.equal(s.invoice, null);
    assert.equal(s.acceptedRules, false);

});


/* ========================================
   مقررات و پرداخت
   ======================================== */


/* Test 20 */

test("Rules require valid boolean", () => {

    const { controller: c } = createEnvironment();

    reachInvoice(c);

    assert.equal(c.acceptRules("true"), false);
    assert.equal(c.acceptRules(1), false);
    assert.equal(c.acceptRules(true), true);
    assert.equal(c.acceptRules(false), true);

    assert.equal(
        c.getSnapshot().acceptedRules,
        false
    );

});


/* Test 21 */

test("Payment requires accepted rules", () => {

    const { controller: c } = createEnvironment();

    reachInvoice(c);

    assert.equal(c.beginPayment(), false);

    c.acceptRules(true);

    assert.equal(c.beginPayment(), true);

});


/* Test 22 */

test("Expired reservation blocks payment entry", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachBooking(c);

    c.bookReserved(e.now() + MINUTE);
    c.createInvoice(300000);
    c.acceptRules(true);

    e.advance(MINUTE);

    assert.equal(c.beginPayment(), false);

});


/* Test 23 */

test("Payment confirmation requires payment state", () => {

    const { controller: c } = createEnvironment();

    reachInvoice(c);

    c.acceptRules(true);

    assert.equal(

        c.confirmPayment("TEST-1", "PAY-1"),

        false

    );

});


/* Test 24 */

test("Payment identifiers must be valid", () => {

    const { controller: c } = createEnvironment();

    reachPayment(c);

    assert.equal(c.confirmPayment("", "PAY-1"), false);

    assert.equal(c.confirmPayment("TEST-1", ""), false);

    assert.equal(c.confirmPayment(" ", "PAY-1"), false);

    assert.equal(c.confirmPayment("TEST-1", null), false);

});


/* Test 25 */

test("Successful immediate demo payment", () => {

    const { controller: c } = createEnvironment();

    reachPaid(c);

    const s = c.getSnapshot();

    assert.equal(s.state, "paid");
    assert.equal(s.trackingCode, "TEST-001");
    assert.equal(s.paymentBarrier, true);
    assert.equal(s.activeSession, false);

});


/* Test 26 */

test("Duplicate initial payment blocked", () => {

    const { controller: c } = createEnvironment();

    reachPaid(c);

    assert.equal(

        c.confirmPayment("TEST-001", "PAY-001"),

        false

    );

});


/* Test 27 */

test("Failed payment and retry", () => {

    const { controller: c } = createEnvironment();

    reachPayment(c);

    assert.equal(c.failPayment(), true);

    assert.equal(
        c.getSnapshot().state,
        "payment_failed"
    );

    assert.equal(c.retryPayment(), true);

    assert.equal(
        c.getSnapshot().state,
        "payment"
    );

    assert.equal(

        c.confirmPayment("TEST-001", "PAY-001"),

        true

    );

});


/* Test 28 */

test("Return to invoice requires renewed acceptance", () => {

    const { controller: c } = createEnvironment();

    reachPayment(c);

    assert.equal(c.returnToInvoice(), true);

    assert.equal(
        c.getSnapshot().acceptedRules,
        false
    );

    assert.equal(c.beginPayment(), false);

});


/* Test 29 */

test("Cancellation before payment", () => {

    const { controller: c } = createEnvironment();

    reachPayment(c);

    assert.equal(c.cancelConsultation(), true);

    assert.equal(
        c.getSnapshot().state,
        "cancelled"
    );

    assert.equal(
        c.confirmPayment("TEST-1", "PAY-1"),
        false
    );

});


/* Test 30 */

test("Cancellation after payment blocked", () => {

    const { controller: c } = createEnvironment();

    reachPaid(c);

    assert.equal(c.cancelConsultation(), false);

    assert.equal(
        c.getSnapshot().state,
        "paid"
    );

});


/* ========================================
   شروع، زمان و پایان جلسه
   ======================================== */


/* Test 31 */

test("Session cannot start before payment", () => {

    const { controller: c } = createEnvironment();

    reachPayment(c);

    assert.equal(c.startSession(), false);

});


/* Test 32 */

test("Immediate session starts with configured duration", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachActive(c);

    const s = c.getSnapshot();

    assert.equal(s.state, "active");

    assert.equal(

        s.remainingSeconds,

        e.config.initialDurationMinutes * 60

    );

    assert.equal(c.startSession(), false);

});


/* Test 33 */

test("Controller reads changed central duration", () => {

    const e = createEnvironment({

        modifyConfig(config) {

            config.initialDurationMinutes = 45;

        }

    });

    const c = e.controller;

    reachActive(c);

    assert.equal(
        c.getSnapshot().remainingSeconds,
        2700
    );

    assert.equal(
        c.getSnapshot().invoice.durationMinutes,
        45
    );

});


/* Test 34 */

test("Reserved session cannot start early", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachReserved(e);

    assert.equal(c.startSession(), false);

    assert.equal(
        c.startReservedSession(true, true),
        false
    );

});


/* Test 35 */

test("Reserved session requires both parties ready", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachReserved(e);

    e.advance(HOUR);

    assert.equal(
        c.startReservedSession(true, false),
        false
    );

    assert.equal(
        c.startReservedSession(false, true),
        false
    );

    assert.equal(
        c.startReservedSession(1, true),
        false
    );

    assert.equal(
        c.startReservedSession(true, true),
        true
    );

});


/* Test 36 */

test("Delayed reserved session receives full duration", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachReserved(e);

    e.advance(HOUR + 10 * MINUTE);

    assert.equal(
        c.startReservedSession(true, true),
        true
    );

    const s = c.getSnapshot();

    assert.equal(s.sessionStartedAt, e.now());

    assert.equal(

        s.remainingSeconds,

        e.config.initialDurationMinutes * 60

    );

});


/* Test 37 */

test("Session warning and automatic ending", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachActive(c);

    const duration =
        e.config.initialDurationMinutes;

    const warning =
        e.config.warningBeforeEndMinutes;

    e.advance((duration - warning) * MINUTE);

    assert.equal(c.getSnapshot().warning, true);

    e.advance(warning * MINUTE);

    assert.equal(c.getSnapshot().state, "ended");

    assert.equal(c.getSnapshot().remainingSeconds, 0);

});


/* Test 38 */

test("Manual session ending", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachActive(c);

    e.advance(2 * MINUTE);

    assert.equal(c.endSession(), true);

    const s = c.getSnapshot();

    assert.equal(s.state, "ended");
    assert.equal(s.elapsedSeconds, 120);
    assert.equal(s.canSendMessage, false);

    assert.equal(c.endSession(), false);

});


/* ========================================
   تمدید و کنترل ظرفیت
   ======================================== */


/* Test 39 */

test("Extension requires eligible session", () => {

    const { controller: c } = createEnvironment();

    assert.equal(
        c.requestExtension(15, true),
        false
    );

    reachPaid(c);

    assert.equal(
        c.requestExtension(15, true),
        false
    );

});


/* Test 40 */

test("Invalid extension duration rejected", () => {

    const { controller: c } = createEnvironment();

    reachActive(c);

    for (const value of [

        0,
        -15,
        10,
        60,
        "15",
        null

    ]) {

        assert.equal(
            c.requestExtension(value, true),
            false
        );

    }

});


/* Test 41 */

test("Extension requires matching request ID", () => {

    const { controller: c } = createEnvironment();

    reachActive(c);

    c.requestExtension(15, true);

    const id =
        c.getSnapshot().extensionRequest.id;

    assert.equal(c.approveExtension(), false);

    assert.equal(c.approveExtension(id + 1), false);

    assert.equal(c.approveExtension(id), true);

});


/* Test 42 */

test("Unavailable lawyer and response timeout", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachActive(c);

    assert.equal(
        c.requestExtension(15, false),
        true
    );

    const id =
        c.getSnapshot().extensionRequest.id;

    e.advance(10 * MINUTE);

    assert.equal(

        c.getSnapshot().extensionState,

        "waiting_for_lawyer"

    );

    assert.equal(c.notifyLawyerAvailable(id), true);

    e.advance(

        e.config.extension.lawyerResponseTimeoutSeconds *
        SECOND

    );

    assert.equal(
        c.getSnapshot().extensionState,
        "expired"
    );

});


/* Test 43 */

test("Successful extension during active session", () => {

    const { controller: c } = createEnvironment();

    reachActive(c);

    const previous = c.getSnapshot();

    const id = approveExtension(c);

    assert.equal(
        c.confirmExtensionPayment(id, "EXT-001"),
        true
    );

    const current = c.getSnapshot();

    assert.equal(

        current.sessionDeadline,

        previous.sessionDeadline + 15 * MINUTE

    );

    assert.equal(

        current.totalDurationMinutes,

        previous.totalDurationMinutes + 15

    );

    assert.equal(
        current.trackingCode,
        previous.trackingCode
    );

});


/* Test 44 */

test("Extension resumes ended consultation", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachEnded(e);

    e.advance(20 * MINUTE);

    const id = approveExtension(c);

    assert.equal(
        c.confirmExtensionPayment(id, "EXT-001"),
        true
    );

    const s = c.getSnapshot();

    assert.equal(s.state, "active");
    assert.equal(s.remainingSeconds, 900);

    assert.equal(

        s.elapsedSeconds,

        e.config.initialDurationMinutes * 60

    );

});


/* Test 45 */

test("Schedule conflict blocks approval", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachActive(c);

    c.requestExtension(15, true);

    const id =
        c.getSnapshot().extensionRequest.id;

    e.setSchedule(false);

    assert.equal(c.approveExtension(id), false);

    assert.equal(
        c.getSnapshot().extensionState,
        "rejected"
    );

    assert.equal(
        c.getSnapshot().capacityReservation,
        null
    );

});


/* Test 46 */

test("Capacity released on extension cancellation", () => {

    const { controller: c } = createEnvironment();

    reachActive(c);

    const id = approveExtension(c);

    assert.equal(

        c.getSnapshot().capacityReservation.requestId,

        id

    );

    assert.equal(c.cancelExtension(id), true);

    assert.equal(
        c.getSnapshot().capacityReservation,
        null
    );

});


/* Test 47 */

test("Capacity released on payment expiration", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachActive(c);

    const id = approveExtension(c);

    e.advance(

        e.config.extension.paymentTimeoutSeconds *
        SECOND

    );

    assert.equal(
        c.confirmExtensionPayment(id, "EXT-001"),
        false
    );

    assert.equal(
        c.getSnapshot().extensionState,
        "expired"
    );

    assert.equal(
        c.getSnapshot().capacityReservation,
        null
    );

});


/* Test 48 */

test("Duplicate extension request and payment blocked", () => {

    const { controller: c } = createEnvironment();

    reachActive(c);

    const id = approveExtension(c);

    assert.equal(
        c.requestExtension(30, true),
        false
    );

    assert.equal(
        c.confirmExtensionPayment(id, "PAY-001"),
        false
    );

    assert.equal(
        c.confirmExtensionPayment(id, "EXT-001"),
        true
    );

    assert.equal(
        c.confirmExtensionPayment(id, "EXT-001"),
        false
    );

});


/* ========================================
   گفتگو و ارزیابی
   ======================================== */


/* Test 49 */

test("Messages blocked outside active session", () => {

    const e = createEnvironment();

    const c = e.controller;

    assert.equal(c.sendMessage("Test"), false);

    reachEnded(e);

    assert.equal(c.sendMessage("Test"), false);

    assert.equal(
        c.receiveDemoLawyerMessage("Test"),
        false
    );

});


/* Test 50 */

test("Message validation and sender identity", () => {

    const { controller: c } = createEnvironment();

    reachActive(c);

    for (const value of [

        "",
        " ",
        null,
        123,
        "a".repeat(5001)

    ]) {

        assert.equal(c.sendMessage(value), false);

    }

    assert.equal(c.sendMessage("  پیام آزمایشی  "), true);

    assert.equal(
        c.receiveDemoLawyerMessage("پاسخ آزمایشی"),
        true
    );

    const messages = c.getMessages();

    assert.equal(messages.length, 2);

    assert.equal(messages[0].sender, "customer");

    assert.equal(messages[0].text, "پیام آزمایشی");

    assert.equal(messages[1].sender, "lawyer");

    assert.equal(messages[0].demo, true);

});


/* Test 51 */

test("Conversation message limit", () => {

    const { controller: c } = createEnvironment();

    reachActive(c);

    for (let i = 0; i < 500; i++) {

        assert.equal(
            c.sendMessage("Test " + i),
            true
        );

    }

    assert.equal(c.sendMessage("Extra"), false);

    assert.equal(c.getMessages().length, 500);

});


/* Test 52 */

test("Conversation preserved across extension", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachActive(c);

    c.sendMessage("First message");

    e.advance(

        e.config.initialDurationMinutes * MINUTE

    );

    assert.equal(c.sendMessage("Blocked"), false);

    const id = approveExtension(c);

    c.confirmExtensionPayment(id, "EXT-001");

    assert.equal(c.sendMessage("Second message"), true);

    const messages = c.getMessages();

    assert.equal(messages.length, 2);

    assert.equal(messages[0].text, "First message");

    assert.equal(messages[1].text, "Second message");

    assert.equal(

        messages[0].trackingCode,

        messages[1].trackingCode

    );

});


/* Test 53 */

test("Review validation and duplicate prevention", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachEnded(e);

    for (const rating of [

        0,
        6,
        2.5,
        "5",
        null

    ]) {

        assert.equal(c.submitReview(rating), false);

    }

    assert.equal(

        c.submitReview(5, "a".repeat(1001)),

        false

    );

    assert.equal(
        c.submitReview(5, "آزمایشی"),
        true
    );

    assert.equal(
        c.submitReview(4, "Duplicate"),
        false
    );

});


/* Test 54 */

test("Review can be edited after successful extension", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachEnded(e);

    c.submitReview(4, "Initial review");

    const original = c.getSnapshot().review;

    const id = approveExtension(c);

    c.confirmExtensionPayment(id, "EXT-001");

    assert.equal(c.submitReview(5), false);

    e.advance(15 * MINUTE);

    assert.equal(c.submitReview(5, "Updated"), true);

    const updated = c.getSnapshot().review;

    assert.equal(updated.rating, 5);

    assert.equal(
        updated.createdAt,
        original.createdAt
    );

});


/* ========================================
   کنترل دسترسی و یکپارچگی
   ======================================== */


/* Test 55 */

test("Page access follows consultation state", () => {

    const { controller: c } = createEnvironment();

    assert.equal(c.isPageAllowed("home"), true);

    assert.equal(c.isPageAllowed("room"), false);

    reachActive(c);

    assert.equal(c.isPageAllowed("room"), true);

    assert.equal(c.isPageAllowed("extension"), true);

    assert.equal(c.isPageAllowed("payment"), false);

    assert.equal(c.isPageAllowed("home"), false);

    assert.equal(c.isPageAllowed("__proto__"), false);

    const id = approveExtension(c);

    assert.equal(
        c.isPageAllowed("extension-payment"),
        true
    );

    c.cancelExtension(id);

    assert.equal(
        c.isPageAllowed("extension-payment"),
        false
    );

});


/* Test 56 */

test("Closed consultation cannot reopen", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachEnded(e);

    e.advance(

        e.config.extension.postSessionWindowMinutes *
        MINUTE

    );

    assert.equal(c.getSnapshot().state, "closed");

    assert.equal(c.startSession(), false);

    assert.equal(c.requestExtension(15, true), false);

    assert.equal(c.sendMessage("Blocked"), false);

    assert.equal(c.beginConsultation(), false);

    assert.equal(c.reset(), true);

    assert.equal(c.getSnapshot().state, "idle");

    assert.equal(c.getConsultationArchive().length, 1);

});


/* Test 57 */

test("Snapshots and messages resist external mutation", () => {

    const { controller: c } = createEnvironment();

    reachActive(c);

    c.sendMessage("Original");

    const s = c.getSnapshot();

    s.selectedLawyer.name = "Changed";

    s.invoice.amount = 0;

    s.booking.mode = "changed";

    s.allowedExtensionDurations.length = 0;

    const messages = c.getMessages();

    messages[0].text = "Changed";

    const current = c.getSnapshot();

    assert.equal(
        current.selectedLawyer.name,
        "وکیل آزمایشی"
    );

    assert.equal(current.invoice.amount, 300000);

    assert.equal(current.booking.mode, "immediate");

    assert.ok(current.allowedExtensionDurations.length > 0);

    assert.equal(c.getMessages()[0].text, "Original");

});


/* Test 58 */

test("Subscriber isolation and reentrant operation prevention", () => {

    const { controller: c } = createEnvironment();

    let received = 0;

    let blocked = false;

    const unsubscribe = c.subscribe(snapshot => {

        received++;

        blocked =
            c.selectTopic("Unexpected") === false;

        snapshot.topic = "External mutation";

    });

    const unsubscribeError = c.subscribe(() => {

        throw new Error("Simulated listener error");

    });

    assert.equal(c.beginConsultation(), true);

    assert.equal(received, 1);

    assert.equal(blocked, true);

    assert.equal(c.getSnapshot().topic, "");

    unsubscribe();

    unsubscribeError();

    assert.equal(c.selectTopic("حقوقی"), true);

    assert.equal(received, 1);

});


/* Test 59 */

test("Reset restrictions and new consultation isolation", () => {

    const e = createEnvironment();

    const c = e.controller;

    reachActive(c);

    c.sendMessage("Previous consultation");

    assert.equal(c.reset(), false);

    c.endSession();

    e.advance(

        e.config.extension.postSessionWindowMinutes *
        MINUTE

    );

    assert.equal(c.reset(), true);

    const s = c.getSnapshot();

    assert.equal(s.state, "idle");

    assert.equal(s.topic, "");

    assert.equal(s.selectedLawyer, null);

    assert.equal(s.invoice, null);

    assert.equal(s.trackingCode, "");

    assert.equal(c.getMessages().length, 0);

    reachPayment(c);

    assert.equal(

        c.confirmPayment("TEST-002", "PAY-001"),

        false

    );

    assert.equal(

        c.confirmPayment("TEST-001", "PAY-002"),

        false

    );

    assert.equal(

        c.confirmPayment("TEST-002", "PAY-002"),

        true

    );

});


/* Test 60 */

test("Production mode blocks demo operations", () => {

    const e = createEnvironment();

    const c = e.controller;

    e.setDemoMode(false);

    assert.equal(c.beginConsultation(), false);

    assert.equal(c.isPageAllowed("home"), false);

    e.setDemoMode(true);

    reachPayment(c);

    e.setDemoMode(false);

    assert.equal(

        c.confirmPayment("TEST-001", "PAY-001"),

        false

    );

    e.setDemoMode(true);

    assert.equal(

        c.confirmPayment("TEST-001", "PAY-001"),

        true

    );

    assert.equal(c.startSession(), true);

    const id = approveExtension(c);

    e.setDemoMode(false);

    assert.equal(c.sendMessage("Blocked"), false);

    assert.equal(

        c.receiveDemoLawyerMessage("Blocked"),

        false

    );

    assert.equal(

        c.confirmExtensionPayment(id, "EXT-001"),

        false

    );

    assert.equal(c.endSession(), false);

    assert.equal(c.reset(), false);

    assert.equal(c.getSnapshot().demoMode, false);

    assert.equal(c.getSnapshot().canSendMessage, false);

});


/* ========================================
   گزارش نهایی آزمون‌ها
   ======================================== */

console.log("");

console.log(
    "========================================"
);

console.log(
    "Consultation Controller Tests V1.0"
);

console.log(
    "========================================"
);

console.log("Passed: " + passed);

console.log("Failed: " + failed);

console.log("Total: " + (passed + failed));

console.log(
    "========================================"
);

if (failed === 0 && passed === 60) {

    console.log(
        "CONSULTATION CONTROLLER V1.0 TESTS PASSED"
    );

} else {

    console.error(
        "CONSULTATION CONTROLLER V1.0 TESTS FAILED"
    );

    process.exitCode = 1;

}


// END consultation-controller.test.cjs V1.0
