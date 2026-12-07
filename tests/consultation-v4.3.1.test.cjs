"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function scenario(code) {
    const context = vm.createContext({ assert });
    for (const name of ["config", "data", "consultation-state-v2.2",
        "consultation-controller-v1.1", "consultation-demo-schedule", "consultation-demo-session"]) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8"), context);
    }
    vm.runInContext(`
        let now = 1000000, elapsed = 0, raw, blocked = false, storageBlocked = false;
        const storage = {
            getItem: () => raw,
            setItem: (key, value) => { if (storageBlocked) throw Error("QuotaExceededError"); raw = value; },
            removeItem: () => { raw = undefined; }
        };
        const options = { storage, owner: () => "guest", now: () => now,
            monotonicNow: () => elapsed, checkBooking: () => !blocked, checkSchedule: () => true };
        const fresh = () => createConsultationDemoSession(options);
        function invoice(api, time, type = "متنی") {
            assert(api.beginConsultation() && api.selectTopic(topics[0]) &&
                api.selectType(type) && api.selectLawyer(lawyers[0]));
            assert(time ? api.bookReserved(time) : api.bookImmediate(true));
            assert(api.createInvoice(getConsultationDemoPrice(lawyers[0], type)));
        }
        function pay(api, suffix) {
            assert(api.acceptRules(true) && api.beginPayment() &&
                api.confirmPayment("TEST-" + suffix, "TEST-PAY-" + suffix));
        }
        function approve(api) {
            assert(api.requestExtension(15, true));
            const id = api.getSnapshot().extensionRequest.id;
            assert(api.approveExtension(id));
            return id;
        }
    ` + code, context);
}

test("127, 128, 129 and 500 effective operations survive restore; ineffective actions consume nothing", () => {
    scenario(`
        let api = fresh();
        invoice(api);
        for (let i = 1; i <= 500; i++) {
            assert(api.acceptRules(i % 2 === 1));
            if ([127, 128, 129, 500].includes(i)) {
                const expected = api.getSnapshot().acceptedRules;
                api = fresh();
                assert.equal(api.getSnapshot().state, "invoice");
                assert.equal(api.getSnapshot().acceptedRules, expected);
            }
        }
        pay(api, "1");
        assert(api.startSession());
        const saved = raw;
        for (let i = 0; i < 250; i++) assert(!api.beginPayment());
        assert.equal(raw, saved);
        api = fresh();
        assert.equal(api.getSnapshot().state, "active");
        storageBlocked = true;
        assert(!api.endSession());
        assert.equal(api.getRecoveryTrust(), "UNCERTAIN");
        assert.equal(api.getRecoveryStatus(), "unavailable");
        assert.equal(raw, saved);
    `);
});

test("continued consultations keep sequences and consumed payment identifiers across resets", () => {
    scenario(`
        let api = fresh();
        for (let n = 1; n <= 3; n++) {
            invoice(api, n === 2 ? now + 60000 : null);
            if (n > 1) {
                assert(api.acceptRules(true) && api.beginPayment());
                assert(!api.confirmPayment("TEST-DUP", "TEST-PAY-1"));
                assert(api.confirmPayment("TEST-" + n, "TEST-PAY-" + n));
            } else pay(api, "1");
            if (n === 2) { now += 60000; assert(api.startReservedSession(true, true)); }
            else assert(api.startSession());
            const id = approve(api);
            assert.equal(id, n);
            api = fresh();
            assert.equal(api.getSnapshot().consultationId, n);
            assert.equal(api.getSnapshot().extensionRequest.id, id);
            assert(api.confirmExtensionPayment(id, "TEST-EXT-" + n));
            assert(!api.confirmExtensionPayment(id, "TEST-EXT-" + n));
            assert(api.endSession());
            now += 3600001;
            assert(api.reset());
            api = fresh();
        }
    `);
});

test("effective clock survives rollback and observes expiry without interval ticks", () => {
    scenario(`
        let api = fresh();
        invoice(api);
        pay(api, "1");
        assert(api.startSession());
        const deadline = api.getSnapshot().sessionDeadline;
        now += 60000; elapsed += 60000;
        const id = approve(api);
        const expiry = api.getSnapshot().extensionRequest.paymentDeadline;
        now -= 120000;
        api = fresh();
        assert.equal(api.getSnapshot().sessionDeadline, deadline);
        assert.equal(api.getSnapshot().extensionRequest.paymentDeadline, expiry);
        elapsed += 300000;
        api.tick();
        assert.equal(api.getSnapshot().extensionState, "expired");
        assert(!api.confirmExtensionPayment(id, "TEST-EXT"));
        now = deadline + 1;
        api = fresh();
        assert.equal(api.getSnapshot().state, "ended");
        now -= 7200000;
        api = fresh();
        assert.equal(api.getSnapshot().state, "ended");
        assert.equal(api.getSnapshot().capacityReservation, null);
    `);
});

