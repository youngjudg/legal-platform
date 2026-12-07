"use strict";

// Platform Central Configuration
// Version 9.0.2

const PLATFORM_CONFIG = Object.freeze({

    name: "پلتفرم خدمات حقوقی",

    version: "9.0.2",

    mode: "demo",

    environmentTitle: "نسخه آزمایشی",

    locale: "fa-IR",

    calendar: "persian",

    currency: "تومان",

    timeZone: "Asia/Tehran",

    sessionDurationMinutes: 30,


    /* تنظیمات مرکزی مشاوره */

    consultation: Object.freeze({

        initialDurationMinutes: 30,

        warningBeforeEndMinutes: 5,

        extension: Object.freeze({

            enabled: true,

            allowedDurationsMinutes: Object.freeze([
                15, 30
            ]),

            allowDuringActiveSession: true,

            allowAfterSessionEnd: true,

            postSessionWindowMinutes: 60,

            windowStartsFrom: "latestSessionEnd",

            renewWindowAfterSuccessfulExtension: true,

            requireLawyerApproval: true,

            lawyerResponseTimeoutSeconds: 60,

            responseTimerStartsFrom: "lawyerAvailable",

            waitForLawyerAvailability: true,

            availabilityDeadline: "postSessionWindowEnd",

            allowFullResponseTimeAfterAvailability: true,

            pauseResponseTimerOnOffline: false,

            resetResponseTimerOnReconnect: false,

            requireSuccessfulPayment: true,

            paymentTimeoutSeconds: 300,

            paymentTimerStartsFrom: "lawyerApproval",

            resetPaymentTimerOnNavigation: false,

            reserveLawyerCapacityDuringPayment: true,

            pauseSessionTimerDuringExtension: false,

            preventDuplicateRequests: true,

            preventDuplicatePayments: true,

            requireScheduleConflictCheck: true,

            allowCancellationBeforePayment: true,

            allowRetryWithinValidWindow: true,

            preserveTrackingCode: true,

            preserveConversationHistory: true,

            readOnlyBetweenSessions: true,

            excludeInactiveTimeFromDuration: true,

            allowReopeningAfterFinalClosure: false,

            retainExtensionHistory: true,

            notifyLawyerOnRequest: true,

            notifyCustomerOnApproval: true,

            notifyCustomerOnRejection: true,

            notifyCustomerOnExpiration: true

        }),

        review: Object.freeze({

            allowImmediatelyAfterSessionEnd: true,

            preventReviewFromBlockingExtension: true,

            allowEditAfterSuccessfulExtension: true,

            preventDuplicateReviews: true

        })

    }),


    /* مدیریت اعتبار پروانه وکالت */

    license: Object.freeze({

        requireValidLicense: true,

        automaticExpiryControl: true,

        deactivateOnExpiry: true,

        deactivateOnSuspension: true,

        deactivateOnRevocation: true,

        requireRenewalApproval: true,

        requireStatusChangeDeclaration: true,

        allowRestrictedAccountAccess: true,

        allowProfessionalAssistantAccess: true,

        allowFinancialHistoryAccess: true,

        showIndependentLicenseBadge: false,

        requireFirstIssueDate: true,

        requireExpiryDate: true,

        requireLastRenewalDateIfRenewed: true,

        allowNeverRenewed: true,

        requireInternshipLicenseDateIfApplicable: true

    }),


    /* زمان‌بندی هشدار انقضای پروانه */

    licenseExpiryWarningDays: Object.freeze([

        90, 60, 30, 15, 7, 1

    ]),


    /* استعلام اعتبار پروانه وکالت */

    licenseInquiry: Object.freeze({

        method: "semi-automatic",

        requireOnRegistration: true,

        requireOnRenewal: true,

        periodicInquiryEnabled: false,

        periodicIntervalMonths: 3,

        dailyInquiryEnabled: false,

        warningBeforeDueDays: 7,

        gracePeriodDays: 7,

        blockNewRequestsAfterGrace: true,

        graceAppliesToLicenseExpiry: false,

        graceAppliesToSuspension: false,

        graceAppliesToRevocation: false,

        inquiryOnStatusChange: "when-required",

        inquiryOnComplaint: "when-required",

        requireAdminConfirmation: true,

        retainInquiryHistory: true,

        officialApiEnabled: false

    }),


    /* محاسبه سابقه حرفه‌ای وکالت */

    experience: Object.freeze({

        automaticCalculation: true,

        calculateFrom: "earliestVerifiedLicenseDate",

        includeInternshipPeriod: true,

        includeFullLawyerPeriod: true,


        /* سیاست احتساب دوران کارآموزی */

        limitInternshipExperience: true,

        maximumInternshipExperienceMonths: 18,

        uniformInternshipLimitForAllAuthorities: true,

        countActualInternshipIfBelowLimit: true,

        excludeExcessInternshipPeriod: true,

        deductInactivePeriodsBeforeInternshipLimit: true,

        retainActualInternshipDuration: true,

        displayActualInternshipToAdmin: true,

        displayCreditedInternshipExperience: true,


        /* تاریخ‌های مبنای محاسبه */

        internshipStartField: "internshipLicenseIssueDate",

        internshipEndField: "internshipEndDate",

        fullLawyerStartField: "firstIssueDate",

        fallbackToFirstIssueDate: true,

        requireProfessionalStartDate: false,

        allowManualExperienceEntry: false,

        includeYears: true,

        includeMonths: true,


        /* دوره‌های غیرقابل احتساب */

        excludeVerifiedInactivePeriods: true,

        excludeUnauthorizedGapPeriods: true,

        excludeOverlappingPeriods: true,

        deductPeriodsWithoutClients: false,

        resetExperienceOnRenewal: false,


        /* تأیید سوابق توسط مدیریت */

        requireStartDateVerification: true,

        requireInternshipDateVerification: true,

        requireFirstIssueDateVerification: true,

        requireInactivePeriodApproval: true,

        requireApprovalForDateChanges: true,


        /* نمایش و کاربرد سابقه حرفه‌ای */

        displayInternshipExperience: true,

        displayFullLawyerExperience: true,

        displayTotalProfessionalExperience: true,

        useTotalExperienceInSearch: true,

        useTotalExperienceForBlueTick: true

    }),


    /* شرایط دریافت تیک آبی */

    blueTick: Object.freeze({

        enabled: true,

        minimumExperienceYears: 5,

        experienceBasis: "totalProfessionalExperience",

        includeInternshipExperience: true,

        requireVerifiedExperience: true,

        minimumCaseCount: 150,

        acceptedDegrees: Object.freeze([

            "master",

            "doctorate"

        ]),

        requireCleanDisciplinaryRecord: true,

        requireValidLicense: true,

        dynamicEligibilityEvaluation: true,

        requireAdminApproval: true,

        automaticAward: false

    }),


    /* هویت بصری پلتفرم */

    branding: Object.freeze({

        finalized: false,

        logoFinalized: false,

        iconsFinalized: false,

        platformNameFinalized: false,

        primaryColor: "#183153",

        secondaryColor: "#c5a059",

        backgroundColor: "#f3f5f9",

        iconMode: "temporary"

    }),


    /* وضعیت عملیاتی امکانات */

    features: Object.freeze({

        realPayments: false,

        realLegalServices: false,

        realDocumentUpload: false,

        automaticExperience: false,

        licenseExpiryMonitoring: false,

        periodicInquiryScheduling: false,

        officialLicenseInquiry: false,

        automaticBlueTickAward: false,

        professionalAssistant: false,

        artificialIntelligence: false

    })

});


