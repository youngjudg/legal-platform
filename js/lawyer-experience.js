"use strict";

// Lawyer Experience Module
// Version 9.0.1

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

    if (Number.isNaN(date.getTime())) {

        return null;

    }

    if (date.toISOString().slice(0, 10) !== text) {

        return null;

    }

    return date;

}


/* دریافت تاریخ امروز */

function getExperienceToday() {

    const formatter = new Intl.DateTimeFormat(

        "en-CA-u-ca-gregory-nu-latn",

        {

            year: "numeric",

            month: "2-digit",

            day: "2-digit",

            timeZone: "Asia/Tehran"

        }

    );

    const parts = formatter.formatToParts(new Date());

    const get = type =>

        parts.find(part => part.type === type).value;

    return get("year") + "-" +

           get("month") + "-" +

           get("day");

}


/* نمایش تاریخ شمسی */

function formatExperiencePersianDate(value) {

    const date = parseExperienceDate(value);

    if (!date) return "تاریخ نامعتبر";

    return new Intl.DateTimeFormat(

        "fa-IR-u-ca-persian",

        {

            year: "numeric",

            month: "2-digit",

            day: "2-digit",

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

        parts.find(part => part.type === type).value

    );

    return {

        year: get("year"),

        month: get("month"),

        day: get("day")

    };

}


/* دریافت سقف سابقه کارآموزی */

function getInternshipExperienceLimit() {

    if (typeof getExperienceConfig === "function") {

        const config = getExperienceConfig();

        if (config.limitInternshipExperience === false) {

            return Infinity;

        }

        const limit = Number(

            config.maximumInternshipExperienceMonths

        );

        if (Number.isInteger(limit) && limit >= 0) {

            return limit;

        }

    }

    return 18;

}


/* ادغام دوره‌های هم‌پوشان */

function mergeExperienceRanges(ranges) {

    if (!ranges.length) return [];

    const sorted = ranges

        .map(range => ({ ...range }))

        .sort((a, b) => a.start - b.start);

    const merged = [sorted[0]];

    for (let i = 1; i < sorted.length; i++) {

        const current = sorted[i];

        const last = merged[merged.length - 1];

        if (current.start <= last.end) {

            last.end = Math.max(

                last.end,

                current.end

            );

        } else {

            merged.push(current);

        }

    }

    return merged;

}


/* محاسبه دوره‌های عدم مجوز فعالیت */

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

    (Array.isArray(periods) ? periods : [])

        .forEach(period => {

            if (!period || period.approved !== true) {

                return;

            }

            const periodStart = parseExperienceDate(

                period.startDate

            );

            const periodEnd = period.endDate

                ? parseExperienceDate(period.endDate)

                : end;

            if (

                !periodStart ||

                !periodEnd ||

                periodEnd < periodStart

            ) {

                return;

            }

            const clippedStart = Math.max(

                start.getTime(),

                periodStart.getTime()

            );

            const clippedEnd = Math.min(

                end.getTime(),

                periodEnd.getTime()

            );

            if (clippedEnd > clippedStart) {

                ranges.push({

                    start: clippedStart,

                    end: clippedEnd

                });

            }

        });

    return mergeExperienceRanges(ranges)

        .reduce((total, range) => {

            return total +

                (range.end - range.start) /

                EXPERIENCE_DAY_MS;

        }, 0);

}


/* محاسبه تعداد ماه‌های کامل شمسی */

function calculatePersianExperienceMonths(

    start,

    end

) {

    if (end < start) return 0;

    const first = getExperiencePersianParts(start);

    const last = getExperiencePersianParts(end);

    let months =

        (last.year - first.year) * 12 +

        last.month - first.month;

    const nextDay = new Date(

        end.getTime() + EXPERIENCE_DAY_MS

    );

    const nextParts = getExperiencePersianParts(

        nextDay

    );

    const isLastDayOfMonth =

        nextParts.month !== last.month;

    if (

        last.day < first.day &&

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

        ...createEmptyExperienceResult(),

        valid: false,

        message

    };

}


