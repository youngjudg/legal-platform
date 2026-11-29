"use strict";

/* ===================================
   Lawyer License Inquiry Module
   Version 9.0.1
   =================================== */

const INQUIRY_DAY_MS = 86400000;


/* وضعیت‌های استعلام */

const LAWYER_INQUIRY_STATUSES = Object.freeze({

    required: "نیازمند استعلام",

    current: "استعلام به‌روز",

    upcoming: "نزدیک به موعد استعلام",

    due: "موعد استعلام",

    grace: "در مهلت ارفاقی",

    overdue: "پایان مهلت ارفاقی",

    blocked: "دارای مانع حرفه‌ای"

});


/* دریافت تنظیمات مرکزی */

function getInquirySettings() {

    if (typeof PLATFORM_CONFIG !== "undefined") {

        return PLATFORM_CONFIG.licenseInquiry;

    }

    return {

        periodicIntervalMonths: 3,

        warningBeforeDueDays: 7,

        gracePeriodDays: 7,

        blockNewRequestsAfterGrace: true

    };

}


/* دریافت تاریخ جاری */

function getInquiryToday() {

    return getLicenseToday();

}


/* افزودن روز به تاریخ */

function addInquiryDays(value, days) {

    const date = parseLicenseDate(value);

    if (!date) {

        return null;

    }

    date.setUTCDate(
        date.getUTCDate() + days
    );

    return date.toISOString().slice(0, 10);

}


/* افزودن ماه تقویمی */

function addInquiryMonths(value, months) {

    const date = parseLicenseDate(value);

    if (!date) {

        return null;

    }

    const originalDay = date.getUTCDate();

    date.setUTCDate(1);

    date.setUTCMonth(
        date.getUTCMonth() + months
    );

    const lastDay = new Date(
        Date.UTC(
            date.getUTCFullYear(),
            date.getUTCMonth() + 1,
            0
        )
    ).getUTCDate();

    date.setUTCDate(
        Math.min(originalDay, lastDay)
    );

    return date.toISOString().slice(0, 10);

}


/* محاسبه اختلاف روزها */

function getInquiryDayDifference(from, to) {

    const start = parseLicenseDate(from);

    const end = parseLicenseDate(to);

    if (!start || !end) {

        return null;

    }

    return Math.floor(
        (end - start) / INQUIRY_DAY_MS
    );

}


/* ایجاد پرونده استعلام */

function createLawyerInquiryRecord() {

    return {

        method: "semi-automatic",

        lastSuccessfulInquiryDate: null,

        nextInquiryDate: null,

        lastResult: null,

        lastSource: null,

        lastReviewer: null,

        history: [],

        demo: true,

        createdAt: new Date().toISOString()

    };

}


/* ثبت نتیجه آزمایشی استعلام */

function registerLawyerInquiry(
    record,
    data,
    referenceDate = getInquiryToday()
) {

    if (!record || record.demo !== true || !data) {

        return null;

    }

    const inquiryDate =
        data.inquiryDate || referenceDate;

    const parsedDate =
        parseLicenseDate(inquiryDate);

    const today =
        parseLicenseDate(referenceDate);

    if (!parsedDate || !today || parsedDate > today) {

        return null;

    }

    const allowedResults = [

        "valid",

        "expired",

        "suspended",

        "revoked",

        "deposited",

        "prohibited",

        "restricted",

        "unavailable",

        "inconclusive"

    ];

    if (!allowedResults.includes(data.result)) {

        return null;

    }

    if (data.adminConfirmed !== true) {

        return null;

    }

    const source = String(
        data.source || ""
    ).trim();

    const reviewer = String(
        data.reviewer || ""
    ).trim();

    if (!source || !reviewer) {

        return null;

    }

    const entry = {

        id: "INQ-TEST-" +
            Date.now().toString(36).toUpperCase() +
            "-" +
            Math.random().toString(36).slice(2, 8),

        inquiryDate,

        result: data.result,

        source,

        reviewer,

        adminConfirmed: true,

        notes: String(data.notes || "").slice(0, 1000),

        recordedAt: new Date().toISOString(),

        demo: true

    };

    if (!Array.isArray(record.history)) {

        record.history = [];

    }

    record.history.push(entry);

    record.lastResult = entry.result;

    record.lastSource = entry.source;

    record.lastReviewer = entry.reviewer;

    const successful =
        entry.result !== "unavailable" &&
        entry.result !== "inconclusive";

    if (successful) {

        const previousDate = parseLicenseDate(
            record.lastSuccessfulInquiryDate
        );

        if (!previousDate || parsedDate >= previousDate) {

            const settings = getInquirySettings();

            record.lastSuccessfulInquiryDate =
                inquiryDate;

            record.nextInquiryDate =
                addInquiryMonths(
                    inquiryDate,
                    settings.periodicIntervalMonths
                );

        }

    }

    return record;

}


