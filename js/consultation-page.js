"use strict";

// Version 1.3
const consultationStartup = window.consultationStartup;
let initialConsultationOwner;
let consultationPage;

function consultationReady() {
    return consultationStartup?.ready() === true && consultationPage?.getRecoveryTrust() === "VERIFIED";
}

const consultationOwner = () => {
    const session = getSession();
    if (!session || !isLoggedIn()) return "guest";
    return typeof session.consultationScope === "string" ? session.consultationScope : "legacy-" + session.loginAt;
};
// Defer writes made by replay and snapshot reads until startup has succeeded.
function stageConsultationStorage() {
    let storage;
    try {
        storage = sessionStorage;
    } catch {
        return { storage: null, flush() {} };
    }
    const pending = new Map();
    let committed = false;
    return {
        storage: {
            getItem(key) {
                return pending.has(key) ? pending.get(key) : storage.getItem(key);
            },
            setItem(key, value) {
                if (committed) storage.setItem(key, value);
                else pending.set(key, value);
            },
            removeItem(key) {
                if (committed) storage.removeItem(key);
                else pending.set(key, null);
            }
        },
        fence(value) {
            storage.setItem(CONSULTATION_DEMO_STORAGE_KEY, value);
        },
        flush: function commit() {
            committed = true;
            try {
                for (const [key, value] of pending) {
                    if (value === null) storage.removeItem(key);
                    else storage.setItem(key, value);
                }
            } finally {
                pending.clear();
            }
        }
    };
}

const consultationElement = id => document.getElementById(id);
let consultationTimer = null;
let renderedMessages = "";
let selectedConsultationRating = 0;
let previousConsultationState;
let renderedConsultationId;

function consultationNotice(message) {
    consultationElement("consultationNotice").textContent = message;
}

function defaultConsultationSection(state) {
    if (state.extensionState === "awaiting_payment") return "extension-payment";
    if (state.pendingExtension) return "extension";
    switch (state.state) {
        case "selecting": return state.consultationType ? "lawyers" : state.topic ? "types" : "topics";
        case "booking": return "booking";
        case "invoice": return "invoice";
        case "payment": return "payment";
        case "payment_failed": return "failed";
        case "paid":
        case "reserved": return "receipt";
        case "active": return "room";
        case "ended":
        case "closed": return state.reviewState === "submitted" ? "completed" : "review";
        default: return "home";
    }
}

function navigateConsultation(section) {
    if (!consultationReady()) return false;
    return showConsultationSection(section);
}

function showConsultationSection(section) {
    if (!consultationPage) return false;
    let state = consultationPage.getSnapshot();
    if (section === "topics" && ["idle", "cancelled", "closed"].includes(state.state)) {
        if (state.state !== "idle" && !consultationPage.reset()) return false;
        if (!consultationPage.beginConsultation()) return false;
    }
    if (section === "booking" && state.state === "invoice" && !consultationPage.returnToBooking()) {
        return false;
    }
    if (section === "lawyers" && state.state === "booking" && !consultationPage.changeLawyer()) {
        return false;
    }
    if (section === "payment" && state.state !== "payment") {
        const accepted = state.state === "payment_failed"
            ? consultationPage.retryPayment() : consultationPage.beginPayment();
        if (!accepted) return false;
    }
    if (section === "invoice" && ["payment", "payment_failed"].includes(state.state) &&
        !consultationPage.returnToInvoice()) return false;

    state = consultationPage.getSnapshot();
    if (!consultationPage.isPageAllowed(section) ||
        (section === "types" && !state.topic) ||
        (["lawyers", "profile"].includes(section) && !state.consultationType) ||
        (section === "completed" && state.reviewState !== "submitted") ||
        (section === "extension" && !state.canRequestExtension && !state.pendingExtension)) return false;

    if (section === "lawyers") renderLawyers();
    if (section === "booking") {
        const date = consultationElement("bookingDate");
        date.min = consultationDateKey(state.snapshotAt);
        if (!date.value || date.value < date.min) date.value = date.min;
    }
    consultationNotice("");
    return showPage(section);
}

function selectTopic(value) {
    if (!consultationReady()) return false;
    if (!topics.includes(value)) return false;
    if (consultationPage.getSnapshot().state === "idle" && !consultationPage.beginConsultation()) return false;
    return consultationPage.selectTopic(value) && navigateConsultation("types");
}

