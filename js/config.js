// Central Platform Configuration
// Version 9.0.1

const PLATFORM_CONFIG = Object.freeze({

    name: "پلتفرم خدمات حقوقی",

    version: "9.0.1",

    mode: "demo",

    environmentTitle: "نسخه آزمایشی",

    locale: "fa-IR",

    calendar: "persian",

    currency: "تومان",

    timeZone: "Asia/Tehran",

    sessionDurationMinutes: 60,


    // تنظیمات اعتبار پروانه وکالت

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


    // هشدارهای تمدید پروانه

    licenseExpiryWarningDays: Object.freeze([

        90,

        60,

        30,

        15,

        7,

        1

    ]),


    // تنظیمات استعلام اعتبار پروانه

    licenseInquiry: Object.freeze({

        method: "semi-automatic",

        requireOnRegistration: true,

        requireOnRenewal: true,

        periodicInquiryEnabled: true,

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


    // تنظیمات محاسبه سابقه حرفه‌ای وکالت

    experience: Object.freeze({

        automaticCalculation: true,

        calculateFrom: "earliestVerifiedLicenseDate",

        includeInternshipPeriod: true,

        includeFullLawyerPeriod: true,

        internshipStartField: "internshipLicenseIssueDate",

        internshipEndField: "internshipEndDate",

        fullLawyerStartField: "firstIssueDate",

        fallbackToFirstIssueDate: true,

        requireProfessionalStartDate: false,

        allowManualExperienceEntry: false,

        includeYears: true,

        includeMonths: true,

        excludeVerifiedInactivePeriods: true,

        excludeUnauthorizedGapPeriods: true,

        excludeOverlappingPeriods: true,

        deductPeriodsWithoutClients: false,

        resetExperienceOnRenewal: false,

        requireStartDateVerification: true,

        requireInternshipDateVerification: true,

        requireFirstIssueDateVerification: true,

        requireInactivePeriodApproval: true,

        requireApprovalForDateChanges: true,

        displayInternshipExperience: true,

        displayFullLawyerExperience: true,

        displayTotalProfessionalExperience: true,

        useTotalExperienceInSearch: true,

        useTotalExperienceForBlueTick: true

    }),


    // معیارهای تیک آبی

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


    // تنظیمات هویت بصری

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


    // وضعیت امکانات عملیاتی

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


// دریافت نام پلتفرم

function getPlatformName() {

    return PLATFORM_CONFIG.name;

}


// دریافت شماره نسخه

function getPlatformVersion() {

    return "V" + PLATFORM_CONFIG.version;

}


// دریافت عنوان کامل نسخه

function getPlatformVersionTitle() {

    return PLATFORM_CONFIG.environmentTitle +

        " " +

        getPlatformVersion();

}


// بررسی وضعیت آزمایشی

function isPlatformDemo() {

    return PLATFORM_CONFIG.mode === "demo";

}


// دریافت تنظیمات اعتبار پروانه

function getLicenseConfig() {

    return PLATFORM_CONFIG.license;

}


// دریافت تنظیمات استعلام

function getLicenseInquiryConfig() {

    return PLATFORM_CONFIG.licenseInquiry;

}


// دریافت تنظیمات سابقه وکالت

function getExperienceConfig() {

    return PLATFORM_CONFIG.experience;

}


// دریافت معیارهای تیک آبی

function getBlueTickConfig() {

    return PLATFORM_CONFIG.blueTick;

}


// دریافت تنظیمات هویت بصری

function getBrandingConfig() {

    return PLATFORM_CONFIG.branding;

}


// به‌روزرسانی اطلاعات مشترک صفحات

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

        element.textContent =

            getPlatformVersionTitle();

    });

}


// اجرای تنظیمات هنگام بارگذاری صفحه

if (document.readyState === "loading") {

    document.addEventListener(

        "DOMContentLoaded",

        applyPlatformConfig

    );

} else {

    applyPlatformConfig();

}