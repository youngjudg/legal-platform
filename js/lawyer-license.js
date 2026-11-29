"use strict";

/* ===================================
   Lawyer License Management Module
   Version 9.0.1
   =================================== */

const LICENSE_DAY_MS = 86400000;


/* وضعیت‌های پروانه وکالت */

const LAWYER_LICENSE_STATUSES = Object.freeze({

    pending: "در انتظار احراز اعتبار",

    valid: "معتبر",

    expired: "منقضی‌شده",

    renewalPending: "در انتظار تأیید تمدید",

    suspended: "تعلیق‌شده",

    revoked: "ابطال‌شده",

    deposited: "تودیع‌شده",

    prohibited: "ممنوعیت اشتغال",

    restricted: "محدودیت اشتغال"

});


/* وضعیت‌های مانع ارائه خدمات */

const LICENSE_BLOCKING_STATUSES = Object.freeze([

    "pending",

    "expired",

    "renewalPending",

    "suspended",

    "revoked",

    "deposited",

    "prohibited",

    "restricted"

]);


/* دریافت تاریخ جاری */

function getLicenseToday() {

    const parts = new Intl.DateTimeFormat(
        "en-CA",
        {
            timeZone: "Asia/Tehran",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }
    ).formatToParts(new Date());

    const get = type =>
        parts.find(p => p.type === type).value;

    return (
        get("year") + "-" +
        get("month") + "-" +
        get("day")
    );

}


/* اعتبارسنجی تاریخ */