/* محاسبه یک دوره حرفه‌ای */

function calculateExperiencePeriod(

    startDate,

    endDate,

    inactivePeriods = []

) {

    const start = parseExperienceDate(startDate);

    const end = parseExperienceDate(endDate);

    if (!start || !end || end < start) {

        return createInvalidExperienceResult(

            "تاریخ‌های دوره حرفه‌ای معتبر نیستند."

        );

    }

    const totalDays =

        (end.getTime() - start.getTime()) /

        EXPERIENCE_DAY_MS;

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


/* ===================================
   اعمال سقف سابقه کارآموزی
   =================================== */

function calculateCreditedInternshipExperience(

    actualExperience

) {

    if (!actualExperience?.valid) {

        return createInvalidExperienceResult(

            "سابقه کارآموزی معتبر نیست."

        );

    }

    const maximumMonths =

        getInternshipExperienceLimit();

    const creditedMonths = Math.min(

        actualExperience.totalMonths,

        maximumMonths

    );

    const excessMonths = Math.max(

        0,

        actualExperience.totalMonths -

        creditedMonths

    );

    return {

        valid: true,

        actualMonths:

            actualExperience.totalMonths,

        maximumMonths:

            Number.isFinite(maximumMonths)

                ? maximumMonths

                : null,

        totalMonths: creditedMonths,

        years: Math.floor(creditedMonths / 12),

        months: creditedMonths % 12,

        excessMonths,

        limitApplied: excessMonths > 0

    };

}


/* ===================================
   محاسبه مجموع سابقه حرفه‌ای
   =================================== */

function calculateProfessionalExperience(

    data = {},

    referenceDate = getExperienceToday()

) {

    const firstIssueDate = normalizeExperienceDigits(

        data.firstIssueDate

    );

    const internshipLicenseIssueDate =

        normalizeExperienceDigits(

            data.internshipLicenseIssueDate

        );

    const internshipEndDate =

        normalizeExperienceDigits(

            data.internshipEndDate

        );

    referenceDate = normalizeExperienceDigits(

        referenceDate

    );

    const reference = parseExperienceDate(

        referenceDate

    );

    const firstIssue = parseExperienceDate(

        firstIssueDate

    );

    if (

        !reference ||

        !firstIssue ||

        firstIssue > reference

    ) {

        return createInvalidExperienceResult(

            "تاریخ صدور اولین پروانه پایه یک معتبر نیست."

        );

    }

    if (typeof data.hasInternship !== "boolean") {

        return createInvalidExperienceResult(

            "وضعیت سابقه کارآموزی مشخص نشده است."

        );

    }

    const inactivePeriods =

        Array.isArray(data.inactivePeriods)

            ? data.inactivePeriods

            : [];

    let actualInternshipExperience =

        createEmptyExperienceResult();

    let internshipVerified = true;

    let gapDays = 0;

    if (data.hasInternship === true) {

        const internshipStart = parseExperienceDate(

            internshipLicenseIssueDate

        );

        const internshipEnd = parseExperienceDate(

            internshipEndDate

        );

        if (

            !internshipStart ||

            !internshipEnd ||

            internshipStart >= firstIssue ||

            internshipEnd <= internshipStart ||

            internshipEnd > firstIssue

        ) {

            return createInvalidExperienceResult(

                "تاریخ‌های دوره کارآموزی معتبر نیستند."

            );

        }

        actualInternshipExperience =

            calculateExperiencePeriod(

                internshipLicenseIssueDate,

                internshipEndDate,

                inactivePeriods

            );

        gapDays =

            (firstIssue.getTime() -

            internshipEnd.getTime()) /

            EXPERIENCE_DAY_MS;

        internshipVerified =

            data.internshipDatesVerified === true;

    }


    /* اعمال سقف ۱۸ ماهه */

    const creditedInternshipExperience =

        calculateCreditedInternshipExperience(

            actualInternshipExperience

        );


    /* محاسبه سابقه پایه یک */

    const fullLawyerExperience =

        calculateExperiencePeriod(

            firstIssueDate,

            referenceDate,

            inactivePeriods

        );

    if (

        !creditedInternshipExperience.valid ||

        !fullLawyerExperience.valid

    ) {

        return createInvalidExperienceResult(

            "محاسبه سابقه حرفه‌ای امکان‌پذیر نیست."

        );

    }


    /* مجموع سابقه قابل احتساب */

    const totalMonths =

        creditedInternshipExperience.totalMonths +

        fullLawyerExperience.totalMonths;

    const totalDays =

        actualInternshipExperience.totalDays +

        fullLawyerExperience.totalDays;

    const inactiveDays =

        actualInternshipExperience.inactiveDays +

        fullLawyerExperience.inactiveDays;

    const activeDays =

        actualInternshipExperience.activeDays +

        fullLawyerExperience.activeDays;

    const verified =

        data.firstIssueDateVerified === true &&

        internshipVerified &&

        data.inactivePeriodsVerified === true;

    return {

        valid: true,

        verified,

        referenceDate,

        firstIssueDate,

        hasInternship: data.hasInternship,

        internshipLicenseIssueDate:

            data.hasInternship

                ? internshipLicenseIssueDate

                : null,

        internshipEndDate:

            data.hasInternship

                ? internshipEndDate

                : null,


        /* اطلاعات واقعی کارآموزی */

        actualInternshipExperience,


        /* سابقه قابل احتساب کارآموزی */

        creditedInternshipExperience,

        internshipExperience:

            creditedInternshipExperience,

        internshipLimitApplied:

            creditedInternshipExperience.limitApplied,

        excludedExcessInternshipMonths:

            creditedInternshipExperience.excessMonths,


        /* سابقه وکالت پایه یک */

        fullLawyerExperience,


        /* فاصله فاقد مجوز فعالیت */

        gapDays,


        /* آمار واقعی دوره‌ها، پیش از اعمال سقف */

        totalDays,

        inactiveDays,

        activeDays,


        /* مجموع سابقه قابل احتساب */

        totalMonths,

        years: Math.floor(totalMonths / 12),

        months: totalMonths % 12,

        calculatedAt: new Date().toISOString(),

        demo: true

    };

}


/* سازگاری موقت با ماژول‌های قبلی */

function calculateLawyerExperience(

    professionalStartDate,

    inactivePeriods = [],

    referenceDate = getExperienceToday()

) {

    return {

        ...calculateExperiencePeriod(

            professionalStartDate,

            referenceDate,

            inactivePeriods

        ),

        professionalStartDate,

        referenceDate,

        calculatedAt: new Date().toISOString()

    };

}


/* نمایش سابقه به زبان فارسی */

function formatLawyerExperience(result) {

    if (!result || !result.valid) {

        return "سابقه وکالت تعیین نشده است";

    }

    const number = new Intl.NumberFormat("fa-IR");

    const years = result.years || 0;

    const months = result.months || 0;

    if (years === 0 && months === 0) {

        return "صفر ماه";

    }

    if (years === 0) {

        return number.format(months) + " ماه";

    }

    if (months === 0) {

        return number.format(years) + " سال";

    }

    return number.format(years) +

        " سال و " +

        number.format(months) +

        " ماه";

}


/* بررسی شرط سابقه تیک آبی */

function meetsBlueTickExperience(result) {

    if (!result || !result.valid) {

        return false;

    }

    const requirements =
        typeof getBlueTickRequirements === "function"
            ? getBlueTickRequirements()
            : null;

    if (!requirements?.configurationValid || !requirements.enabled) {
        return false;
    }

    if (

        requirements.requireVerifiedExperience &&

        result.verified !== true

    ) {

        return false;

    }

    return result.totalMonths >=

        requirements.minimumExperience * 12;

}


/* تهیه گزارش سابقه حرفه‌ای */

function getProfessionalExperienceReport(result) {

    if (!result || !result.valid) {

        return {

            valid: false,

            message: "سابقه حرفه‌ای معتبر نیست."

        };

    }

    return {

        valid: true,

        verified: result.verified,

        actualInternshipExperience:

            formatLawyerExperience(

                result.actualInternshipExperience

            ),

        internshipExperience:

            formatLawyerExperience(

                result.creditedInternshipExperience

            ),

        creditedInternshipExperience:

            formatLawyerExperience(

                result.creditedInternshipExperience

            ),

        fullLawyerExperience:

            formatLawyerExperience(

                result.fullLawyerExperience

            ),

        totalProfessionalExperience:

            formatLawyerExperience(result),

        internshipLimitApplied:

            result.internshipLimitApplied,

        excludedExcessInternshipMonths:

            result.excludedExcessInternshipMonths,

        inactiveDays: result.inactiveDays,

        gapDays: result.gapDays,

        meetsBlueTickExperience:

            meetsBlueTickExperience(result),

        status: result.verified

            ? "تأییدشده"

            : "در انتظار بررسی مدیریت",

        demo: true

    };

}


/* ===================================
   آزمایش ماژول محاسبه سابقه
   =================================== */

function testLawyerExperience() {

    const tests = [

        {

            title: "کارآموزی کمتر از سقف",

            start: "2020-03-20",

            end: "2021-03-21",

            firstIssue: "2021-03-21",

            hasInternship: true,

            expectedInternshipMonths: 12,

            expectedTotalMonths: 72

        },

        {

            title: "کارآموزی هجده ماهه",

            start: "2019-09-23",

            end: "2021-03-21",

            firstIssue: "2021-03-21",

            hasInternship: true,

            expectedInternshipMonths: 18,

            expectedTotalMonths: 78

        },

        {

            title: "کارآموزی طولانی‌تر از سقف",

            start: "2016-03-20",

            end: "2021-03-21",

            firstIssue: "2021-03-21",

            hasInternship: true,

            expectedInternshipMonths: 18,

            expectedTotalMonths: 78

        },

        {

            title: "فاقد سابقه کارآموزی",

            start: null,

            end: null,

            firstIssue: "2021-03-21",

            hasInternship: false,

            expectedInternshipMonths: 0,

            expectedTotalMonths: 60

        },

        {

            title: "فاصله بین کارآموزی و پایه یک",

            start: "2018-03-21",

            end: "2020-03-20",

            firstIssue: "2021-03-21",

            hasInternship: true,

            expectedInternshipMonths: 18,

            expectedTotalMonths: 78

        },

        {

            title: "کسر دوره عدم مجوز قبل از سقف",

            start: "2019-03-21",

            end: "2021-03-21",

            firstIssue: "2021-03-21",

            hasInternship: true,

            inactivePeriods: [

                {

                    startDate: "2019-03-21",

                    endDate: "2020-03-20",

                    approved: true

                }

            ],

            expectedInternshipMonths: 12,

            expectedTotalMonths: 72

        }

    ];

    const results = tests.map(test => {

        const result =

            calculateProfessionalExperience(

                {

                    hasInternship:

                        test.hasInternship,

                    internshipLicenseIssueDate:

                        test.start,

                    internshipEndDate:

                        test.end,

                    firstIssueDate:

                        test.firstIssue,

                    internshipDatesVerified: true,

                    firstIssueDateVerified: true,

                    inactivePeriodsVerified: true,

                    inactivePeriods:

                        test.inactivePeriods || []

                },

                "2026-03-21"

            );

        const passed =

            result.valid &&

            result.internshipExperience.totalMonths ===

                test.expectedInternshipMonths &&

            result.totalMonths ===

                test.expectedTotalMonths;

        return {

            title: test.title,

            passed,

            result

        };

    });

    console.table(

        results.map(item => ({

            test: item.title,

            passed: item.passed

        }))

    );

    return results;

}