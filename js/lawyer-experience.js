"use strict";

/* ===================================
   Lawyer Experience Module
   Version 9.0.1
   =================================== */

const EXPERIENCE_DAY_MS = 86400000;


/* تبدیل اعداد فارسی و عربی */

function normalizeExperienceDigits(value) {

    return String(value ?? "")
        .replace(/[۰-۹]/g, d =>
            "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
        .replace(/[٠-٩]/g, d =>
            "٠١٢٣٤٥٦٧٨٩".indexOf(d));

}


/* اعتبارسنجی تاریخ استاندارد */

function parseExperienceDate(value) {

    const text = normalizeExperienceDigits(value);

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


/* دریافت تاریخ جاری تهران */

function getExperienceToday() {

    const parts = new Intl.DateTimeFormat(
        "en-CA",
        {
            timeZone: "Asia/Tehran",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }
    ).formatToParts(new Date());

    const getPart = type =>
        parts.find(part => part.type === type).value;

    return (
        getPart("year") + "-" +
        getPart("month") + "-" +
        getPart("day")
    );

}


/* نمایش تاریخ شمسی */

function formatExperiencePersianDate(value) {

    const date = parseExperienceDate(value);

    if (!date) {
        return "تاریخ نامعتبر";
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


/* محاسبه دوره‌های تأییدشده عدم فعالیت */

function calculateInactiveExperienceDays(
    periods,
    startDate,
    endDate
) {

    const start = parseExperienceDate(startDate);
    const end = parseExperienceDate(endDate);

    if (!start || !end || end < start) {
        return 0;
    }

    const ranges = [];

    for (const period of (
        Array.isArray(periods) ? periods : []
    )) {

        if (!period || period.approved !== true) {
            continue;
        }

        const from = parseExperienceDate(
            period.startDate
        );

        const to = parseExperienceDate(
            period.endDate || endDate
        );

        if (!from || !to || to < from) {
            continue;
        }

        const rangeStart = Math.max(
            from.getTime(),
            start.getTime()
        );

        const rangeEnd = Math.min(
            to.getTime(),
            end.getTime()
        );

        if (rangeEnd > rangeStart) {

            ranges.push({
                start: rangeStart,
                end: rangeEnd
            });

        }

    }

    ranges.sort((a, b) => a.start - b.start);

    const merged = [];

    for (const range of ranges) {

        const last = merged[merged.length - 1];

        if (last && range.start <= last.end) {

            last.end = Math.max(
                last.end,
                range.end
            );

        } else {

            merged.push({ ...range });

        }

    }

    return merged.reduce(
        (total, range) =>
            total +
            (range.end - range.start) /
            EXPERIENCE_DAY_MS,
        0
    );

}


/* محاسبه سال و ماه کامل تقویم شمسی */

function calculatePersianExperienceMonths(
    start,
    end
) {

    const formatter = new Intl.DateTimeFormat(
        "en-US-u-ca-persian-nu-latn",
        {
            year: "numeric",
            month: "numeric",
            day: "numeric",
            timeZone: "UTC"
        }
    );

    function getParts(date) {

        const parts = formatter.formatToParts(date);

        const get = type => Number(
            parts.find(p => p.type === type).value
        );

        return {
            year: get("year"),
            month: get("month"),
            day: get("day")
        };

    }

    const a = getParts(start);
    const b = getParts(end);

    let months =
        (b.year - a.year) * 12 +
        (b.month - a.month);

    if (b.day < a.day) {
        months--;
    }

    return Math.max(0, months);

}


/* محاسبه اصلی سابقه وکالت */

function calculateLawyerExperience(
    professionalStartDate,
    inactivePeriods = [],
    referenceDate = getExperienceToday()
) {

    const start = parseExperienceDate(
        professionalStartDate
    );

    const end = parseExperienceDate(
        referenceDate
    );

    if (!start || !end || start > end) {

        return {
            valid: false,
            years: 0,
            months: 0,
            activeDays: 0,
            message: "تاریخ شروع فعالیت نامعتبر است."
        };

    }

    const totalDays = Math.floor(
        (end - start) / EXPERIENCE_DAY_MS
    );

    const inactiveDays =
        calculateInactiveExperienceDays(
            professionalStartDate,
            inactivePeriods,
            referenceDate
        );

    const activeDays = Math.max(
        0,
        totalDays - inactiveDays
    );

    const adjustedEnd = new Date(
        start.getTime() +
        activeDays * EXPERIENCE_DAY_MS
    );

    const totalMonths =
        calculatePersianExperienceMonths(
            start,
            adjustedEnd
        );

    const years = Math.floor(totalMonths / 12);

    const months = totalMonths % 12;

    return {

        valid: true,

        professionalStartDate,

        referenceDate,

        totalDays,

        inactiveDays,

        activeDays,

        totalMonths,

        years,

        months,

        calculatedAt: new Date().toISOString()

    };

}


/* نمایش سابقه به زبان فارسی */

function formatLawyerExperience(result) {

    if (!result || !result.valid) {
        return "سابقه وکالت تعیین نشده است";
    }

    const years = result.years.toLocaleString(
        "fa-IR"
    );

    const months = result.months.toLocaleString(
        "fa-IR"
    );

    return years + " سال و " + months + " ماه";

}


/* بررسی حداقل سابقه لازم برای تیک آبی */

function meetsBlueTickExperience(result) {

    if (!result || !result.valid) {
        return false;
    }

    const minimumYears =
        typeof PLATFORM_CONFIG !== "undefined"
            ? PLATFORM_CONFIG.blueTick
                .minimumExperienceYears
            : 5;

    return result.totalMonths >=
        minimumYears * 12;

}


/* آزمایش مستقل ماژول */

function testLawyerExperience() {

    const result = calculateLawyerExperience(
        "2018-01-01",
        [],
        "2026-01-01"
    );

    console.log(
        "Experience result:",
        result
    );

    console.log(
        formatLawyerExperience(result)
    );

    console.log(
        "Blue tick experience:",
        meetsBlueTickExperience(result)
    );

    return result;

}