test("actual start rechecks the full interval and keeps settled payment when blocked", () => {
    scenario(`
        for (const reserved of [false, true]) {
            const api = fresh();
            blocked = false;
            invoice(api, reserved ? now + 60000 : null);
            pay(api, "1");
            now += 60000;
            blocked = true;
            const start = () => reserved ? api.startReservedSession(true, true) : api.startSession();
            assert(!start());
            assert.equal(api.getSnapshot().state, reserved ? "reserved" : "paid");
            assert.equal(api.getSnapshot().trackingCode, "TEST-1");
            blocked = false;
            assert(start());
            raw = undefined;
        }
    `);
});

test("extension failure is recoverable and both end paths still permit an authorized retry", () => {
    scenario(`
        for (const automatic of [false, true]) {
            let api = fresh();
            invoice(api); pay(api, "1"); assert(api.startSession());
            if (automatic) now = api.getSnapshot().sessionDeadline - 60000;
            const id = approve(api);
            const deadline = api.getSnapshot().extensionRequest.paymentDeadline;
            assert(api.failExtensionPayment(id));
            if (automatic) now += 60000;
            else assert(api.endSession());
            api = fresh();
            assert.equal(api.getSnapshot().state, "ended");
            assert.equal(api.getSnapshot().extensionRequest.paymentDeadline, deadline);
            assert.equal(api.getSnapshot().extensionRequest.paymentStatus, "failed");
            assert.equal(api.getSnapshot().totalDurationMinutes, 30);
            assert(api.confirmExtensionPayment(id, "TEST-EXT"));
            assert(!api.confirmExtensionPayment(id, "TEST-EXT"));
            assert.equal(api.getSnapshot().totalDurationMinutes, 45);
            raw = undefined;
        }
    `);
});

test("new controller path offers all three baseline prices and a stable dated receipt", () => {
    scenario(`
        for (const [type, price] of [["متنی",450000],["صوتی",550000],["تصویری",650000]]) {
            const api = fresh();
            invoice(api, null, type);
            assert.equal(api.getSnapshot().invoice.amount, price);
            pay(api, "1");
            const receipt = fresh().getSnapshot().receipt;
            assert.equal(receipt.paidAt, now);
            assert.equal(receipt.status, "paid");
            raw = undefined;
        }
    `);
});

test("non-coalescible payment transitions replay past the former limit and blocked reads are visible", () => {
    scenario(`
        let api = fresh();
        invoice(api);
        assert(api.acceptRules(true) && api.beginPayment());
        for (let i = 0; i < 300; i++) {
            now += 1;
            assert(api.failPayment());
            assert(api.retryPayment());
        }
        assert(JSON.parse(raw).events.length > 600);
        api = fresh();
        assert.equal(api.getSnapshot().state, "payment");
        assert(api.confirmPayment("TEST-1", "TEST-PAY-1"));
        assert(api.startSession());
        const inaccessible = createConsultationDemoSession({ ...options, storage: null });
        assert.equal(inaccessible.getRecoveryStatus(), "unavailable");
        assert(!inaccessible.beginConsultation());
        assert.equal(inaccessible.getSnapshot().state, "idle");
    `);
});

test("failed payment checkpoint writes cannot restore a payable stale state", () => {
    scenario(`
        const write = storage.setItem;
        let allowOnlyMarker = false;
        storage.setItem = (key, value) => {
            if (allowOnlyMarker && JSON.parse(value).temporal.phase !== "pending") throw Error("QuotaExceededError");
            write(key, value);
        };
        let api = fresh();
        invoice(api);
        assert(api.acceptRules(true) && api.beginPayment());
        raw = JSON.stringify(JSON.parse(raw), null, 2);
        api = fresh();
        storageBlocked = true;
        assert(!api.confirmPayment("TEST-1", "TEST-PAY-1"));
        assert.equal(api.getSnapshot().state, "payment");
        assert.equal(api.getRecoveryStatus(), "unavailable");
        storageBlocked = false;
        allowOnlyMarker = true;
        api = fresh();
        assert(!api.confirmPayment("TEST-1", "TEST-PAY-1"));
        assert.equal(api.getRecoveryStatus(), "unavailable");
        assert.equal(JSON.parse(raw).dirty, 1);
        api = fresh();
        assert.equal(api.getSnapshot().state, "payment");
        assert.equal(api.getRecoveryTrust(), "UNCERTAIN");
        assert.equal(api.getRecoveryStatus(), "unavailable");
        assert(!api.confirmPayment("TEST-1", "TEST-PAY-1"));
    `);
});

