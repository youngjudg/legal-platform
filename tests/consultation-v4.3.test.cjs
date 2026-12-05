"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function load(extra = []) {
    const context = vm.createContext({ assert, console });
    for (const file of ["config", "data", "consultation-state-v2.2", "consultation-controller-v1.1", ...extra]) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file + ".js"), "utf8"), context);
    }
    return code => vm.runInContext(code, context);
}

const prepare = `
    function book(api, when) {
        assert(api.beginConsultation());
        assert(api.selectTopic("حقوقی و مدنی"));
        assert(api.selectType("متنی"));
        assert(api.selectLawyer(lawyers[0]));
        assert(when ? api.bookReserved(when) : api.bookImmediate(true));
        assert(api.createInvoice(lawyers[0].price));
        assert(api.acceptRules(true));
        assert(api.beginPayment());
    }
`;

test("V1.1 and V2.2 follow altered central durations and enforce payment transitions", () => {
    load()(prepare + `
        let now = 1000000;
        const central = getConsultationConfig();
        const api = createConsultationControllerV11({
            now: () => now, checkSchedule: () => true,
            config: { ...central, initialDurationMinutes: 12, warningBeforeEndMinutes: 2,
                extension: { ...central.extension, allowedDurationsMinutes: [6],
                    paymentTimeoutSeconds: 9, lawyerResponseTimeoutSeconds: 8 } }
        });
        book(api);
        assert(api.failPayment());
        assert(api.retryPayment());
        assert(api.confirmPayment("TEST-1", "TEST-PAY-1"));
        assert(!api.confirmPayment("TEST-1", "TEST-PAY-1"));
        assert(api.startSession());
        assert.equal(api.getSnapshot().remainingSeconds, 720);
        now += 10 * 60000;
        assert(api.tick().warning);
        assert(!api.requestExtension(15, true));
        assert(api.requestExtension(6, false));
        const id = api.getSnapshot().extensionRequest.id;
        assert(api.notifyLawyerAvailable(id));
        assert.equal(api.getSnapshot().extensionRequest.responseDeadline, now + 8000);
        assert(api.approveExtension(id));
        assert.equal(api.getSnapshot().extensionRequest.paymentDeadline, now + 9000);
        now += 9000;
        assert(!api.confirmExtensionPayment(id, "TEST-PAY-2"));
        assert.equal(api.getSnapshot().totalDurationMinutes, 12);
    `);
});

test("calendar rejects overlapping reservations and preflights extension before approval", () => {
    load(["consultation-demo-schedule"])(prepare + `
        const now = 1000000;
        let blocks = [];
        const schedule = createConsultationDemoSchedule(() => blocks);
        const api = createConsultationControllerV11({now: () => now,
            checkBooking: schedule.checkBooking, checkSchedule: schedule.checkExtension});
        book(api);
        assert(api.confirmPayment("TEST-1", "TEST-PAY-1"));
        assert(api.startSession());
        const start = api.getSnapshot().sessionDeadline;
        blocks = [{lawyerId: String(lawyers[0].id), start, end: start + 60000}];
        assert(!api.requestExtension(15, true));
        assert.equal(api.getSnapshot().extensionState, "none");
        const other = createConsultationControllerV11({now: () => now,
            checkBooking: schedule.checkBooking});
        assert(other.beginConsultation() && other.selectTopic("حقوقی و مدنی") &&
            other.selectType("متنی") && other.selectLawyer(lawyers[0]));
        assert(!other.bookReserved(start));
    `);
});

test("Tehran date conversion is independent of host timezone", () => {
    load(["consultation-demo-schedule"])(`
        assert.equal(parseConsultationBookingTime("2026-12-10", "10:00"),
            Date.parse("2026-12-10T06:30:00Z"));
        assert.equal(parseConsultationBookingTime("2026-02-30", "10:00"), null);
    `);
});

test("replay preserves deadlines and payments and omits confidential text", () => {
    load(["consultation-demo-schedule", "consultation-demo-session"])(prepare + `
        let now = 1000000;
        const records = new Map();
        const storage = { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value),
            removeItem: key => records.delete(key) };
        let owner = "demo:1";
        const options = { storage, owner: () => owner, now: () => now, checkSchedule: () => true };
        let api = createConsultationDemoSession(options);
        book(api);
        assert(api.confirmPayment("TEST-1", "TEST-PAY-1"));
        assert(api.startSession());
        assert(api.sendMessage("private text"));
        assert(api.requestExtension(15, true));
        const id = api.getSnapshot().extensionRequest.id;
        assert(api.approveExtension(id));
        assert(api.confirmExtensionPayment(id, "TEST-PAY-2"));
        const deadline = api.getSnapshot().sessionDeadline;
        assert(![...records.values()].join("").includes("private text"));
        now += 30000;
        api = createConsultationDemoSession(options);
        assert.equal(api.getSnapshot().sessionDeadline, deadline);
        assert.equal(api.getSnapshot().totalDurationMinutes, 45);
        assert(!api.confirmExtensionPayment(id, "TEST-PAY-2"));
        owner = "demo:2";
        api = createConsultationDemoSession(options);
        assert.equal(api.getSnapshot().state, "idle");
    `);
});
