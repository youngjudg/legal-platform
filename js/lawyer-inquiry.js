"use strict";

/* ===================================
   Lawyer License Inquiry Module
   Version 9.0.2
   =================================== */

const INQUIRY_DAY_MS = 86400000;

const LAWYER_INQUIRY_STATUSES = Object.freeze({
    required: "نیازمند استعلام",
    current: "استعلام به‌روز",
    upcoming: "نزدیک به موعد استعلام",
    due: "موعد استعلام",
    grace: "در مهلت ارفاقی",
    overdue: "پایان مهلت ارفاقی",
    blocked: "دارای مانع حرفه‌ای"
});

const LAWYER_INQUIRY_BLOCKING_RESULTS = Object.freeze([
    "expired",
    "suspended",
    "revoked",
    "deposited",
    "prohibited",
    "restricted"
]);

function getInquirySettings() {
    const defaults = {
        periodicInquiryEnabled: false,
        periodicIntervalMonths: 3,
        warningBeforeDueDays: 7,
        gracePeriodDays: 7,
        blockNewRequestsAfterGrace: true
    };

    const config =
        typeof PLATFORM_CONFIG !== "undefined"
            ? PLATFORM_CONFIG.licenseInquiry
            : null;

    return {
        ...defaults,
        ...(config || {})
    };
}

function getInquiryToday() {
    return getLicenseToday();
}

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

/* دریافت جدیدترین استعلام معتبر */

function getLatestConfirmedInquiry(
    record,
    referenceDate = getInquiryToday()
) {
    const history = Array.isArray(record?.history)
        ? record.history
        : [];

    const today = parseLicenseDate(referenceDate);

    if (!today) {
        return null;
    }

    const allowedResults = [
        "valid",
        ...LAWYER_INQUIRY_BLOCKING_RESULTS
    ];

    const confirmedResults = history
        .map((item, index) => ({
            item,
            index
        }))
        .filter(({ item }) => {
            if (!item) {
                return false;
            }

            const date = parseLicenseDate(
                item.inquiryDate
            );

            return (
                item.adminConfirmed === true &&
                allowedResults.includes(item.result) &&
                date &&
                date <= today
            );
        });

    confirmedResults.sort((a, b) => {
        const dateA = parseLicenseDate(
            a.item.inquiryDate
        );

        const dateB = parseLicenseDate(
            b.item.inquiryDate
        );

        return (
            dateB - dateA ||
            String(b.item.recordedAt || "")
                .localeCompare(
                    String(a.item.recordedAt || "")
                ) ||
            b.index - a.index
        );
    });

    return confirmedResults[0]?.item || null;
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
        ...LAWYER_INQUIRY_BLOCKING_RESULTS,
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

        inquiryDate:
            parsedDate.toISOString().slice(0, 10),

        result: data.result,
        source,
        reviewer,
        adminConfirmed: true,

        notes: String(
            data.notes || ""
        ).slice(0, 1000),

        recordedAt: new Date().toISOString(),
        demo: true
    };

    if (!Array.isArray(record.history)) {
        record.history = [];
    }

    record.history.push(entry);

    const latest = getLatestConfirmedInquiry(
        record,
        referenceDate
    );

    if (latest) {
        const settings = getInquirySettings();

        record.lastSuccessfulInquiryDate =
            latest.inquiryDate;

        record.nextInquiryDate = settings.periodicInquiryEnabled === true
            ? addInquiryMonths(
                latest.inquiryDate,
                settings.periodicIntervalMonths
            ) : null;

        record.lastResult = latest.result;
        record.lastSource = latest.source;
        record.lastReviewer = latest.reviewer;
    }

    return record;
}

/* تشخیص وضعیت استعلام */

function getLawyerInquiryStatus(
    record,
    referenceDate = getInquiryToday(),
    settings = getInquirySettings()
) {
    const latest = getLatestConfirmedInquiry(
        record,
        referenceDate
    );

    if (!latest) {
        return "required";
    }

    if (
        LAWYER_INQUIRY_BLOCKING_RESULTS
            .includes(latest.result)
    ) {
        return "blocked";
    }

    if (settings.periodicInquiryEnabled !== true) return "current";

    const nextDate = addInquiryMonths(
        latest.inquiryDate,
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

    if (
        Math.abs(remaining) <=
        settings.gracePeriodDays
    ) {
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
        !canProvideServicesByLicense(
            license,
            referenceDate
        )
    ) {
        return false;
    }

    const status = getLawyerInquiryStatus(
        record,
        referenceDate
    );

    const settings = getInquirySettings();

    if (
        status === "blocked" ||
        status === "required"
    ) {
        return false;
    }

    if (status === "overdue") {
        return (
            settings.blockNewRequestsAfterGrace
                === false
        );
    }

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

    const latest = getLatestConfirmedInquiry(
        record,
        referenceDate
    );

    const lastDate =
        latest?.inquiryDate || null;

    const nextDate = lastDate && settings.periodicInquiryEnabled === true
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

        lastResult: latest?.result || null,
        lastSource: latest?.source || null,
        lastReviewer: latest?.reviewer || null,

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

// END lawyer-inquiry.js V9.0.2
