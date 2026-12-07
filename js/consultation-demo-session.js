"use strict";

// Version 1.2
const CONSULTATION_DEMO_STORAGE_KEY = "legal_platform_demo_consultation_v43";

function createConsultationDemoSession(options) {
    const { storage, owner, receiptOnly = false } = options;
    if (!receiptOnly && typeof document !== "undefined" &&
        document.documentElement.hasAttribute("data-consultation-contained")) return null;
    const wallClock = options.now || Date.now;
    const monotonic = options.monotonicNow ||
        (options.now ? () => 0 : () => performance.now());
    const version = 2;
    const maxRecordLength = 1024 * 1024;
    const boundOwner = owner();
    const fingerprint = JSON.stringify([consultationTimeZone(), options.config || getConsultationConfig()]);
    let effectiveTime = wallClock();
    let lastMonotonic = monotonic();
    let actionTime = null;
    let controller;
    let events = [];
    let lastSavedTime = null;
    let lastSavedRecord = null;
    let recoveryStatus = "available";

    function readTime() {
        const current = monotonic();
        effectiveTime = Math.max(wallClock(), effectiveTime + Math.max(0, current - lastMonotonic));
        lastMonotonic = current;
        return Math.floor(effectiveTime);
    }

    const setup = () => createConsultationControllerV11({ ...options, now: () => actionTime ?? readTime() });
    const demoId = value => typeof value === "string" && /^TEST-[A-Z0-9-]{1,80}$/i.test(value);
    const integer = value => Number.isSafeInteger(value) && value >= 0;
    const flag = value => typeof value === "boolean";
    const none = [];
    // The index is the versioned opcode. Append only, or bump the format version.
    const rules = {
        beginConsultation: none, selectTopic: [value => topics.includes(value)],
        selectType: [value => ["متنی", "صوتی", "تصویری"].includes(value)],
        selectLawyer: [value => lawyers.some(lawyer => lawyer.id === value)],
        changeLawyer: none, bookImmediate: [flag], bookReserved: [integer],
        createInvoice: [integer], returnToBooking: none, acceptRules: [flag],
        beginPayment: none, confirmPayment: [demoId, demoId], failPayment: none,
        retryPayment: none, returnToInvoice: none, cancelConsultation: none,
        startSession: none, startReservedSession: [flag, flag], endSession: none,
        requestExtension: [integer, flag], notifyLawyerAvailable: [integer],
        approveExtension: [integer], rejectExtension: [integer], cancelExtension: [integer],
        confirmExtensionPayment: [integer, demoId], submitReview: [integer], reset: none,
        failExtensionPayment: [integer]
    };
    const commands = Object.keys(rules);

    function clear() {
        try {
            storage.removeItem(CONSULTATION_DEMO_STORAGE_KEY);
        } catch {
            recoveryStatus = "unavailable";
        }
    }

    function validArgs(name, args) {
        if (!Object.hasOwn(rules, name) || !Array.isArray(args)) return false;
        const validators = rules[name];
        return args.length === validators.length && validators.every((check, index) => check(args[index]));
    }

    function invoke(name, args, reviewText = "") {
        if (name === "selectLawyer") return controller.selectLawyer(lawyers.find(lawyer => lawyer.id === args[0]));
        if (name === "submitReview") return controller.submitReview(args[0], reviewText);
        if (name === "createInvoice") {
            const state = controller.getSnapshot();
            const lawyer = lawyers.find(item => String(item.id) === state.selectedLawyer?.id);
            if (getConsultationDemoPrice(lawyer, state.consultationType) !== args[0]) return false;
        }
        return controller[name](...args);
    }

    function restore() {
        let raw;
        try {
            raw = storage.getItem(CONSULTATION_DEMO_STORAGE_KEY);
        } catch {
            recoveryStatus = "unavailable";
            return;
        }
        if (!raw) return;

        try {
            if (raw.length > maxRecordLength) throw new Error("Oversized demo record");
            const saved = JSON.parse(raw);
            if (saved?.version !== version || saved.owner !== boundOwner || saved.fingerprint !== fingerprint ||
                !integer(saved.watermark) || !Array.isArray(saved.events)) {
                throw new Error("Invalid demo record");
            }

            if (saved.dirty === 1) {
                recoveryStatus = "unavailable";
                return;
            }
            if (saved.dirty !== 0) throw new Error("Invalid demo record marker");

            let time = 0;
            for (const event of saved.events) {
                if (!Array.isArray(event) || event.length < 3 || event.length > 4) {
                    throw new Error("Invalid demo event");
                }
                const [opcode, payload, delta, rejected] = event;
                const name = commands[opcode];
                const args = payload === 0 ? [] : payload;
                if (!integer(opcode) || !validArgs(name, args) || !integer(delta) ||
                    !integer(time + delta) || time + delta > saved.watermark ||
                    (event.length === 4 && rejected !== 0)) throw new Error("Invalid demo command");
                time += delta;
                actionTime = time;
                if (invoke(name, args) !== (event.length === 3)) throw new Error("Inconsistent demo command");
                events.push({ name, args, time, accepted: event.length === 3 });
            }
            lastSavedTime = saved.watermark;
            lastSavedRecord = JSON.stringify({
                version, dirty: 0, owner: boundOwner, fingerprint,
                watermark: saved.watermark, events: saved.events
            });
            effectiveTime = Math.max(effectiveTime, saved.watermark);
            lastMonotonic = monotonic();
        } catch {
            controller = setup();
            events = [];
            if (!receiptOnly) clear();
        } finally {
            actionTime = null;
        }
    }

    function persist(time) {
        let previousTime = 0;
        const encoded = events.map(event => {
            const tuple = [commands.indexOf(event.name), event.args.length ? event.args : 0,
                event.time - previousTime];
            previousTime = event.time;
            if (!event.accepted) tuple.push(0);
            return tuple;
        });
        try {
            const raw = JSON.stringify({ version, dirty: 0, owner: boundOwner, fingerprint, watermark: time, events: encoded });
            if (raw.length > maxRecordLength) throw new Error("Demo recovery capacity exceeded");
            storage.setItem(CONSULTATION_DEMO_STORAGE_KEY, raw);
            lastSavedTime = time;
            lastSavedRecord = raw;
            recoveryStatus = "available";
        } catch {
            // setItem is atomic. Keep the last valid record and warn that it is stale.
            recoveryStatus = "unavailable";
        }
    }

    function markPaymentInProgress() {
        if (!lastSavedRecord) return true;
        try {
            // Reserve no additional bytes. A failed final write must not leave
            // a payable, stale checkpoint that can be replayed as current.
            storage.setItem(CONSULTATION_DEMO_STORAGE_KEY, lastSavedRecord.replace('"dirty":0', '"dirty":1'));
            return true;
        } catch {
            recoveryStatus = "unavailable";
            return false;
        }
    }

    function durableState() {
        const { snapshotAt, remainingSeconds, elapsedSeconds, warning, controllerRevision, revision,
            ...state } = controller.getSnapshot();
        return JSON.stringify(state);
    }

    controller = setup();
    restore();
    if (receiptOnly) {
        if (!lastSavedRecord) return null;
        actionTime = lastSavedTime;
        const { receipt, reservation, trackingCode, consultationId, invoice } = controller.getSnapshot();
        return receipt && trackingCode ? { receipt, reservation, trackingCode, consultationId, amount: invoice?.amount } : null;
    }

    function record(name, args, reviewText) {
        if (owner() !== boundOwner) {
            clear();
            return false;
        }
        if (!validArgs(name, args)) return false;
        actionTime = readTime();
        try {
            const before = durableState();
            const payment = name === "confirmPayment" || name === "confirmExtensionPayment";
            if (payment && !markPaymentInProgress()) return false;
            const accepted = invoke(name, args, reviewText);
            if (before !== durableState()) {
                const event = { name, args, time: actionTime, accepted };
                // Invoicing has no timer-based state transitions. Only the last
                // contiguous setting of the rules checkbox affects the workflow.
                if (name === "acceptRules" && events.at(-1)?.name === name) events.pop();
                events.push(event);
                persist(actionTime);
            } else if (events.length && (payment || lastSavedTime !== actionTime)) {
                persist(actionTime);
            }
            return accepted;
        } finally {
            actionTime = null;
        }
    }

    function readStatus(read) {
        if (owner() !== boundOwner) {
            clear();
            return controller.getSnapshot();
        }
        actionTime = readTime();
        try {
            if (events.length && lastSavedTime !== actionTime) persist(actionTime);
            return read();
        } finally {
            actionTime = null;
        }
    }

    const tick = () => readStatus(controller.tick);
    const getSnapshot = () => actionTime === null ? readStatus(controller.getSnapshot) : controller.getSnapshot();
    const facade = { ...controller, tick, getSnapshot, getRecoveryStatus: () => recoveryStatus };
    for (const name of commands) {
        facade[name] = (...args) => {
            if (name === "selectLawyer") args = [args[0]?.id];
            if (name === "submitReview") return record(name, [args[0]], args[1]);
            return record(name, args);
        };
    }

    tick();
    return Object.freeze(facade);
}

