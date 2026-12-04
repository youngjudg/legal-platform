"use strict";

// Platform Consultation Module
// Version 9.0.2

let topic = "";
let type = "";
let selectedLawyer = null;
let booking = "";
let trackingCode = "";
let immediate = false;
let timerInterval = null;
let deadline = 0;
let sessionActive = false;
let rating = 0;

const request = {
    status: "",
    amount: 0,
    commission: null,
    lawyerShare: null,
    refundAmount: 0
};


/* محاسبه تعرفه آزمایشی */

function getPrice(lawyer) {

    if (
        !lawyer ||
        !Number.isFinite(lawyer.price) ||
        lawyer.price < 0
    ) {
        return NaN;
    }

    if (type === "صوتی") {
        return lawyer.price + 100000;
    }

    if (type === "تصویری") {
        return lawyer.price + 200000;
    }

    return lawyer.price;
}


/* ساخت امن عناصر رابط کاربری */

function createConsultationElement(
    tag,
    text = "",
    className = ""
) {

    const element = document.createElement(tag);

    element.textContent = String(text);

    if (className) {
        element.className = className;
    }

    return element;
}


/* ساخت دکمه */

function createConsultationButton(
    title,
    handler,
    className = ""
) {

    const button = createConsultationElement(
        "button",
        title,
        className
    );

    button.type = "button";

    button.addEventListener("click", handler);

    return button;
}


/* افزودن اطلاعات به کارت */

function appendConsultationDetail(
    container,
    title,
    value
) {

    const row = createConsultationElement(
        "div",
        title + ": " + String(value ?? "نامشخص")
    );

    container.appendChild(row);
}


/* ارزیابی اولیه وکیل آزمایشی */

function isDemoExcellentLawyer(lawyer) {

    if (
        typeof meetsDemoLawyerCriteria !==
        "function"
    ) {
        return false;
    }

    return meetsDemoLawyerCriteria(lawyer);
}


/* نمایش امن وضعیت فعالیت */

function createConsultationStatus(lawyer) {

    if (lawyer.status === "online") {

        return createConsultationElement(
            "span",
            "● آماده مشاوره",
            "online"
        );
    }

    if (lawyer.status === "busy") {

        return createConsultationElement(
            "span",
            "● در حال مشاوره",
            "busy"
        );
    }

    return createConsultationElement(
        "span",
        "● آفلاین ـ امکان رزرو",
        "offline"
    );
}


/* نمایش نام و نشان آزمایشی */

function createConsultationLawyerHeading(lawyer) {

    const heading = createConsultationElement(
        "h3",
        lawyer.name
    );

    if (isDemoExcellentLawyer(lawyer)) {

        heading.appendChild(
            document.createTextNode(" ")
        );

        const badge = createConsultationElement(
            "span",
            "ممتاز آزمایشی",
            "notice"
        );

        badge.title =
            "صرفاً احراز معیارهای اولیه آزمایشی؛ " +
            "فاقد تأیید رسمی و تیک آبی معتبر";

        heading.appendChild(badge);
    }

    return heading;
}


/* ایجاد کارت پایه وکیل */

function createConsultationLawyerCard(lawyer) {

    const card = createConsultationElement(
        "div",
        "",
        "card"
    );

    const avatar = createConsultationElement(
        "div",
        "⚖",
        "avatar"
    );

    card.appendChild(avatar);

    card.appendChild(
        createConsultationLawyerHeading(lawyer)
    );

    return card;
}


/* ایجاد فهرست موضوعات */

function initializeTopics() {

    const container =
        document.getElementById("topicList");

    if (
        !container ||
        typeof topics === "undefined" ||
        !Array.isArray(topics)
    ) {
        return;
    }

    container.textContent = "";

    topics.forEach(item => {

        const button = createConsultationButton(
            item,
            () => selectTopic(item)
        );

        container.appendChild(button);
    });
}


/* انتخاب موضوع مشاوره */

function selectTopic(value) {

    if (
        typeof topics === "undefined" ||
        !Array.isArray(topics) ||
        !topics.includes(value)
    ) {
        return false;
    }

    const target =
        document.getElementById("topicText");

    if (!target) {
        return false;
    }

    topic = value;

    target.textContent =
        "موضوع انتخاب‌شده: " + topic;

    return showPage("types");
}


/* انتخاب نوع مشاوره */

function selectType(value) {

    const allowedTypes = [
        "متنی",
        "صوتی",
        "تصویری"
    ];

    if (
        !allowedTypes.includes(value) ||
        !topic
    ) {
        return false;
    }

    const summary = document.getElementById(
        "consultationSummary"
    );

    if (!summary) {
        return false;
    }

    type = value;

    summary.textContent =
        "موضوع: " + topic +
        " | نوع مشاوره: " + type;

    renderLawyers();

    return showPage("lawyers");
}


/* نمایش فهرست وکلا */

