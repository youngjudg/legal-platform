"use strict";

// Platform Common Module
// Version 9.0.2

const platformPageHistory = [];


/* مدیریت صفحات داخلی */

function showPage(id) {

    if (typeof id !== "string" || !id.trim()) {
        return false;
    }

    const target = document.getElementById(id);

    if (!target || !target.classList.contains("page")) {

        console.warn("Invalid platform page:", id);

        return false;
    }

    const current = document.querySelector(".page.active");

    if (current === target) {
        return true;
    }

    if (current && current.id) {

        platformPageHistory.push(current.id);

        if (platformPageHistory.length > 100) {
            platformPageHistory.shift();
        }
    }

    document.querySelectorAll(".page").forEach(page => {
        page.classList.remove("active");
    });

    target.classList.add("active");

    window.scrollTo(0, 0);

    return true;
}


/* دریافت نسخه مرکزی پلتفرم */

function getNavigationVersion() {

    if (typeof getPlatformVersion === "function") {

        return String(getPlatformVersion())
            .replace(/^V/i, "");
    }

    return "";
}


/* مسیریابی بین صفحات اصلی */

function navigatePlatform(page) {

    const allowedPages = [
        "index.html",
        "customer.html",
        "lawyer.html"
    ];

    if (!allowedPages.includes(page)) {

        console.warn("Invalid navigation destination");

        return false;
    }

    const version = getNavigationVersion();

    const destination = version
        ? page + "?v=" + encodeURIComponent(version)
        : page;

    window.location.href = destination;

    return true;
}


function goCustomer() {

    return navigatePlatform("customer.html");
}


function goLawyer() {

    return navigatePlatform("lawyer.html");
}


function goHome() {

    return navigatePlatform("index.html");
}


/* قالب‌بندی مبلغ */

function money(amount) {

    if (
        typeof amount !== "number" ||
        !Number.isFinite(amount) ||
        amount < 0
    ) {

        return "مبلغ نامعتبر";
    }

    return amount.toLocaleString("fa-IR") + " تومان";
}


/* استانداردسازی مدرک تحصیلی */

function normalizeDemoLawyerDegree(degree) {

    const degrees = {

        "کارشناسی حقوق": "bachelor",

        "کارشناسی ارشد حقوق": "master",

        "دکتری حقوق": "doctorate",

        "bachelor": "bachelor",

        "master": "master",

        "doctorate": "doctorate"
    };

    return Object.prototype.hasOwnProperty.call(
        degrees,
        degree
    ) ? degrees[degree] : null;
}


/* ارزیابی اولیه پروفایل فرضی */

function meetsDemoLawyerCriteria(lawyer) {

    if (
        typeof isPlatformDemo !== "function" ||
        !isPlatformDemo() ||
        !lawyer ||
        typeof getBlueTickConfig !== "function"
    ) {

        return false;
    }

    const config = getBlueTickConfig();

    if (!config || config.enabled !== true) {

        return false;
    }

    if (
        !Number.isSafeInteger(
            config.minimumExperienceYears
        ) ||
        config.minimumExperienceYears < 0 ||

        !Number.isSafeInteger(
            config.minimumCaseCount
        ) ||
        config.minimumCaseCount < 0 ||

        !Array.isArray(config.acceptedDegrees) ||
        config.acceptedDegrees.length === 0 ||

        !config.acceptedDegrees.every(degree =>
            ["bachelor", "master", "doctorate"]
                .includes(degree)
        )
    ) {

        return false;
    }

    const degree = normalizeDemoLawyerDegree(
        lawyer.degree
    );

    return (

        Number.isFinite(lawyer.experience) &&

        lawyer.experience >=
            config.minimumExperienceYears &&

        config.acceptedDegrees.includes(degree) &&

        Number.isSafeInteger(lawyer.cases) &&

        lawyer.cases >= config.minimumCaseCount &&

        lawyer.disciplinary === false
    );
}


/*
    سازگاری موقت با ماژول مشاوره V6.4

    این تابع صرفاً معیارهای اولیه
    پروفایل‌های فرضی را بررسی می‌کند.

    به معنای تأیید اعتبار پروانه،
    تأیید مدیریت یا اعطای تیک آبی نیست.
*/

function isVerified(lawyer) {

    return meetsDemoLawyerCriteria(lawyer);
}


/* نمایش وضعیت فعالیت وکیل */

function statusText(lawyer) {

    if (lawyer && lawyer.status === "online") {

        return '<span class="online">● آماده مشاوره</span>';
    }

    if (lawyer && lawyer.status === "busy") {

        return '<span class="busy">● در حال مشاوره</span>';
    }

    return '<span class="offline">● آفلاین ـ امکان رزرو</span>';
}


/* امکانات در دست توسعه */

function comingSoon() {

    alert(
        "این بخش در نسخه‌های بعدی فعال خواهد شد."
    );
}


// END common.js V9.0.2