/* تشخیص وضعیت استعلام */

function getLawyerInquiryStatus(
    record,
    referenceDate = getInquiryToday()
) {

    if (!record || !record.lastSuccessfulInquiryDate) {

        return "required";

    }

    const blockingResults = [

        "expired",

        "suspended",

        "revoked",

        "deposited",

        "prohibited",

        "restricted"

    ];

    const history = Array.isArray(record.history)
        ? record.history
        : [];

    const confirmedResults = history.filter(
        item =>
            item.adminConfirmed === true &&
            item.result !== "unavailable" &&
            item.result !== "inconclusive" &&
            parseLicenseDate(item.inquiryDate)
    );

    confirmedResults.sort(
        (a, b) =>
            b.inquiryDate.localeCompare(a.inquiryDate) ||
            b.recordedAt.localeCompare(a.recordedAt)
    );

    const latestConfirmed = confirmedResults[0];

    if (!latestConfirmed) {

        return "required";

    }

    if (blockingResults.includes(latestConfirmed.result)) {

        return "blocked";

    }

    const settings = getInquirySettings();

    const nextDate = addInquiryMonths(

        latestConfirmed.inquiryDate,

        settings.periodicIntervalMonths

    );

    const remaining = getInquiryDayDifference(

        referenceDate,

        nextDate

    );

    if (remaining === null) {

        return "required";

    }

    if (remaining > settings.warningBeforeDueDays) {

        return "current";

    }

    if (remaining > 0) {

        return "upcoming";

    }

    if (remaining === 0) {

        return "due";

    }

    if (Math.abs(remaining) <= settings.gracePeriodDays) {

        return "grace";

    }

    return "overdue";

}


/* بررسی امکان پذیرش درخواست جدید */

function canAcceptRequestsByInquiry(
    record,
    license,
    referenceDate = getInquiryToday()
) {

    if (
        typeof canProvideServicesByLicense !== "function" ||
        !canProvideServicesByLicense(license, referenceDate)
    ) {

        return false;

    }

    const status = getLawyerInquiryStatus(

        record,

        referenceDate

    );

    return [

        "current",

        "upcoming",

        "due",

        "grace"

    ].includes(status);

}


/* تهیه گزارش استعلام */

function getLawyerInquiryReport(
    record,
    license,
    referenceDate = getInquiryToday()
) {

    const settings = getInquirySettings();

    const status = getLawyerInquiryStatus(

        record,

        referenceDate

    );

    const lastDate =
        record?.lastSuccessfulInquiryDate || null;

    const nextDate = lastDate
        ? addInquiryMonths(
            lastDate,
            settings.periodicIntervalMonths
        )
        : null;

    const graceEndDate = nextDate
        ? addInquiryDays(
            nextDate,
            settings.gracePeriodDays
        )
        : null;

    return {

        status,

        statusTitle:
            LAWYER_INQUIRY_STATUSES[status],

        lastInquiryDate: lastDate,

        lastInquiryDatePersian:
            formatLicensePersianDate(lastDate),

        nextInquiryDate: nextDate,

        nextInquiryDatePersian:
            formatLicensePersianDate(nextDate),

        graceEndDate,

        graceEndDatePersian:
            formatLicensePersianDate(graceEndDate),

        remainingDays:
            getInquiryDayDifference(
                referenceDate,
                nextDate
            ),

        lastResult: record?.lastResult || null,

        lastSource: record?.lastSource || null,

        lastReviewer: record?.lastReviewer || null,

        inquiryConditionSatisfied:
            canAcceptRequestsByInquiry(
                record,
                license,
                referenceDate
            ),

        checkedAt: new Date().toISOString(),

        demo: true

    };

}


/* آزمایش مستقل ماژول */

function testLawyerInquiry() {

    const record = createLawyerInquiryRecord();

    registerLawyerInquiry(

        record,

        {

            inquiryDate: "2026-09-01",

            result: "valid",

            source: "مرجع فرضی آزمایشی",

            reviewer: "مدیر آزمایشی",

            adminConfirmed: true

        },

        "2026-09-01"

    );

    const license = {

        firstIssueDate: "2018-01-01",

        currentIssueDate: "2026-01-01",

        expiryDate: "2027-01-01",

        status: "valid",

        verified: true

    };

    const report = getLawyerInquiryReport(

        record,

        license,

        "2026-11-29"

    );

    console.log("Inquiry report:", report);

    return report;

}