/* توابع عمومی تنظیمات پلتفرم */

function getPlatformName() {

    return PLATFORM_CONFIG.name;

}


function getPlatformVersion() {

    return "V" + PLATFORM_CONFIG.version;

}


function getPlatformVersionTitle() {

    return PLATFORM_CONFIG.environmentTitle +

        " " +

        getPlatformVersion();

}


function isPlatformDemo() {

    return PLATFORM_CONFIG.mode === "demo";

}


function getLicenseConfig() {

    return PLATFORM_CONFIG.license;

}


function getLicenseInquiryConfig() {

    return PLATFORM_CONFIG.licenseInquiry;

}


function getExperienceConfig() {

    return PLATFORM_CONFIG.experience;

}


function getBlueTickConfig() {

    return PLATFORM_CONFIG.blueTick;

}


// Shared by the browser evaluators and the configuration contract test.
function getInvalidBlueTickSettings(config) {
    if (!config || typeof config !== "object" || Array.isArray(config)) {
        return ["blueTick"];
    }

    const nonNegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
    const required = {
        enabled: value => typeof value === "boolean",
        minimumExperienceYears: value =>
            nonNegativeInteger(value) && Number.isSafeInteger(value * 12),
        experienceBasis: value => value === "totalProfessionalExperience",
        includeInternshipExperience: value => value === true,
        requireVerifiedExperience: value => value === true,
        minimumCaseCount: nonNegativeInteger,
        acceptedDegrees: value => Array.isArray(value) && value.length > 0 &&
            new Set(value).size === value.length &&
            value.every(degree => ["bachelor", "master", "doctorate"].includes(degree)),
        requireCleanDisciplinaryRecord: value => value === true,
        requireValidLicense: value => value === true,
        dynamicEligibilityEvaluation: value => value === true,
        requireAdminApproval: value => value === true,
        automaticAward: value => value === false
    };

    return Object.entries(required)
        .filter(([key, check]) => !Object.hasOwn(config, key) || !check(config[key]))
        .map(([key]) => "blueTick." + key);
}


