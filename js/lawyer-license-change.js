"use strict";

/* ===================================
   Lawyer License Change Module
   Version 9.0.1
   =================================== */


/* انواع تغییر وضعیت پروانه */

const LICENSE_CHANGE_TYPES = Object.freeze({

    renewal: "تمدید پروانه وکالت",

    expired: "انقضای پروانه وکالت",

    suspended: "تعلیق پروانه وکالت",

    revoked: "ابطال پروانه وکالت",

    deposited: "تودیع پروانه وکالت",

    prohibited: "ممنوعیت اشتغال به وکالت",

    restricted: "محدودیت اشتغال به وکالت",

    authorityChanged: "تغییر مرجع صدور پروانه",

    other: "سایر تغییرات"

});


/* وضعیت بررسی گزارش */

const LICENSE_CHANGE_REVIEW_STATUSES =
    Object.freeze({

        pending: "در انتظار بررسی",

        reviewing: "در حال بررسی",

        incomplete: "نیازمند تکمیل اطلاعات",

        approved: "بررسی و تأیید شده",

        rejected: "رد گزارش"

    });


/* تغییرات مانع ارائه خدمات */

const LICENSE_CHANGE_BLOCKING_TYPES =
    Object.freeze([

        "expired",

        "suspended",

        "revoked",

        "deposited",

        "prohibited",

        "restricted",

        "authorityChanged"

    ]);


/* تولید شماره پیگیری */

function generateLicenseChangeTrackingCode() {

    return "LC-TEST-" +

        Date.now().toString(36).toUpperCase() +

        "-" +

        Math.random()
            .toString(36)
            .slice(2, 8)
            .toUpperCase();

}


/* دریافت عنوان تغییر */

function getLicenseChangeTitle(type) {

    return LICENSE_CHANGE_TYPES[type] ||
        "تغییر نامشخص";

}


/* دریافت عنوان وضعیت بررسی */

function getLicenseChangeReviewTitle(status) {

    return LICENSE_CHANGE_REVIEW_STATUSES[status] ||
        "وضعیت نامشخص";

}


/* ایجاد پرونده گزارش تغییرات */

function createLicenseChangeRecord() {

    return {

        reports: [],

        lastReportAt: null,

        demo: true,

        createdAt: new Date().toISOString()

    };

}


/* اعتبارسنجی گزارش */

function validateLicenseChangeData(data) {

    if (!data) {

        return {

            valid: false,

            message: "اطلاعات گزارش وارد نشده است."

        };

    }

    if (!Object.keys(LICENSE_CHANGE_TYPES)
        .includes(data.type)) {

        return {

            valid: false,

            message: "نوع تغییر را انتخاب کنید."

        };

    }

    const effectiveDate = parseLicenseDate(
        data.effectiveDate
    );

    const today = parseLicenseDate(
        getLicenseToday()
    );

    if (!effectiveDate || !today) {

        return {

            valid: false,

            message: "تاریخ تغییر معتبر نیست."

        };

    }

    if (effectiveDate > today) {

        return {

            valid: false,

            message:
                "تاریخ وقوع تغییر نمی‌تواند در آینده باشد."

        };

    }

    const description = String(
        data.description || ""
    ).trim();

    if (
        description.length < 5 ||
        description.length > 2000
    ) {

        return {

            valid: false,

            message:
                "توضیحات باید بین ۵ تا ۲۰۰۰ نویسه باشد."

        };

    }

    if (data.confirmed !== true) {

        return {

            valid: false,

            message:
                "صحت اطلاعات گزارش را تأیید کنید."

        };

    }

    return {

        valid: true,

        message: "اطلاعات گزارش معتبر است."

    };

}


/* ثبت گزارش آزمایشی تغییر وضعیت */