function renderLawyers() {

    const container =
        document.getElementById("lawyerList");

    const statusField =
        document.getElementById("status");

    const verifiedField =
        document.getElementById("verified");

    const cityField =
        document.getElementById("city");

    const sortField =
        document.getElementById("sort");

    if (
        !container ||
        !statusField ||
        !verifiedField ||
        !cityField ||
        !sortField ||
        typeof lawyers === "undefined" ||
        !Array.isArray(lawyers)
    ) {
        return false;
    }

    container.textContent = "";

    let list = lawyers.filter(lawyer =>

        lawyer &&

        Array.isArray(lawyer.specialties) &&

        lawyer.specialties.includes(topic) &&

        Number.isSafeInteger(lawyer.id) &&

        Number.isFinite(getPrice(lawyer))
    );

    const status = statusField.value;
    const verified = verifiedField.value;
    const city = cityField.value;
    const sort = sortField.value;


    /* فیلتر وضعیت فعالیت */

    if (status !== "all") {

        list = list.filter(
            lawyer => lawyer.status === status
        );
    }


    /* فیلتر وکلای ممتاز آزمایشی */

    if (verified === "yes") {

        list = list.filter(
            isDemoExcellentLawyer
        );
    }


    /* فیلتر شهر */

    if (city !== "all") {

        list = list.filter(
            lawyer => lawyer.city === city
        );
    }


    /* مرتب‌سازی */

    if (sort === "cheap") {

        list.sort(
            (a, b) => getPrice(a) - getPrice(b)
        );
    }

    if (sort === "expensive") {

        list.sort(
            (a, b) => getPrice(b) - getPrice(a)
        );
    }

    if (sort === "experience") {

        list.sort(
            (a, b) => b.experience - a.experience
        );
    }

    if (sort === "rating") {

        list.sort(
            (a, b) => b.rating - a.rating
        );
    }


    /* نتیجه خالی */

    if (list.length === 0) {

        container.appendChild(
            createConsultationElement(
                "p",
                "وکیلی مطابق فیلترها یافت نشد.",
                "description"
            )
        );

        return true;
    }


    /* ساخت امن کارت‌های وکلا */

    list.forEach(lawyer => {

        const card =
            createConsultationLawyerCard(lawyer);

        card.appendChild(
            createConsultationStatus(lawyer)
        );

        appendConsultationDetail(
            card,
            "📍 شهر",
            lawyer.city
        );

        appendConsultationDetail(
            card,
            "سابقه",
            lawyer.experience + " سال"
        );

        appendConsultationDetail(
            card,
            "مدرک",
            lawyer.degree
        );

        appendConsultationDetail(
            card,
            "تخصص",
            lawyer.specialties.join("، ")
        );

        card.appendChild(
            createConsultationElement(
                "div",
                "⭐ " + lawyer.rating + " از ۵",
                "rating"
            )
        );

        appendConsultationDetail(
            card,
            "تعداد مشاوره",
            lawyer.consultations
        );

        appendConsultationDetail(
            card,
            "مدت مشاوره",
            "۳۰ دقیقه"
        );

        card.appendChild(
            createConsultationElement(
                "strong",
                "تعرفه: " +
                money(getPrice(lawyer))
            )
        );

        card.appendChild(
            createConsultationButton(
                "مشاهده رزومه کامل",
                () => showProfile(lawyer.id)
            )
        );

        card.appendChild(
            createConsultationButton(
                "انتخاب وکیل",
                () => chooseLawyer(lawyer.id),
                "primary"
            )
        );

        container.appendChild(card);
    });

    return true;
}


/* نمایش رزومه کامل وکیل */

function showProfile(id) {

    if (
        !Number.isSafeInteger(id) ||
        typeof lawyers === "undefined" ||
        !Array.isArray(lawyers)
    ) {
        return false;
    }

    const lawyer = lawyers.find(
        item => item && item.id === id
    );

    const container = document.getElementById(
        "profileContent"
    );

    if (!lawyer || !container) {
        return false;
    }

    container.textContent = "";

    const card =
        createConsultationLawyerCard(lawyer);

    card.appendChild(
        createConsultationElement(
            "div",
            "تمام اطلاعات این پروفایل فرضی و آزمایشی است.",
            "notice"
        )
    );

    card.appendChild(
        createConsultationStatus(lawyer)
    );

    appendConsultationDetail(
        card,
        "شماره پروانه",
        "آزمایشی-" + lawyer.id
    );

    appendConsultationDetail(
        card,
        "محل فعالیت",
        lawyer.city
    );

    appendConsultationDetail(
        card,
        "مدرک تحصیلی",
        lawyer.degree
    );

    appendConsultationDetail(
        card,
        "سابقه وکالت",
        lawyer.experience + " سال"
    );

    appendConsultationDetail(
        card,
        "تعداد پرونده‌ها",
        lawyer.cases
    );

    appendConsultationDetail(
        card,
        "تعداد مشاوره‌ها",
        lawyer.consultations
    );

    const disciplinaryText =
        lawyer.disciplinary === true
            ? "دارد"
            : lawyer.disciplinary === false
                ? "ندارد"
                : "نامشخص";

    appendConsultationDetail(
        card,
        "محکومیت انتظامی فرضی",
        disciplinaryText
    );

    appendConsultationDetail(
        card,
        "حوزه تخصص",
        Array.isArray(lawyer.specialties)
            ? lawyer.specialties.join("، ")
            : "نامشخص"
    );

    appendConsultationDetail(
        card,
        "امتیاز",
        lawyer.rating + " از ۵"
    );

    appendConsultationDetail(
        card,
        "احراز معیارهای اولیه ممتاز",
        isDemoExcellentLawyer(lawyer)
            ? "بله ـ آزمایشی"
            : "خیر"
    );

    appendConsultationDetail(
        card,
        "تیک آبی معتبر",
        "اعطا نشده است"
    );

    appendConsultationDetail(
        card,
        "تعرفه",
        money(getPrice(lawyer))
    );

    card.appendChild(
        createConsultationButton(
            "انتخاب این وکیل",
            () => chooseLawyer(lawyer.id),
            "primary"
        )
    );

    container.appendChild(card);

    return showPage("profile");
}


/* راه‌اندازی ماژول */

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        initializeTopics
    );

} else {

    initializeTopics();
}


// END consultation.js V9.0.2
