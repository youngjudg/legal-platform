"use strict";

// Version 1.0
const CONSULTATION_DEMO_STORAGE_KEY = "legal_platform_demo_consultation_v43";

function createConsultationDemoSession(options) {
    const { storage, owner } = options;
    const clock = options.now || Date.now;
    const version = 1;
    const limit = 128;
    const boundOwner = owner();
    const fingerprint = JSON.stringify([consultationTimeZone(), options.config || getConsultationConfig()]);
    let actionTime = null;
    let controller;
    let events = [];
    let writing = true;

    const setup = () => createConsultationControllerV11({ ...options, now: () => actionTime ?? clock() });
    const demoId = value => typeof value === "string" && /^TEST-[A-Z0-9-]{1,80}$/i.test(value);
    const integer = value => Number.isSafeInteger(value) && value >= 0;
    const flag = value => typeof value === "boolean";
    const none = [];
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
        confirmExtensionPayment: [integer, demoId], submitReview: [integer], reset: none
    };

    function clear() {
        try {
            storage.removeItem(CONSULTATION_DEMO_STORAGE_KEY);
        } catch {
            // The demonstration remains usable with storage blocked.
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
        try {
            const raw = storage.getItem(CONSULTATION_DEMO_STORAGE_KEY);
            if (!raw) return;
            if (raw.length > 32768) throw new Error("Oversized demo record");
            const saved = JSON.parse(raw);
            if (saved?.version !== version || saved.owner !== boundOwner || saved.fingerprint !== fingerprint ||
                !Array.isArray(saved.events) || saved.events.length > limit) {
                throw new Error("Invalid demo record");
            }

            const currentTime = clock();
            let previousTime = 0;
            for (const event of saved.events) {
                if (!Array.isArray(event) || event.length !== 4) throw new Error("Invalid demo event");
                const [name, args, time, accepted] = event;
                if (!validArgs(name, args) || !integer(time) || time < previousTime ||
                    time > currentTime || !flag(accepted)) throw new Error("Invalid demo command");
                actionTime = time;
                if (invoke(name, args) !== accepted) throw new Error("Inconsistent demo command");
                previousTime = time;
            }
            events = saved.events;
        } catch {
            controller = setup();
            events = [];
            clear();
        } finally {
            actionTime = null;
        }
    }

    controller = setup();
    restore();
    controller.tick();

    function record(name, args, reviewText) {
        if (owner() !== boundOwner) {
            clear();
            return false;
        }
        if (!validArgs(name, args)) return false;
        actionTime = clock();
        try {
            const accepted = invoke(name, args, reviewText);
            if (name === "reset" && accepted) {
                events = [];
                writing = true;
                clear();
            } else if (writing && events.length < limit) {
                events.push([name, args, actionTime, accepted]);
                try {
                    storage.setItem(CONSULTATION_DEMO_STORAGE_KEY, JSON.stringify({
                        version, owner: boundOwner, fingerprint, events
                    }));
                } catch {
                    clear();
                }
            } else {
                writing = false;
                clear();
            }
            return accepted;
        } finally {
            actionTime = null;
        }
    }

    const facade = { ...controller };
    for (const name of Object.keys(rules)) {
        facade[name] = (...args) => {
            if (name === "selectLawyer") args = [args[0]?.id];
            if (name === "submitReview") return record(name, [args[0]], args[1]);
            return record(name, args);
        };
    }
    return Object.freeze(facade);
}

// END consultation-demo-session.js V1.0