test("failed first write neither starts a consultation nor initializes a payable record", () => {
    scenario(`
        const api = fresh();
        storageBlocked = true;
        assert(!api.beginConsultation());
        assert.equal(api.getRecoveryTrust(), "UNCERTAIN");
        assert.equal(api.getSnapshot().state, "idle");
        assert.equal(raw, undefined);
        assert(!api.confirmPayment("TEST-FIRST", "TEST-PAY-FIRST"));
    `);
});

test("extension payment failure at either checkpoint preserves the original receipt and deadline", () => {
    for (const phase of ["before", "after"]) {
        scenario(`
            let api = fresh();
            invoice(api);
            pay(api, "1");
            assert(api.startSession());
            approve(api);
            const before = api.getSnapshot();
            const extension = before.extensionRequest.id;
            const write = storage.setItem;
            storage.setItem = (key, value) => {
                const pending = JSON.parse(value).temporal.phase === "pending";
                if (pending === ${phase === "before"}) throw Error("synthetic quota");
                write(key, value);
            };
            assert(!api.confirmExtensionPayment(extension, "TEST-EXT"));
            assert.equal(api.getRecoveryTrust(), "UNCERTAIN");
            assert.equal(api.getSnapshot().sessionDeadline, before.sessionDeadline);
            assert.equal(api.getSnapshot().trackingCode, before.trackingCode);
            storage.setItem = write;
            api = fresh();
            assert.equal(api.getSnapshot().trackingCode, before.trackingCode);
            assert.equal(api.getSnapshot().sessionDeadline, before.sessionDeadline);
            ${phase === "after" ? `
                assert.equal(api.getRecoveryTrust(), "UNCERTAIN");
                assert(!api.confirmExtensionPayment(extension, "TEST-EXT"));
            ` : ""}
        `);
    }
});

test("browser-style recovery closes stale receipts and capacity after total write failure", () => {
    for (const reserved of [false, true]) {
        scenario(`
            const open = () => {
                const session = createConsultationDemoSession({...options, stageStartup:true});
                session.completeStartup({
                    fence: value => storage.setItem("", value),
                    flush() {}
                });
                return session;
            };
            let api = open();
            invoice(api, ${reserved} ? now + 60000 : null);
            pay(api, "RECOVERY");
            if (${reserved}) now += 60000;
            assert(${reserved} ? api.startReservedSession(true,true) : api.startSession());
            approve(api);
            const before = api.getSnapshot();
            assert(before.capacityReservation);
            assert(api.checkpoint());
            const stored = raw;
            const wall = now;
            now = before.extensionRequest.paymentDeadline + 1;
            storageBlocked = true;
            api = open();
            assert.equal(raw, stored);
            storageBlocked = false;
            now = wall + 1;
            api = open();
            assert.equal(api.getRecoveryTrust(), "UNCERTAIN");
            const after = api.getSnapshot();
            assert.equal(after.trackingCode, before.trackingCode);
            assert.equal(JSON.stringify(after.reservation), JSON.stringify(before.reservation));
            assert.equal(after.activeSession, false);
            assert.equal(after.capacityReservation, null);
            assert(!api.beginConsultation());
            assert(!api.confirmExtensionPayment(before.extensionRequest.id, "TEST-RETRY"));
            assert.equal(raw, stored);
        `);
    }
});

test("rollback reader preserves an unfamiliar checkpoint without opening another transaction", () => {
    scenario(`
        const api = fresh();
        invoice(api);
        pay(api, "ORIGINAL");
        const saved = raw;
        const rollback = createConsultationDemoSession({...options, readOnly:true});
        assert.equal(rollback.getSnapshot().trackingCode, "TEST-ORIGINAL");
        assert(!rollback.startSession());
        assert(!rollback.reset());
        assert(!rollback.confirmPayment("TEST-SECOND", "TEST-PAY-SECOND"));
        assert.equal(raw, saved);
        const unknown = JSON.parse(raw);
        unknown.version = 100;
        raw = JSON.stringify(unknown);
        const opaque = raw;
        const incompatible = createConsultationDemoSession({...options, readOnly:true});
        assert(!incompatible.beginConsultation());
        assert.equal(raw, opaque);
    `);
});
