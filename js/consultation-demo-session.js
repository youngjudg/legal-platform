"use strict";

// Version 1.2
const CONSULTATION_DEMO_STORAGE_KEY = "legal_platform_demo_consultation_v43";

function createConsultationDemoSession(options) {
    const { storage, owner } = options;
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
    let recoveryTrust = options.stageStartup || options.readOnly ? "UNVERIFIED" : "VERIFIED";
    let recoveryFrozen;

    function freezeRecovery() {
        if (recoveryTrust === "UNCERTAIN") return;
        recoveryStatus = "unavailable";
        recoveryTrust = "UNCERTAIN";
        options.onRecoveryFailure?.();
    }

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
            freezeRecovery();
            return;
        }
        if (!raw) return;

        try {
            if (raw.length > maxRecordLength) throw new Error("Oversized demo record");
            const saved = JSON.parse(raw);
            if (saved && Number.isSafeInteger(saved.version) && saved.version !== version) {
                freezeRecovery();
                return;
            }
            if (saved?.version !== version || saved.owner !== boundOwner || saved.fingerprint !== fingerprint ||
                !integer(saved.watermark) || !Array.isArray(saved.events)) {
                throw new Error("Invalid demo record");
            }

            if (saved.dirty === 1 && !saved.temporal) {
                freezeRecovery();
                if (!options.stageStartup && !options.readOnly) return;
            }
            if (saved.temporal ? saved.dirty !== 1 ||
                !["open", "closed", "pending"].includes(saved.temporal.phase) ||
                !integer(saved.temporal.wall) : ![0, 1].includes(saved.dirty)) {
                throw new Error("Invalid demo record marker");
            }
            if (saved.temporal && saved.temporal.phase !== "closed") freezeRecovery();
            if (options.stageStartup || options.readOnly) freezeRecovery();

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
            lastSavedRecord = raw;
            if (recoveryTrust === "UNCERTAIN") {
                actionTime = saved.watermark;
                recoveryFrozen = readOnlySnapshot();
            }
            effectiveTime = Math.max(effectiveTime, saved.watermark);
            lastMonotonic = monotonic();
        } catch {
            controller = setup();
            events = [];
            if (options.readOnly) freezeRecovery();
            else clear();
        } finally {
            actionTime = null;
        }
    }

    function readOnlySnapshot(snapshot = controller.getSnapshot()) {
        return {
            ...snapshot,
            state: snapshot.activeSession ? "ended" : snapshot.state,
            recordedState: snapshot.state,
            capacityReservation: null,
            activeSession: false,
            canRequestExtension: false,
            pendingExtension: false
        };
    }

    function persist(time, phase = options.stageStartup ? "open" : "closed") {
        let previousTime = 0;
        const encoded = events.map(event => {
            const tuple = [commands.indexOf(event.name), event.args.length ? event.args : 0,
                event.time - previousTime];
            previousTime = event.time;
            if (!event.accepted) tuple.push(0);
            return tuple;
        });
        try {
            // The browser keeps the deployed v2 wire format until old writers can be excluded.
            const legacy = options.stageStartup;
            const raw = JSON.stringify({ version, dirty: legacy && phase !== "pending" ? 0 : 1,
                owner: boundOwner, fingerprint, watermark: time, events: encoded,
                ...(legacy ? {} : { temporal: { phase, wall: wallClock() } }) });
            if (raw.length > maxRecordLength) throw new Error("Demo recovery capacity exceeded");
            storage.setItem(CONSULTATION_DEMO_STORAGE_KEY, raw);
            lastSavedTime = time;
            lastSavedRecord = raw;
            recoveryStatus = "available";
            return true;
        } catch {
            freezeRecovery();
            return false;
        }
    }

    function completeStartup(commit) {
        if (recoveryTrust === "UNCERTAIN") return false;
        try {
            commit.flush();
            recoveryTrust = "VERIFIED";
            return true;
        } catch {
            freezeRecovery();
            return false;
        }
    }

    function checkpoint() {
        if (recoveryTrust !== "VERIFIED" || !events.length || owner() !== boundOwner) return false;
        return persist(readTime(), "closed");
    }

    function durableState() {
        const { snapshotAt, remainingSeconds, elapsedSeconds, warning, controllerRevision, revision,
            ...state } = controller.getSnapshot();
        return JSON.stringify(state);
    }

    controller = setup();
    restore();
    if (options.readOnly) freezeRecovery();
    if (typeof window !== "undefined" && !options.stageStartup) freezeRecovery();

    function record(name, args, reviewText) {
        if (owner() !== boundOwner) {
            readStatus(controller.getSnapshot);
            return false;
        }
        if (recoveryTrust !== "VERIFIED" || !validArgs(name, args)) return false;
        actionTime = readTime();
        try {
            const before = durableState();
            const previous = controller.getSnapshot();
            if (!persist(actionTime, "pending")) return false;
            let accepted;
            try {
                accepted = invoke(name, args, reviewText);
            } catch (error) {
                freezeRecovery();
                throw error;
            }
            if (before !== durableState()) {
                const event = { name, args, time: actionTime, accepted };
                // Invoicing has no timer-based state transitions. Only the last
                // contiguous setting of the rules checkbox affects the workflow.
                if (name === "acceptRules" && events.at(-1)?.name === name) events.pop();
                events.push(event);
            }
            const saved = persist(actionTime);
            if (!saved) recoveryFrozen = readOnlySnapshot(previous);
            return saved && accepted;
        } finally {
            actionTime = null;
        }
    }

    function readStatus(read) {
        if (owner() !== boundOwner) {
            clear();
            freezeRecovery();
            controller = setup();
            recoveryFrozen = readOnlySnapshot();
            return recoveryFrozen;
        }
        if (recoveryTrust === "UNCERTAIN") return recoveryFrozen ??= readOnlySnapshot();
        actionTime = readTime();
        try {
            if (events.length && lastSavedTime !== actionTime && !persist(actionTime)) {
                return recoveryFrozen ??= readOnlySnapshot();
            }
            return read();
        } finally {
            actionTime = null;
        }
    }

    const tick = () => readStatus(controller.tick);
    const getSnapshot = () => actionTime === null ? readStatus(controller.getSnapshot) : controller.getSnapshot();
    const facade = { ...controller, tick, getSnapshot, completeStartup, checkpoint,
        getRecoveryStatus: () => recoveryStatus, getRecoveryTrust: () => recoveryTrust };
    for (const name of ["sendMessage", "receiveDemoLawyerMessage"]) {
        facade[name] = (...args) => recoveryTrust === "VERIFIED" && owner() === boundOwner &&
            controller[name](...args);
    }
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