function parseLicenseDate(value) {

    const text = String(value ?? "")
        .replace(/[۰-۹]/g, d =>
            "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
        .replace(/[٠-٩]/g, d =>
            "٠١٢٣٤٥٦٧٨٩".indexOf(d));

    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {

        return null;

    }

    const date = new Date(text + "T00:00:00Z");

    if (!Number.isFinite(date.getTime())) {

        return null;

    }

    if (date.toISOString().slice(0, 10) !== text) {

        return null;

    }

    return date;

}


/* نمایش تاریخ شمسی */

function formatLicensePersianDate(value) {

    const date = parseLicenseDate(value);

    if (!date) {

        return "تعیین نشده";

    }

    return new Intl.DateTimeFormat(
        "fa-IR-u-ca-persian",
        {
            year: "numeric",
            month: "long",
            day: "numeric",
            timeZone: "UTC"
        }
    ).format(date);

}


/* ایجاد ساختار اولیه پروانه */

function createLawyerLicenseRecord(data = {}) {

    return {

        licenseNumber: data.licenseNumber || "",

        authority: data.licenseAuthority || "",

        firstIssueDate: data.firstIssueDate || null,

        currentIssueDate: data.currentIssueDate || null,

        expiryDate: data.expiryDate || null,

        status: "pending",

        verified: false,

        verifiedAt: null,

        verifiedBy: null,

        renewalPending: false,

        statusChangeReported: false,

        history: [],

        createdAt: new Date().toISOString(),

        demo: true

    };

}


/* اعتبارسنجی ترتیب تاریخ‌های پروانه */

function validateLicenseDates(license) {

    if (!license) {

        return false;

    }

    const first = parseLicenseDate(
        license.firstIssueDate
    );

    const issue = parseLicenseDate(
        license.currentIssueDate
    );

    const expiry = parseLicenseDate(
        license.expiryDate
    );

    if (!first || !issue || !expiry) {

        return false;

    }

    return first <= issue && issue <= expiry;

}


/* محاسبه روزهای باقی‌مانده اعتبار */

function getLicenseRemainingDays(
    expiryDate,
    referenceDate = getLicenseToday()
) {

    const expiry = parseLicenseDate(expiryDate);

    const today = parseLicenseDate(referenceDate);

    if (!expiry || !today) {

        return null;

    }

    return Math.floor(
        (expiry - today) / LICENSE_DAY_MS
    );

}


/* تشخیص وضعیت مؤثر پروانه */

function getEffectiveLicenseStatus(
    license,
    referenceDate = getLicenseToday()
) {

    if (!license) {

        return "pending";

    }

    if (!parseLicenseDate(referenceDate)) {

        return "pending";

    }

    const declaredStatus = license.status;

    const specialStatuses = [

        "suspended",

        "revoked",

        "deposited",

        "prohibited",

        "restricted"

    ];

    if (specialStatuses.includes(declaredStatus)) {

        return declaredStatus;

    }

    if (declaredStatus === "expired") {

        return "expired";

    }

    if (!validateLicenseDates(license)) {

        return "pending";

    }

    const remaining = getLicenseRemainingDays(
        license.expiryDate,
        referenceDate
    );

    if (remaining < 0) {

        return "expired";

    }

    if (
        license.renewalPending === true ||
        declaredStatus === "renewalPending"
    ) {

        return "renewalPending";

    }

    if (
        license.verified !== true ||
        declaredStatus !== "valid"
    ) {

        return "pending";

    }

    const issue = parseLicenseDate(
        license.currentIssueDate
    );

    const today = parseLicenseDate(
        referenceDate
    );

    if (issue > today) {

        return "pending";

    }

    return "valid";

}


/* عنوان فارسی وضعیت پروانه */

function getLicenseStatusTitle(status) {

    return LAWYER_LICENSE_STATUSES[status] ||
        "وضعیت نامشخص";

}


/* بررسی اعتبار پروانه برای ارائه خدمات */

function canProvideServicesByLicense(
    license,
    referenceDate = getLicenseToday()
) {

    return getEffectiveLicenseStatus(
        license,
        referenceDate
    ) === "valid";

}


/* تعیین هشدار انقضای پروانه */

function getLicenseExpiryWarning(
    license,
    referenceDate = getLicenseToday()
) {

    if (!license) {

        return null;

    }

    const remaining = getLicenseRemainingDays(
        license.expiryDate,
        referenceDate
    );

    if (remaining === null) {

        return null;

    }

    if (remaining < 0) {

        return {

            type: "expired",

            remainingDays: remaining,

            message: "اعتبار پروانه وکالت پایان یافته است."

        };

    }

    if (remaining === 0) {

        return {

            type: "critical",

            remainingDays: 0,

            message: "امروز آخرین روز اعتبار پروانه است."

        };

    }

    const warningDays =
        typeof PLATFORM_CONFIG !== "undefined"
            ? PLATFORM_CONFIG.licenseExpiryWarningDays
            : [90, 60, 30, 15, 7, 1];

    const threshold = [...warningDays]
        .sort((a, b) => a - b)
        .find(day => remaining <= day);

    if (threshold === undefined) {

        return null;

    }

    return {

        type: remaining <= 7
            ? "critical"
            : "warning",

        remainingDays: remaining,

        threshold,

        message:

            remaining.toLocaleString("fa-IR") +

            " روز تا پایان اعتبار پروانه وکالت باقی مانده است."

    };

}


/* تهیه گزارش وضعیت پروانه */

function getLawyerLicenseReport(
    license,
    referenceDate = getLicenseToday()
) {

    const status = getEffectiveLicenseStatus(
        license,
        referenceDate
    );

    return {

        status,

        statusTitle: getLicenseStatusTitle(status),

        valid: status === "valid",

        licenseConditionSatisfied:
            status === "valid",

        accountAccessAllowed: true,

        expiryDate: license?.expiryDate || null,

        expiryDatePersian:
            formatLicensePersianDate(
                license?.expiryDate
            ),

        remainingDays:
            getLicenseRemainingDays(
                license?.expiryDate,
                referenceDate
            ),

        warning:
            getLicenseExpiryWarning(
                license,
                referenceDate
            ),

        checkedAt: new Date().toISOString(),

        demo: true

    };

}


/* آزمایش مستقل ماژول */

function testLawyerLicense() {

    const license = {

        licenseNumber: "TEST-1001",

        firstIssueDate: "2018-01-01",

        currentIssueDate: "2026-01-01",

        expiryDate: "2027-01-01",

        status: "valid",

        verified: true,

        renewalPending: false,

        demo: true

    };

    const result = getLawyerLicenseReport(
        license,
        "2026-12-01"
    );

    console.log("License report:", result);

    return result;

}