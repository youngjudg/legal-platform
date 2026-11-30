"use strict";

/*
Lawyer Professional Registration Data
Version 9.0.1

Shared Professional Registration Module
*/


/* جمع‌آوری اطلاعات حرفه‌ای وکیل */

function collectLawyerProfessionalData() {

    if (
        typeof getLawyerProfessionalDates !== "function" ||
        typeof calculateProfessionalExperience !== "function"
    ) {

        return null;

    }

    const dates = getLawyerProfessionalDates();

    const result =
        calculateProfessionalExperience(dates);

    if (!result || !result.valid) {

        return null;

    }


    /* ایجاد اطلاعات پایدار برای فرم عضویت */

    const professionalExperience = {
        ...result
    };

    delete professionalExperience.calculatedAt;


    return {

        ...dates,

        experience: result.years,

        professionalExperience,

        professionalDataVersion: "1.0",

        demo: true

    };

}


/* ایجاد سوابق حرفه‌ای هنگام ثبت نهایی */

function createLawyerProfessionalRecords(data) {

    if (
        !data ||
        data.demo !== true ||
        !data.professionalExperience ||
        !data.professionalExperience.valid
    ) {

        return null;

    }

    if (
        typeof createLawyerLicenseRecord !== "function" ||
        typeof createLawyerInquiryRecord !== "function" ||
        typeof createLicenseChangeRecord !== "function"
    ) {

        return null;

    }


    /* پرونده اعتبار پروانه */

    const license =
        createLawyerLicenseRecord(data);


    /* پرونده استعلام‌های پروانه */

    const inquiry =
        createLawyerInquiryRecord();


    /* پرونده تغییرات وضعیت پروانه */

    const licenseChange =
        createLicenseChangeRecord();


    return {

        license,

        inquiry,

        licenseChange

    };

}


/* دریافت خلاصه سابقه حرفه‌ای */

function getLawyerRegistrationExperienceSummary(data) {

    if (
        !data ||
        !data.professionalExperience ||
        !data.professionalExperience.valid
    ) {

        return null;

    }

    if (
        typeof getProfessionalExperienceReport !== "function"
    ) {

        return null;

    }

    return getProfessionalExperienceReport(
        data.professionalExperience
    );

}


/* پاک‌سازی فیلدهای تاریخ هنگام انصراف */

function resetLawyerProfessionalDates() {

    const fields = [

        "internshipLicenseIssueDate",

        "internshipEndDate",

        "firstIssueDate",

        "lastRenewalDate",

        "expiryDate"

    ];

    fields.forEach(function (id) {

        const input =
            document.getElementById(id);

        if (input) {

            input.value = "";

        }

    });


    if (
        typeof updateLawyerInternshipFields === "function"
    ) {

        updateLawyerInternshipFields();

    }


    if (
        typeof updateLawyerRenewalField === "function"
    ) {

        updateLawyerRenewalField();

    }


    fields.forEach(function (id) {

        const input =
            document.getElementById(id);

        if (input) {

            input.dispatchEvent(

                new Event("change", {

                    bubbles: true

                })

            );

        }

    });


    if (
        typeof updateLawyerExperiencePreview === "function"
    ) {

        updateLawyerExperiencePreview();

    }

}