// END consultation-demo-session.js V1.2

// The contained page uses a disposable, unexposed replay engine with read-only storage.
const readContainedConsultationReceipt = (() => {
    let cached;
    return function readReceipt() {
        try {
            const session = JSON.parse(sessionStorage.getItem(SESSION_KEY));
            const customer = JSON.parse(sessionStorage.getItem(CUSTOMER_KEY));
            if (session?.demo !== true || session.role !== "customer" || !customer ||
                typeof session.customerId !== "string" || session.customerId !== customer.id ||
                customer.phone !== "09000000000" ||
                !Number.isFinite(session.expiresAt) || Date.now() >= session.expiresAt) {
                cached = undefined;
                return null;
            }
            const owner = typeof session.consultationScope === "string" ? session.consultationScope
                : "legacy-" + session.loginAt;
            const raw = sessionStorage.getItem(CONSULTATION_DEMO_STORAGE_KEY);
            const fingerprint = JSON.stringify([consultationTimeZone(), getConsultationConfig()]);
            if (cached?.owner === owner && cached.customerId === customer.id &&
                cached.raw === raw && cached.fingerprint === fingerprint) return cached.receipt;
            const schedule = createConsultationDemoSchedule(getConsultationDemoBlocks);
            const receipt = createConsultationDemoSession({
                storage: { getItem: () => raw },
                owner: () => owner,
                receiptOnly: true,
                checkBooking: schedule.checkBooking,
                checkSchedule: schedule.checkExtension
            });
            cached = {owner, customerId: customer.id, raw, fingerprint, receipt};
            return receipt;
        } catch {
            cached = undefined;
            return null;
        }
    };
})();