function getBrandingConfig() {

    return PLATFORM_CONFIG.branding;

}


/* توابع تنظیمات مرکزی مشاوره */

function getConsultationConfig() {

    return PLATFORM_CONFIG.consultation;

}


function getConsultationDurationMinutes() {

    return getConsultationConfig()
        .initialDurationMinutes;

}


function getConsultationWarningMinutes() {

    return getConsultationConfig()
        .warningBeforeEndMinutes;

}


function getConsultationExtensionConfig() {

    return getConsultationConfig().extension;

}


function getConsultationReviewConfig() {

    return getConsultationConfig().review;

}


function getAllowedExtensionDurations() {

    return getConsultationExtensionConfig()
        .allowedDurationsMinutes.slice();

}


function getPostSessionExtensionWindowMinutes() {

    return getConsultationExtensionConfig()
        .postSessionWindowMinutes;

}


function getExtensionResponseTimeoutSeconds() {

    return getConsultationExtensionConfig()
        .lawyerResponseTimeoutSeconds;

}


function getExtensionPaymentTimeoutSeconds() {

    return getConsultationExtensionConfig()
        .paymentTimeoutSeconds;

}


/* دریافت سقف سابقه قابل احتساب کارآموزی */

function getMaximumInternshipExperienceMonths() {

    return PLATFORM_CONFIG.experience

        .maximumInternshipExperienceMonths;

}


/* اعمال تنظیمات در صفحات پلتفرم */

function applyPlatformConfig() {

    document.querySelectorAll(

        "[data-platform-name]"

    ).forEach(element => {

        element.textContent = getPlatformName();

    });


    document.querySelectorAll(

        "[data-platform-version]"

    ).forEach(element => {

        element.textContent = getPlatformVersion();

    });


    document.querySelectorAll(

        "[data-platform-version-title]"

    ).forEach(element => {

        element.textContent = getPlatformVersionTitle();

    });

}


if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", applyPlatformConfig);
    } else {
        applyPlatformConfig();
    }
}

// END config.js V9.0.2
