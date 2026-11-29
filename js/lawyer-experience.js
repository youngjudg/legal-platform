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
            "٠١٢٣٤٥٦٧٨٩".indexOf(d))

        .trim();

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

        "en-CA-u-ca-gregory-nu-latn",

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


/* دریافت اجزای تاریخ شمسی */

function getExperiencePersianParts(date) {

    const formatter = new Intl.DateTimeFormat(

        "en-US-u-ca-persian-nu-latn",

        {

            year: "numeric",

            month: "numeric",

            day: "numeric",

            timeZone: "UTC"

        }

    );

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


/* ادغام دوره‌های هم‌پوشان */

function mergeExperienceRanges(ranges) {

    const sorted = ranges

        .map(range => ({ ...range }))

        .sort((a, b) => a.start - b.start);

    const merged = [];

    for (const range of sorted) {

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

    return merged;

}


/* محاسبه دوره‌های تأییدشده عدم صلاحیت */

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

    const merged = mergeExperienceRanges(ranges);

    return merged.reduce(

        (total, range) =>

            total +

            (range.end - range.start) /

            EXPERIENCE_DAY_MS,

        0

    );

}


/* محاسبه سال و ماه کامل شمسی */

function calculatePersianExperienceMonths(

    start,

    end

) {

    if (end < start) {

        return 0;

    }

    const a = getExperiencePersianParts(start);

    const b = getExperiencePersianParts(end);

    const nextDay = new Date(

        end.getTime() + EXPERIENCE_DAY_MS

    );

    const next = getExperiencePersianParts(nextDay);

    const isLastDayOfMonth =

        next.month !== b.month;

    let months =

        (b.year - a.year) * 12 +

        (b.month - a.month);

    if (

        b.day < a.day &&

        !isLastDayOfMonth

    ) {

        months--;

    }

    return Math.max(0, months);

}


/* ایجاد نتیجه خالی */

function createEmptyExperienceResult() {

    return {

        valid: true,

        totalDays: 0,

        inactiveDays: 0,

        activeDays: 0,

        totalMonths: 0,

        years: 0,

        months: 0

    };

}


/* ایجاد نتیجه نامعتبر */

function createInvalidExperienceResult(message) {

    return {

        valid: false,

        totalDays: 0,

        inactiveDays: 0,

        activeDays: 0,

        totalMonths: 0,

        years: 0,

        months: 0,

        message

    };

}


/* محاسبه یک دوره مستقل */

function calculateExperiencePeriod(

    startDate,

    endDate,

    inactivePeriods = []

) {

    const start = parseExperienceDate(startDate);

    const end = parseExperienceDate(endDate);

    if (!start || !end || start > end) {

        return createInvalidExperienceResult(

            "تاریخ دوره حرفه‌ای معتبر نیست."

        );

    }

    const totalDays = Math.floor(

        (end - start) / EXPERIENCE_DAY_MS

    );

    const inactiveDays =

        calculateInactiveExperienceDays(

            inactivePeriods,

            startDate,

            endDate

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

    return {

        valid: true,

        startDate,

        endDate,

        totalDays,

        inactiveDays,

        activeDays,

        totalMonths,

        years: Math.floor(totalMonths / 12),

        months: totalMonths % 12

    };

}


/* سازگاری موقت با ماژول‌های قبلی */

function calculateLawyerExperience(

    professionalStartDate,

    inactivePeriods = [],

    referenceDate = getExperienceToday()

) {

    const result = calculateExperiencePeriod(

        professionalStartDate,

        referenceDate,

        inactivePeriods

    );

    return {

        ...result,

        professionalStartDate,

        referenceDate,

        calculatedAt: new Date().toISOString()

    };

}


/* محاسبه جامع سابقه حرفه‌ای وکالت */

function calculateProfessionalExperience(

    data = {},

    referenceDate = getExperienceToday()

) {

    const firstIssueDate =

        normalizeExperienceDigits(

            data.firstIssueDate

        );

    const internshipStartDate =

        normalizeExperienceDigits(

            data.internshipLicenseIssueDate

        );

    const internshipEndDate =

        normalizeExperienceDigits(

            data.internshipEndDate

        );

    referenceDate =

        normalizeExperienceDigits(referenceDate);

    const firstIssue =

        parseExperienceDate(firstIssueDate);

    const reference =

        parseExperienceDate(referenceDate);

    if (

        !firstIssue ||

        !reference ||

        firstIssue > reference

    ) {

        return createInvalidExperienceResult(

            "تاریخ صدور اولین پروانه وکالت معتبر نیست."

        );

    }

    const inactivePeriods =

        Array.isArray(data.inactivePeriods)

            ? data.inactivePeriods

            : [];

    let internship =

        createEmptyExperienceResult();

    let gapDays = 0;

    let earliestDate = firstIssueDate;

    let internshipVerified = true;


    /* بررسی سابقه کارآموزی */

    if (data.hasInternship === true) {

        const internshipStart =

            parseExperienceDate(

                internshipStartDate

            );

        const internshipEnd =

            parseExperienceDate(

                internshipEndDate

            );

        if (

            !internshipStart ||

            !internshipEnd ||

            internshipStart >= firstIssue ||

            internshipEnd < internshipStart ||

            internshipEnd > firstIssue

        ) {

            return createInvalidExperienceResult(

                "تاریخ‌های دوره کارآموزی معتبر نیستند."

            );

        }

        internship = calculateExperiencePeriod(

            internshipStartDate,

            internshipEndDate,

            inactivePeriods

        );

        if (!internship.valid) {

            return internship;

        }

        gapDays = Math.max(

            0,

            (firstIssue - internshipEnd) /

            EXPERIENCE_DAY_MS

        );

        earliestDate = internshipStartDate;

        internshipVerified =

            data.internshipDatesVerified === true;

    } else if (data.hasInternship !== false) {

        return createInvalidExperienceResult(

            "وضعیت سابقه کارآموزی مشخص نشده است."

        );

    }


    /* محاسبه سابقه وکالت پایه یک */

    const fullLawyer = calculateExperiencePeriod(

        firstIssueDate,

        referenceDate,

        inactivePeriods

    );

    if (!fullLawyer.valid) {

        return fullLawyer;

    }


    /* محاسبه مجموع سابقه حرفه‌ای */

    const totalDays =

        internship.totalDays +

        fullLawyer.totalDays;

    const inactiveDays =

        internship.inactiveDays +

        fullLawyer.inactiveDays;

    const activeDays =

        internship.activeDays +

        fullLawyer.activeDays;

    const earliest =

        parseExperienceDate(earliestDate);

    const adjustedEnd = new Date(

        earliest.getTime() +

        activeDays * EXPERIENCE_DAY_MS

    );

    const totalMonths =

        calculatePersianExperienceMonths(

            earliest,

            adjustedEnd

        );

    const verified =

        data.firstIssueDateVerified === true &&

        internshipVerified &&

        data.inactivePeriodsVerified === true;

    return {

        valid: true,

        verified,

        referenceDate,

        firstIssueDate,

        internshipLicenseIssueDate:

            internshipStartDate || null,

        internshipEndDate:

            internshipEndDate || null,

        hasInternship:

            data.hasInternship === true,

        internshipExperience: internship,

        fullLawyerExperience: fullLawyer,

        gapDays,

        totalDays,

        inactiveDays,

        activeDays,

        totalMonths,

        years: Math.floor(totalMonths / 12),

        months: totalMonths % 12,

        calculatedAt: new Date().toISOString(),

        demo: true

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


/* تهیه گزارش کامل سابقه */

function getProfessionalExperienceReport(result) {

    if (!result || !result.valid) {

        return {

            valid: false,

            message: "سابقه حرفه‌ای تعیین نشده است."

        };

    }

    return {

        valid: true,

        verified: result.verified === true,

        internshipExperience:

            formatLawyerExperience(

                result.internshipExperience

            ),

        fullLawyerExperience:

            formatLawyerExperience(

                result.fullLawyerExperience

            ),

        totalProfessionalExperience:

            formatLawyerExperience(result),

        inactiveDays: result.inactiveDays,

        gapDays: result.gapDays,

        meetsBlueTickExperience:

            meetsBlueTickExperience(result),

        status:

            result.verified === true

                ? "تأییدشده"

                : "در انتظار بررسی مدیریت",

        demo: true

    };

}


/* بررسی شرط سابقه برای تیک آبی */

function meetsBlueTickExperience(result) {

    if (!result || !result.valid) {

        return false;

    }

    const config =

        typeof PLATFORM_CONFIG !== "undefined"

            ? PLATFORM_CONFIG.blueTick

            : {

                minimumExperienceYears: 5,

                requireVerifiedExperience: true

            };

    if (

        config.requireVerifiedExperience &&

        result.verified !== true

    ) {

        return false;

    }

    return result.totalMonths >=

        config.minimumExperienceYears * 12;

}


/* آزمایش مستقل ماژول */

function testLawyerExperience() {

    const tests = [

        {

            title: "وکیل دارای سابقه کارآموزی",

            data: {

                hasInternship: true,

                internshipLicenseIssueDate:

                    "2014-01-01",

                internshipEndDate:

                    "2016-01-01",

                firstIssueDate:

                    "2016-01-01",

                internshipDatesVerified: true,

                firstIssueDateVerified: true,

                inactivePeriodsVerified: true,

                inactivePeriods: []

            },

            referenceDate: "2026-01-01",

            expectedDays: 4383

        },

        {

            title: "وکیل بدون سابقه کارآموزی",

            data: {

                hasInternship: false,

                firstIssueDate:

                    "2018-01-01",

                firstIssueDateVerified: true,

                inactivePeriodsVerified: true,

                inactivePeriods: []

            },

            referenceDate: "2026-01-01",

            expectedDays: 2922

        },

        {

            title: "فاصله بدون مجوز فعالیت",

            data: {

                hasInternship: true,

                internshipLicenseIssueDate:

                    "2014-01-01",

                internshipEndDate:

                    "2015-01-01",

                firstIssueDate:

                    "2016-01-01",

                internshipDatesVerified: true,

                firstIssueDateVerified: true,

                inactivePeriodsVerified: true,

                inactivePeriods: []

            },

            referenceDate: "2026-01-01",

            expectedDays: 4018

        },

        {

            title: "دوره‌های تعلیق هم‌پوشان",

            data: {

                hasInternship: false,

                firstIssueDate:

                    "2018-01-01",

                firstIssueDateVerified: true,

                inactivePeriodsVerified: true,

                inactivePeriods: [

                    {

                        startDate: "2020-01-01",

                        endDate: "2020-07-01",

                        approved: true

                    },

                    {

                        startDate: "2020-04-01",

                        endDate: "2020-10-01",

                        approved: true

                    }

                ]

            },

            referenceDate: "2026-01-01",

            expectedDays: 2648

        }

    ];

    const results = tests.map(test => {

        const result =

            calculateProfessionalExperience(

                test.data,

                test.referenceDate

            );

        const passed =

            result.valid &&

            result.activeDays === test.expectedDays;

        console.log(

            test.title,

            passed ? "PASS" : "FAIL",

            getProfessionalExperienceReport(result),

            result

        );

        return {

            title: test.title,

            passed,

            result

        };

    });

    return results;

}