function selectType(value) {
    if (!consultationReady()) return false;
    return consultationPage.selectType(value) && navigateConsultation("lawyers");
}

function chooseLawyer(id) {
    if (!consultationReady()) return false;
    const lawyer = lawyers.find(item => item.id === id);
    const { topic } = consultationPage.getSnapshot();
    if (!lawyer?.specialties.includes(topic) || !consultationPage.selectLawyer(lawyer)) return false;
    renderConsultation(consultationPage.getSnapshot());
    return navigateConsultation("booking");
}

function makeConsultationInvoice(accepted) {
    if (!consultationReady()) return false;
    if (!accepted) {
        consultationNotice("زمان درخواستی معتبر نیست یا با تقویم آزمایشی وکیل تداخل دارد.");
        return false;
    }
    const selected = consultationPage.getSnapshot().selectedLawyer;
    return consultationPage.createInvoice(getPrice(lawyers.find(item => String(item.id) === selected.id))) &&
        navigateConsultation("invoice");
}

function instantBooking() {
    if (!consultationReady()) return false;
    const selected = consultationPage.getSnapshot().selectedLawyer;
    const lawyer = lawyers.find(item => String(item.id) === selected?.id);
    return makeConsultationInvoice(consultationPage.bookImmediate(lawyer?.status === "online"));
}

function reserveBooking() {
    if (!consultationReady()) return false;
    const timestamp = parseConsultationBookingTime(
        consultationElement("bookingDate").value, consultationElement("bookingTime").value);
    return makeConsultationInvoice(timestamp !== null && consultationPage.bookReserved(timestamp));
}

function updatePayment() {
    if (!consultationReady()) return false;
    consultationPage.acceptRules(consultationElement("acceptRules").checked);
    renderConsultation(consultationPage.getSnapshot());
}

const newDemoConsultationId = () => "TEST-" + crypto.randomUUID();

function paymentSuccess() {
    if (!consultationReady()) return false;
    if (consultationPage.confirmPayment(newDemoConsultationId(), newDemoConsultationId())) {
        navigateConsultation("receipt");
    } else {
        consultationNotice("پرداخت آزمایشی پذیرفته نشد.");
    }
}

function paymentFailure() {
    if (!consultationReady()) return false;
    if (consultationPage.failPayment()) navigateConsultation("failed");
}

function cancelRequest() {
    if (!consultationReady()) return false;
    if (!confirm("آیا از لغو درخواست اطمینان دارید؟")) return;
    if (consultationPage.cancelConsultation()) navigateConsultation("home");
}

function enterRoom() {
    if (!consultationReady()) return false;
    const state = consultationPage.getSnapshot();
    const ready = state.state === "reserved" ? consultationPage.startReservedSession(true, true) :
        consultationPage.startSession();
    if (ready || state.activeSession) {
        navigateConsultation("room");
    } else if (["paid", "reserved"].includes(state.state)) {
        consultationNotice("شروع جلسه در این زمان ممکن نیست یا با تقویم آزمایشی وکیل تداخل دارد. وضعیت پرداخت حفظ شده است.");
    }
}

function sendMessage() {
    if (!consultationReady()) return false;
    const input = consultationElement("messageInput");
    if (consultationPage.sendMessage(input.value)) {
        input.value = "";
        consultationPage.receiveDemoLawyerMessage("پاسخ خودکار آزمایشی: پیام شما ثبت شد.");
    }
}

function sendAttachment() {
    if (!consultationReady()) return false;
    const input = consultationElement("attachment");
    const file = input.files[0];
    input.value = "";
    if (!file || !consultationPage.getSnapshot().canSendMessage) return;
    if (!file.type.startsWith("image/") && file.type !== "application/pdf" &&
        !file.name.toLowerCase().endsWith(".pdf")) {
        consultationNotice("فقط تصویر یا فایل PDF آزمایشی انتخاب کنید.");
        return;
    }
    if (file.size > 10 * 1024 * 1024) {
        consultationNotice("حداکثر حجم فایل آزمایشی ۱۰ مگابایت است.");
        return;
    }
    consultationPage.sendMessage("📎 فایل انتخاب‌شده: " + file.name);
    consultationPage.receiveDemoLawyerMessage("فقط نام فایل نمایش داده شد. فایل به سرور ارسال نشده است.");
}