function submitLicenseChangeReport(
    record,
    license,
    data
) {

    if (
        !record ||
        record.demo !== true ||
        !license ||
        license.demo !== true
    ) {

        return {

            success: false,

            message: "پرونده آزمایشی معتبر نیست."

        };

    }

    const validation =
        validateLicenseChangeData(data);

    if (!validation.valid) {

        return {

            success: false,

            message: validation.message

        };

    }

    const blocking =
        LICENSE_CHANGE_BLOCKING_TYPES
            .includes(data.type) ||

        data.affectsEligibility === true;

    const report = {

        trackingCode:
            generateLicenseChangeTrackingCode(),

        type: data.type,

        title: getLicenseChangeTitle(data.type),

        effectiveDate: data.effectiveDate,

        description: String(
            data.description
        ).trim(),

        affectsEligibility: blocking,

        reviewStatus: "pending",

        confirmedByLawyer: true,

        reviewedAt: null,

        reviewedBy: null,

        submittedAt: new Date().toISOString(),

        demo: true

    };

    if (!Array.isArray(record.reports)) {

        record.reports = [];

    }

    record.reports.push(report);

    record.lastReportAt = report.submittedAt;

    license.statusChangeReported = true;

    if (!Array.isArray(license.history)) {

        license.history = [];

    }

    const previousStatus = license.status;

    const existingBarrier = [

        "expired",

        "suspended",

        "revoked",

        "deposited",

        "prohibited",

        "restricted"

    ].includes(

        getEffectiveLicenseStatus(license)

    );

    if (blocking) {

        if (!existingBarrier) {

            license.status = [

                "expired",

                "suspended",

                "revoked",

                "deposited",

                "prohibited",

                "restricted"

            ].includes(data.type)

                ? data.type

                : "restricted";

        }

        license.verified = false;

    } else if (data.type === "renewal") {

        license.renewalPending = true;

        if (!existingBarrier) {

            license.status = "renewalPending";

        }

        license.verified = false;

    }

    license.history.push({

        event: "licenseChangeReported",

        previousStatus,

        newStatus: license.status,

        trackingCode: report.trackingCode,

        date: report.submittedAt,

        demo: true

    });

    return {

        success: true,

        report,

        record,

        license,

        servicesRestricted:

            !canProvideServicesByLicense(license),

        message:

            "گزارش آزمایشی ثبت و آماده بررسی مدیریت شد."

    };

}


/* دریافت گزارش‌های بررسی‌نشده */

function getPendingLicenseChangeReports(record) {

    if (!record || !Array.isArray(record.reports)) {

        return [];

    }

    return record.reports.filter(report =>

        [

            "pending",

            "reviewing",

            "incomplete"

        ].includes(report.reviewStatus)

    );

}


/* بررسی وجود گزارش مانع فعالیت */

function hasBlockingLicenseChangeReport(record) {

    return getPendingLicenseChangeReports(record)

        .some(report =>

            report.affectsEligibility === true

        );

}


/* تهیه خلاصه گزارش‌ها */

function getLicenseChangeSummary(record) {

    const reports =

        Array.isArray(record?.reports)

            ? record.reports

            : [];

    return {

        total: reports.length,

        pending:
            getPendingLicenseChangeReports(record)
                .length,

        blocking:
            hasBlockingLicenseChangeReport(record),

        lastReportAt:
            record?.lastReportAt || null,

        demo: true

    };

}


/* آزمایش مستقل ماژول */

function testLicenseChangeModule() {

    const record = createLicenseChangeRecord();

    const license = createLawyerLicenseRecord({

        licenseNumber: "TEST-1001",

        firstIssueDate: "2018-01-01",

        currentIssueDate: "2026-01-01",

        expiryDate: "2027-01-01"

    });

    license.status = "valid";

    license.verified = true;

    const result = submitLicenseChangeReport(

        record,

        license,

        {

            type: "suspended",

            effectiveDate: getLicenseToday(),

            description:
                "گزارش فرضی تعلیق پروانه آزمایشی",

            affectsEligibility: true,

            confirmed: true

        }

    );

    console.log(

        "License change result:",

        result

    );

    return result;

}