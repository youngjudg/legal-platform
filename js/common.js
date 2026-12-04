"use strict";

// Platform Common Module
// Version 9.0.3

const platformPageHistory = [];

const PLATFORM_HISTORY_LIMIT = 100;

const platformBackGuards = new Map();


/* دریافت صفحه فعال */

function getActivePlatformPage() {

    return document.querySelector(".page.active");
}


/* اعتبارسنجی صفحه داخلی */

function getValidPlatformPage(id) {

    if (
        typeof id !== "string" ||
        !id.trim()
    ) {

        return null;
    }

    const page = document.getElementById(id);

    if (
        !page ||
        !page.classList.contains("page")
    ) {

        return null;
    }

    return page;
}


/* دریافت شناسه صفحه فعال */

function getActivePlatformPageId() {

    const page = getActivePlatformPage();

    return page ? page.id : null;
}


/* ثبت تاریخچه صفحات */

function rememberPlatformPage(id) {

    if (!getValidPlatformPage(id)) {

        return false;
    }

    const last =
        platformPageHistory[
            platformPageHistory.length - 1
        ];

    if (last === id) {

        return true;
    }

    platformPageHistory.push(id);

    while (
        platformPageHistory.length >
        PLATFORM_HISTORY_LIMIT
    ) {

        platformPageHistory.shift();
    }

    return true;
}


/* پاکسازی تاریخچه */

function clearPlatformPageHistory() {

    platformPageHistory.length = 0;
}


/* دریافت نسخه مستقل تاریخچه */

function getPlatformPageHistory() {

    return platformPageHistory.slice();
}


/* نمایش صفحه بدون ثبت تاریخچه */

function activatePlatformPage(id) {

    const target = getValidPlatformPage(id);

    if (!target) {

        return false;
    }

    document.querySelectorAll(".page")
        .forEach(page => {

            page.classList.remove("active");
        });

    target.classList.add("active");

    window.scrollTo(0, 0);

    return true;
}


/* مدیریت صفحات داخلی */

function showPage(id) {

    const target = getValidPlatformPage(id);

    if (!target) {

        console.warn(
            "Invalid platform page:",
            id
        );

        return false;
    }

    const current = getActivePlatformPage();

    if (current === target) {

        return true;
    }

    if (current && current.id) {

        const previousIndex =
            platformPageHistory.lastIndexOf(id);

        if (previousIndex !== -1) {

            platformPageHistory.splice(
                previousIndex
            );

        } else {

            rememberPlatformPage(
                current.id
            );
        }
    }

    return activatePlatformPage(id);
}


/* ثبت محافظ بازگشت */

function registerPlatformBackGuard(
    pageId,
    handler
) {

    if (
        !getValidPlatformPage(pageId) ||
        typeof handler !== "function"
    ) {

        return false;
    }

    platformBackGuards.set(
        pageId,
        handler
    );

    return true;
}


/* حذف محافظ بازگشت */

function removePlatformBackGuard(pageId) {

    return platformBackGuards.delete(
        pageId
    );
}


/* بررسی مجاز بودن بازگشت */

function canPlatformGoBack() {

    const current =
        getActivePlatformPageId();

    return platformPageHistory.some(id =>

        id !== current &&
        getValidPlatformPage(id) !== null
    );
}


/* اجرای محافظ صفحه */

function checkPlatformBackGuard() {

    const current =
        getActivePlatformPageId();

    if (!current) {

        return true;
    }

    const guard =
        platformBackGuards.get(current);

    if (!guard) {

        return true;
    }

    try {

        return guard() === true;

    } catch (error) {

        console.error(
            "Platform back guard failed:",
            error
        );

        return false;
    }
}


/* بازگشت به صفحه قبلی */

function goPlatformBack() {

    if (!canPlatformGoBack()) {

        return false;
    }

    if (!checkPlatformBackGuard()) {

        return false;
    }

    const current =
        getActivePlatformPageId();

    while (platformPageHistory.length) {

        const previous =
            platformPageHistory.pop();

        if (
            previous !== current &&
            getValidPlatformPage(previous)
        ) {

            return activatePlatformPage(
                previous
            );
        }
    }

    return false;
}


/* دریافت نسخه مرکزی پلتفرم */

function getNavigationVersion() {

    if (
        typeof getPlatformVersion === "function"
    ) {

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

        console.warn(
            "Invalid navigation destination"
        );

        return false;
    }

    const version =
        getNavigationVersion();

    const destination = version

        ? page + "?v=" +
            encodeURIComponent(version)

        : page;

    window.location.href = destination;

    return true;
}


function goCustomer() {

    return navigatePlatform(
        "customer.html"
    );
}


function goLawyer() {

    return navigatePlatform(
        "lawyer.html"
    );
}


function goHome() {

    return navigatePlatform(
        "index.html"
    );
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

    return amount.toLocaleString("fa-IR") +
        " تومان";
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

    if (
        lawyer &&
        lawyer.status === "online"
    ) {

        return '<span class="online">● آماده مشاوره</span>';
    }

    if (
        lawyer &&
        lawyer.status === "busy"
    ) {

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


// END common.js V9.0.3