function testCall(type) {
    if (!consultationReady()) return false;
    if (consultationPage.getSnapshot().activeSession) {
        alert("تماس " + type + " آزمایشی است و ارتباط واقعی برقرار نمی‌شود.");
    }
}

function finishConsultation() {
    if (!consultationReady()) return false;
    if (confirm("آیا می‌خواهید مشاوره پایان یابد؟") && consultationPage.endSession()) {
        navigateConsultation("review");
    }
}

function extendTime(minutes) {
    if (!consultationReady()) return false;
    // The local demonstration simulates the lawyer side through explicit controls.
    if (!consultationPage.requestExtension(minutes, false)) {
        consultationNotice("تمدید در این زمان ممکن نیست یا با تقویم آزمایشی تداخل دارد.");
    }
}

function respondToExtension(action) {
    if (!consultationReady()) return false;
    const id = consultationPage.getSnapshot().extensionRequest?.id;
    const accepted = id !== undefined && consultationPage[action](id);
    if (accepted && action === "approveExtension") navigateConsultation("extension-payment");
    if (accepted && ["cancelExtension", "rejectExtension"].includes(action)) navigateConsultation("room");
    if (!accepted) consultationNotice("درخواست تمدید قابل پردازش نیست.");
}

function approveDemoExtension() {
    if (!consultationReady()) return false;
    const state = consultationPage.getSnapshot();
    if (state.extensionState === "waiting_for_lawyer") respondToExtension("notifyLawyerAvailable");
    respondToExtension("approveExtension");
}

function failDemoExtensionPayment() {
    if (!consultationReady()) return false;
    const id = consultationPage.getSnapshot().extensionRequest?.id;
    if (id !== undefined) consultationPage.failExtensionPayment(id);
}

function payForExtension() {
    if (!consultationReady()) return false;
    const id = consultationPage.getSnapshot().extensionRequest?.id;
    if (id !== undefined && consultationPage.confirmExtensionPayment(id, newDemoConsultationId())) {
        navigateConsultation("room");
    } else {
        consultationNotice("پرداخت تمدید پذیرفته نشد یا ظرفیت منقضی شده است.");
    }
}

function setRating(value) {
    if (!Number.isInteger(value) || value < 0 || value > 5) return;
    selectedConsultationRating = value;
    document.querySelectorAll(".stars button").forEach((button, index) => {
        button.classList.toggle("selected", index < value);
        button.setAttribute("aria-pressed", String(index < value));
    });
    const descriptions = ["بسیار ضعیف", "ضعیف", "متوسط", "خوب", "عالی"];
    consultationElement("ratingText").textContent =
        value ? "امتیاز انتخاب‌شده: " + value + " از ۵ ـ " + descriptions[value - 1] : "";
}

function submitReview() {
    if (!consultationReady()) return false;
    const input = consultationElement("reviewText");
    if (consultationPage.submitReview(selectedConsultationRating, input.value)) {
        input.value = "";
        setRating(0);
        navigateConsultation("completed");
    } else {
        consultationNotice("برای ثبت نظر یک امتیاز معتبر انتخاب کنید.");
    }
}

function renderConsultationMessages(state) {
    const key = state.consultationId + ":" + state.messageCount;
    if (key === renderedMessages) return;
    renderedMessages = key;
    const box = consultationElement("chatBox");
    box.replaceChildren(...consultationPage.getMessages().map(message => {
        const row = createConsultationElement("div", message.text,
            "message " + (message.sender === "customer" ? "userMessage" : "lawyerMessage"));
        row.appendChild(createConsultationElement("div",
            new Intl.DateTimeFormat("fa-IR", {timeZone: consultationTimeZone(), timeStyle: "short"})
                .format(message.timestamp), "messageTime"));
        return row;
    }));
    box.scrollTop = box.scrollHeight;
}

function renderRecoveryStatus() {
    const status = consultationElement("consultationRecoveryStatus");
    const unavailable = consultationPage.getRecoveryStatus() === "unavailable";
    const uncertain = consultationPage.getRecoveryTrust() === "UNCERTAIN";
    status.hidden = !unavailable && !uncertain;
    const timeStatus = consultationElement("consultationTimeStatus");
    timeStatus.hidden = !uncertain;
    if (uncertain) {
        consultationElement("consultationOperations").disabled = true;
        consultationElement("consultationStartupStatus").parentElement.hidden = false;
        consultationElement("consultationStartupStatus").textContent = "";
        const snapshot = consultationPage.getSnapshot();
        if (snapshot.receipt) showPage("receipt");
    }
}

function renderConsultation(state) {
    renderRecoveryStatus();
    if (renderedConsultationId !== state.consultationId) {
        renderedConsultationId = state.consultationId;
        setRating(0);
        consultationElement("reviewText").value = "";
    }
    const selected = state.selectedLawyer;
    const lawyer = lawyers.find(item => String(item.id) === selected?.id);
    const scheduled = state.reservation?.scheduledAt;
    const timeLabel = scheduled ? new Intl.DateTimeFormat("fa-IR", {
        timeZone: consultationTimeZone(), dateStyle: "medium", timeStyle: "short"
    }).format(scheduled) : "مشاوره فوری";
    const text = (id, value) => {
        const node = consultationElement(id);
        if (node.textContent !== value) node.textContent = value;
    };
    text("topicText", "موضوع انتخاب‌شده: " + state.topic);
    text("consultationSummary", "موضوع: " + state.topic + " | نوع مشاوره: " + state.consultationType);
    if (lawyer) {
        const summary = lawyer.name + " | " + state.topic + " | " + state.consultationType;
        const quote = " | " + state.initialDurationMinutes + " دقیقه | " +
            money(state.invoice?.amount ?? getPrice(lawyer));
        text("bookingSummary", summary + " | " + statusText(lawyer) + quote);
        text("invoiceContent", summary + " | " + timeLabel + quote);
        text("roomContent", summary + " | تخصص: " + lawyer.specialties.join("، ") +
            " | کد پیگیری: " + (state.trackingCode ?? "") + " | " + state.totalDurationMinutes + " دقیقه");
        if (state.receipt) {
            const registeredAt = new Intl.DateTimeFormat("fa-IR", {
                timeZone: consultationTimeZone(), dateStyle: "medium", timeStyle: "short"
            }).format(state.receipt.paidAt);
            const status = state.receipt.status === "reserved" ? "رزرو شده" : "پرداخت موفق";
            text("receiptContent", "کد پیگیری: " + state.trackingCode + " | " + summary + " | " +
                timeLabel + quote + " | تاریخ ثبت: " + registeredAt + " | وضعیت: " + status);
        } else {
            text("receiptContent", "");
        }
        consultationElement("instantOption").hidden = lawyer.status !== "online";
    }
    text("paymentAmount", state.invoice ? "مبلغ آزمایشی: " + money(state.invoice.amount) : "");
    consultationElement("acceptRules").checked = state.acceptedRules;
    consultationElement("payButton").disabled = !state.acceptedRules;
    const roomButton = consultationElement("roomButton");
    roomButton.disabled = state.state === "reserved" && state.snapshotAt < scheduled;
    text("roomButton", roomButton.disabled ? "در انتظار زمان رزرو" : "ورود به اتاق مشاوره");
    const seconds = state.remainingSeconds;
    text("timer", Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0"));
    consultationElement("timeWarning").hidden = !state.warning;
    text("timeWarning", "زمان باقی‌مانده به محدودهٔ هشدار پایان مشاوره رسیده است.");
    for (const id of ["messageInput", "sendButton", "attachButton"]) {
        consultationElement(id).disabled = !state.canSendMessage;
    }
    consultationElement("extensionDurations").hidden = !state.canRequestExtension;
    document.querySelectorAll("[data-new-consultation]").forEach(button => {
        button.hidden = !state.canStartNewRequest;
    });
    document.querySelectorAll('[onclick="navigateConsultation(\'extension\')"]').forEach(button => {
        button.disabled = !state.canRequestExtension && !state.pendingExtension;
    });
    consultationElement("extensionSimulation").hidden =
        !["waiting_for_lawyer", "pending_approval"].includes(state.extensionState);
    const extension = state.extensionRequest;
    const remaining = extension?.paymentDeadline ?? extension?.responseDeadline;
    text("extensionStatus", state.pendingExtension && remaining ?
        "زمان باقی‌مانده برای اقدام: " + Math.max(0, Math.ceil((remaining - state.snapshotAt) / 1000)) + " ثانیه" : "");
    text("extensionPaymentStatus", state.extensionState === "awaiting_payment" && extension ?
        "زمان باقی‌مانده برای پرداخت: " +
            Math.max(0, Math.ceil((extension.paymentDeadline - state.snapshotAt) / 1000)) + " ثانیه" : "");
    consultationElement("extensionPaymentFailureNotice").hidden =
        extension?.paymentStatus !== "failed" || state.extensionState !== "awaiting_payment";
    renderConsultationMessages(state);

    const current = getActivePlatformPageId();
    const endedInRoom = current === "room" && previousConsultationState === "active" &&
        ["ended", "closed"].includes(state.state);
    previousConsultationState = state.state;
    if (current && (endedInRoom || !consultationPage.isPageAllowed(current))) {
        const next = defaultConsultationSection(state);
        if (next === "lawyers") renderLawyers();
        showPage(next);
    }
}

function refreshConsultation() {
    if (!consultationReady()) return false;
    if (consultationOwner() !== initialConsultationOwner) {
        clearInterval(consultationTimer);
        location.reload();
        return;
    }
    consultationPage.tick();
}

function startConsultationTimer() {
    if (!consultationReady()) return false;
    if (consultationTimer !== null) return;
    consultationTimer = setInterval(refreshConsultation, 1000);
    refreshConsultation();
}

document.addEventListener("visibilitychange", () => {
    if (!document.hidden && consultationTimer !== null) refreshConsultation();
});

document.addEventListener("DOMContentLoaded", () => {
    if (!consultationStartup) {
        const notice = consultationElement("consultationNotice");
        if (notice) notice.textContent = "بخش مشاوره آماده نشد. لطفاً صفحه را دوباره بارگذاری کنید.";
        for (const control of document.querySelectorAll("main .page button, main .page input, main .page select, main .page textarea")) {
            if (control.getAttribute("onclick") !== "goCustomer()") control.disabled = true;
        }
        console.error("[CONSULTATION_INIT_FAILED] Consultation initialization failed.");
        return;
    }
    if (!consultationStartup.loading()) return;
    try {
        if (typeof PLATFORM_CONFIG === "undefined" ||
            typeof topics === "undefined" || !Array.isArray(topics) ||
            typeof lawyers === "undefined" || !Array.isArray(lawyers) ||
            typeof CONSULTATION_V22_STATES === "undefined" ||
            [typeof getConsultationConfig, typeof getSession, typeof isLoggedIn, typeof showPage,
                typeof money, typeof statusText, typeof createConsultationStateManagerV22,
                typeof createConsultationControllerV11, typeof createConsultationDemoSchedule,
                typeof createConsultationDemoSession, typeof getConsultationDemoBlocks,
                typeof initializeTopics, typeof createConsultationButton, typeof renderLawyers
            ].some(type => type !== "function")) throw new Error();
        const schedule = createConsultationDemoSchedule(getConsultationDemoBlocks);
        const staged = stageConsultationStorage();
        initialConsultationOwner = consultationOwner();
        const session = createConsultationDemoSession({
            storage: staged.storage,
            stageStartup: true,
            onRecoveryFailure: () => queueMicrotask(() => {
                if (consultationStartup.ready() && consultationPage) renderRecoveryStatus();
            }),
            owner: consultationOwner,
            checkBooking: schedule.checkBooking,
            checkSchedule: schedule.checkExtension
        });
        consultationPage = session;
        initializeTopics();
        const state = session.getSnapshot();
        consultationElement("extensionDurations").replaceChildren(
            ...state.allowedExtensionDurations.map(minutes =>
                createConsultationButton("تمدید " + minutes + " دقیقه", () => extendTime(minutes)))
        );
        renderConsultation(state);
        const section = defaultConsultationSection(state);
        const initial = session.getRecoveryTrust() === "UNCERTAIN"
            ? (state.receipt ? "receipt" : "home") : section;
        if (!showPage(initial)) throw new Error();
        session.subscribe(renderConsultation);
        if (!consultationStartup.finish()) {
            consultationPage = undefined;
            return;
        }
        session.completeStartup(staged);
        renderRecoveryStatus();
        startConsultationTimer();
    } catch {
        clearInterval(consultationTimer);
        consultationTimer = null;
        consultationPage = undefined;
        consultationStartup.fail();
    }
});
window.addEventListener("pageshow", startConsultationTimer);
window.addEventListener("pagehide", event => {
    if (!event.persisted && consultationReady()) consultationPage.checkpoint();
    clearInterval(consultationTimer);
    consultationTimer = null;
});

// END consultation-page.js V1.3
