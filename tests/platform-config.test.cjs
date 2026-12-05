"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const configSource = fs.readFileSync(path.join(__dirname, "../js/config.js"), "utf8");

// The contract is independent of the current values in config.js.
const contract = {
    string: [
        "name",
        "version",
        "mode",
        "environmentTitle",
        "locale",
        "calendar",
        "currency",
        "timeZone",
    ],
    number: [
        "sessionDurationMinutes",
    ],
    numberList: [
        "licenseExpiryWarningDays",
    ],
    consultation: {
        number: [
            "initialDurationMinutes",
            "warningBeforeEndMinutes",
        ],
        extension: {
            boolean: [
                "enabled",
                "allowDuringActiveSession",
                "allowAfterSessionEnd",
                "renewWindowAfterSuccessfulExtension",
                "requireLawyerApproval",
                "waitForLawyerAvailability",
                "allowFullResponseTimeAfterAvailability",
                "pauseResponseTimerOnOffline",
                "resetResponseTimerOnReconnect",
                "requireSuccessfulPayment",
                "resetPaymentTimerOnNavigation",
                "reserveLawyerCapacityDuringPayment",
                "pauseSessionTimerDuringExtension",
                "preventDuplicateRequests",
                "preventDuplicatePayments",
                "requireScheduleConflictCheck",
                "allowCancellationBeforePayment",
                "allowRetryWithinValidWindow",
                "preserveTrackingCode",
                "preserveConversationHistory",
                "readOnlyBetweenSessions",
                "excludeInactiveTimeFromDuration",
                "allowReopeningAfterFinalClosure",
                "retainExtensionHistory",
                "notifyLawyerOnRequest",
                "notifyCustomerOnApproval",
                "notifyCustomerOnRejection",
                "notifyCustomerOnExpiration",
            ],
            numberList: [
                "allowedDurationsMinutes",
            ],
            number: [
                "postSessionWindowMinutes",
                "lawyerResponseTimeoutSeconds",
                "paymentTimeoutSeconds",
            ],
            string: [
                "windowStartsFrom",
                "responseTimerStartsFrom",
                "availabilityDeadline",
                "paymentTimerStartsFrom",
            ],
        },
        review: {
            boolean: [
                "allowImmediatelyAfterSessionEnd",
                "preventReviewFromBlockingExtension",
                "allowEditAfterSuccessfulExtension",
                "preventDuplicateReviews",
            ],
        },
    },
    license: {
        boolean: [
            "requireValidLicense",
            "automaticExpiryControl",
            "deactivateOnExpiry",
            "deactivateOnSuspension",
            "deactivateOnRevocation",
            "requireRenewalApproval",
            "requireStatusChangeDeclaration",
            "allowRestrictedAccountAccess",
            "allowProfessionalAssistantAccess",
            "allowFinancialHistoryAccess",
            "showIndependentLicenseBadge",
            "requireFirstIssueDate",
            "requireExpiryDate",
            "requireLastRenewalDateIfRenewed",
            "allowNeverRenewed",
            "requireInternshipLicenseDateIfApplicable",
        ],
    },
    licenseInquiry: {
        string: [
            "method",
            "inquiryOnStatusChange",
            "inquiryOnComplaint",
        ],
        boolean: [
            "requireOnRegistration",
            "requireOnRenewal",
            "periodicInquiryEnabled",
            "dailyInquiryEnabled",
            "blockNewRequestsAfterGrace",
            "graceAppliesToLicenseExpiry",
            "graceAppliesToSuspension",
            "graceAppliesToRevocation",
            "requireAdminConfirmation",
            "retainInquiryHistory",
            "officialApiEnabled",
        ],
        number: [
            "periodicIntervalMonths",
            "warningBeforeDueDays",
            "gracePeriodDays",
        ],
    },
    experience: {
        boolean: [
            "automaticCalculation",
            "includeInternshipPeriod",
            "includeFullLawyerPeriod",
            "limitInternshipExperience",
            "uniformInternshipLimitForAllAuthorities",
            "countActualInternshipIfBelowLimit",
            "excludeExcessInternshipPeriod",
            "deductInactivePeriodsBeforeInternshipLimit",
            "retainActualInternshipDuration",
            "displayActualInternshipToAdmin",
            "displayCreditedInternshipExperience",
            "fallbackToFirstIssueDate",
            "requireProfessionalStartDate",
            "allowManualExperienceEntry",
            "includeYears",
            "includeMonths",
            "excludeVerifiedInactivePeriods",
            "excludeUnauthorizedGapPeriods",
            "excludeOverlappingPeriods",
            "deductPeriodsWithoutClients",
            "resetExperienceOnRenewal",
            "requireStartDateVerification",
            "requireInternshipDateVerification",
            "requireFirstIssueDateVerification",
            "requireInactivePeriodApproval",
            "requireApprovalForDateChanges",
            "displayInternshipExperience",
            "displayFullLawyerExperience",
            "displayTotalProfessionalExperience",
            "useTotalExperienceInSearch",
            "useTotalExperienceForBlueTick",
        ],
        string: [
            "calculateFrom",
            "internshipStartField",
            "internshipEndField",
            "fullLawyerStartField",
        ],
        number: [
            "maximumInternshipExperienceMonths",
        ],
    },
    blueTick: {
        boolean: [
            "enabled",
            "includeInternshipExperience",
            "requireVerifiedExperience",
            "requireCleanDisciplinaryRecord",
            "requireValidLicense",
            "dynamicEligibilityEvaluation",
            "requireAdminApproval",
            "automaticAward",
        ],
        number: [
            "minimumExperienceYears",
            "minimumCaseCount",
        ],
        string: [
            "experienceBasis",
        ],
        stringList: [
            "acceptedDegrees",
        ],
    },
    branding: {
        boolean: [
            "finalized",
            "logoFinalized",
            "iconsFinalized",
            "platformNameFinalized",
        ],
        string: [
            "primaryColor",
            "secondaryColor",
            "backgroundColor",
            "iconMode",
        ],
    },
    features: {
        boolean: [
            "realPayments",
            "realLegalServices",
            "realDocumentUpload",
            "automaticExperience",
            "licenseExpiryMonitoring",
            "periodicInquiryScheduling",
            "officialLicenseInquiry",
            "automaticBlueTickAward",
            "professionalAssistant",
            "artificialIntelligence",
        ],
    },
};

const validValue = {
    string: value => typeof value === "string" && value.trim().length > 0,
    boolean: value => typeof value === "boolean",
    number: value => Number.isSafeInteger(value) && value >= 0,
    numberList: value => Array.isArray(value) && value.length > 0 &&
        value.every(item => Number.isSafeInteger(item) && item > 0),
    stringList: value => Array.isArray(value) && value.length > 0 &&
        value.every(item => ["bachelor", "master", "doctorate"].includes(item))
};

function validateStructure(config, schema = contract, prefix = "") {
    if (!config || typeof config !== "object" || Array.isArray(config)) {
        return [prefix || "PLATFORM_CONFIG"];
    }

    return Object.entries(schema).flatMap(([key, fields]) => {
        if (Object.hasOwn(validValue, key)) {
            return fields.filter(field =>
                !Object.hasOwn(config, field) || !validValue[key](config[field])
            ).map(field => prefix + field);
        }
        return validateStructure(Object.hasOwn(config, key) ? config[key] : undefined,
            fields, prefix + key + ".");
    }).map(field => field.replace(/\.$/, ""));
}

const checkBlueTick = vm.runInNewContext(configSource + "\ngetInvalidBlueTickSettings");

function validate(config) {
    const issues = validateStructure(config);
    if (issues.length) return issues;

    issues.push(...checkBlueTick(config.blueTick));
    const { consultation, licenseInquiry, experience, branding, features } = config;
    const { extension } = consultation;
    const supported = [
        ["mode", config.mode, "demo"],
        ["locale", config.locale, "fa-IR"],
        ["calendar", config.calendar, "persian"],
        ["consultation.extension.windowStartsFrom", extension.windowStartsFrom, "latestSessionEnd"],
        ["consultation.extension.responseTimerStartsFrom", extension.responseTimerStartsFrom, "lawyerAvailable"],
        ["consultation.extension.availabilityDeadline", extension.availabilityDeadline, "postSessionWindowEnd"],
        ["consultation.extension.paymentTimerStartsFrom", extension.paymentTimerStartsFrom, "lawyerApproval"],
        ["licenseInquiry.method", licenseInquiry.method, "semi-automatic"],
        ["licenseInquiry.inquiryOnStatusChange", licenseInquiry.inquiryOnStatusChange, "when-required"],
        ["licenseInquiry.inquiryOnComplaint", licenseInquiry.inquiryOnComplaint, "when-required"],
        ["experience.calculateFrom", experience.calculateFrom, "earliestVerifiedLicenseDate"],
        ["experience.internshipStartField", experience.internshipStartField, "internshipLicenseIssueDate"],
        ["experience.internshipEndField", experience.internshipEndField, "internshipEndDate"],
        ["experience.fullLawyerStartField", experience.fullLawyerStartField, "firstIssueDate"],
        ["branding.iconMode", branding.iconMode, "temporary"]
    ];
    for (const [field, value, expected] of supported) {
        if (value !== expected) issues.push(field);
    }

    if (!/^\d+\.\d+\.\d+$/.test(config.version)) issues.push("version");
    try {
        new Intl.DateTimeFormat(config.locale, { timeZone: config.timeZone });
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        issues.push("timeZone");
    }

    for (const key of ["primaryColor", "secondaryColor", "backgroundColor"]) {
        if (!/^#[0-9a-f]{6}$/i.test(branding[key])) issues.push("branding." + key);
    }

    const positiveDurations = [
        ["sessionDurationMinutes", config.sessionDurationMinutes, 60000],
        ["consultation.initialDurationMinutes", consultation.initialDurationMinutes, 60000],
        ["consultation.extension.postSessionWindowMinutes", extension.postSessionWindowMinutes, 60000],
        ["consultation.extension.lawyerResponseTimeoutSeconds", extension.lawyerResponseTimeoutSeconds, 1000],
        ["consultation.extension.paymentTimeoutSeconds", extension.paymentTimeoutSeconds, 1000],
        ["licenseInquiry.periodicIntervalMonths", licenseInquiry.periodicIntervalMonths, 1]
    ];
    for (const [field, value, scale] of positiveDurations) {
        if (value < 1 || !Number.isSafeInteger(value * scale)) issues.push(field);
    }

    if (consultation.initialDurationMinutes > 0 &&
        consultation.warningBeforeEndMinutes >= consultation.initialDurationMinutes) {
        issues.push("consultation.warningBeforeEndMinutes");
    }
    if (config.sessionDurationMinutes > 0 && consultation.initialDurationMinutes > 0 &&
        config.sessionDurationMinutes !== consultation.initialDurationMinutes) {
        issues.push("sessionDurationMinutes");
    }

    if (new Set(extension.allowedDurationsMinutes).size !== extension.allowedDurationsMinutes.length ||
        extension.allowedDurationsMinutes.some(minutes => ![15, 30].includes(minutes))) {
        issues.push("consultation.extension.allowedDurationsMinutes");
    }
    if (new Set(config.licenseExpiryWarningDays).size !== config.licenseExpiryWarningDays.length) {
        issues.push("licenseExpiryWarningDays");
    }
    if (extension.enabled && !extension.allowDuringActiveSession && !extension.allowAfterSessionEnd) {
        issues.push("consultation.extension.enabled");
    }
    for (const key of ["realPayments", "realLegalServices", "realDocumentUpload", "automaticBlueTickAward"]) {
        if (features[key]) issues.push("features." + key);
    }

    return issues;
}

function loadConfig(source = configSource) {
    return vm.runInNewContext(source + "\nPLATFORM_CONFIG", {
        document: { readyState: "loading", addEventListener() {} }
    });
}

test("the real central config meets the contract", () => {
    const failures = validate(loadConfig());
    assert.deepEqual(failures, [], "Invalid central settings: " + failures.join(", "));
});

function checkInvalidSettings(original, schema, keys = []) {
    const invalid = {
        string: "", boolean: "false", number: -1,
        numberList: [], stringList: ["unknown"]
    };
    for (const [group, fields] of Object.entries(schema)) {
        if (!Object.hasOwn(validValue, group)) {
            const copy = structuredClone(original);
            const parent = keys.reduce((value, key) => value[key], copy);
            delete parent[group];
            assert.deepEqual(Array.from(validate(copy)), [[...keys, group].join(".")]);
            checkInvalidSettings(original, fields, [...keys, group]);
            continue;
        }
        for (const field of fields) {
            const copy = structuredClone(original);
            const parent = keys.reduce((value, key) => value[key], copy);
            const expected = [[...keys, field].join(".")];
            parent[field + "Renamed"] = parent[field];
            delete parent[field];
            assert.deepEqual(Array.from(validate(copy)), expected);
            parent[field] = invalid[group];
            assert.deepEqual(Array.from(validate(copy)), expected);
        }
    }
}

test("missing sections, renamed keys and invalid values report their paths", () => {
    checkInvalidSettings(loadConfig(), contract);
});

function loadBlueTick(source = configSource) {
    const context = vm.createContext({
        document: { readyState: "loading", addEventListener() {} },
        window: { addEventListener() {} }
    });

    vm.runInContext(source, context);
    for (const file of ["lawyer-experience", "lawyer-verification", "lawyer-dashboard"]) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file + ".js"), "utf8"), context);
    }

    // Isolate qualification policy from the license and inquiry fixtures.
    vm.runInContext(`
        const canProvideServicesByLicense = () => true;
        const getLicenseRemainingDays = () => 100;
        const canAcceptRequestsByInquiry = () => true;
        const hasBlockingLicenseChangeReport = () => false;
        const getLawyerLicenseReport = () => ({ status: "valid", title: "License fixture" });
        const getLawyerInquiryReport = () => ({ status: "current", title: "Inquiry fixture" });
        const application = {
            degree: "master",
            disciplinaryHistory: "no",
            professionalExperience: { valid: true, verified: true, totalMonths: 60 },
            license: {},
            inquiry: {},
            licenseChange: { reports: [] },
            verification: { status: "approved", professionalVerified: true, blueTickAwarded: true }
        };
        dashboardLawyer = application;
    `, context);

    return expression => vm.runInContext(expression, context);
}

function replaceBlueTick(source, search, replacement) {
    const start = source.indexOf("blueTick: Object.freeze({");
    const end = source.indexOf("    }),", start);
    const section = source.slice(start, end);
    assert.ok(section.includes(search), "Blue tick setting missing from fixture: " + search);
    return source.slice(0, start) + section.replace(search, replacement) + source.slice(end);
}

for (const threshold of [150, 200]) {
    test("real getter and award boundary at " + threshold + " cases", () => {
        const source = threshold === 150 ? configSource : replaceBlueTick(
            configSource, "minimumCaseCount: 150", "minimumCaseCount: 200"
        );
        const run = loadBlueTick(source);
        assert.equal(run("getBlueTickConfig().minimumCaseCount"), threshold);
        assert.equal(run("getBlueTickRequirements().minimumCases"), threshold);
        for (const count of [149, 150, 199, 200]) {
            assert.equal(run(`evaluateBlueTick({ ...application, caseCount: ${count} }).awarded`),
                count >= threshold, `${count} cases at threshold ${threshold}`);
        }
    });
}

const invalidBlueTick = {
    absent: replaceBlueTick(configSource, "minimumCaseCount: 150,", ""),
    renamed: replaceBlueTick(configSource, "minimumCaseCount: 150", "minimumCases: 150"),
    undefined: replaceBlueTick(configSource, "minimumCaseCount: 150", "minimumCaseCount: undefined"),
    null: replaceBlueTick(configSource, "minimumCaseCount: 150", "minimumCaseCount: null"),
    unsafe: replaceBlueTick(configSource, "minimumCaseCount: 150", "minimumCaseCount: 9007199254740992"),
    missingSection: configSource.replace("blueTick: Object.freeze({", "blueTickRenamed: Object.freeze({"),
    invalidVerificationFlag: replaceBlueTick(configSource,
        "requireVerifiedExperience: true", 'requireVerifiedExperience: "true"')
};

for (const [name, source] of Object.entries(invalidBlueTick)) {
    test("invalid blue tick settings preserve dashboard reports: " + name, () => {
        const run = loadBlueTick(source);
        assert.equal(run("getBlueTickRequirements().configurationValid"), false);
        assert.equal(run("evaluateBlueTick({ ...application, caseCount: 200 }).awarded"), false);
        assert.equal(run("meetsBlueTickExperience(application.professionalExperience)"), false);
        assert.equal(run("getDashboardReports().license.status"), "valid");
        assert.equal(run("getDashboardReports().inquiry.status"), "current");
    });
}

test("disabled blue tick is a valid configuration that cannot award a badge", () => {
    const run = loadBlueTick(replaceBlueTick(configSource, "enabled: true", "enabled: false"));
    assert.equal(run("getBlueTickRequirements().configurationValid"), true);
    assert.equal(run("evaluateBlueTick({ ...application, caseCount: 200 }).awarded"), false);
});

test("every central blue tick policy is required by the award decision", () => {
    for (const [key, value] of Object.entries(loadConfig().blueTick)) {
        const missing = { ...loadConfig().blueTick };
        delete missing[key];
        assert.deepEqual(Array.from(checkBlueTick(missing)), ["blueTick." + key]);

        const pattern = new RegExp(`^([ \\t]*)${key}:`, "m");
        const invalid = typeof value === "boolean" ? '"invalid"' :
            typeof value === "number" ? "-1" : "null";
        const start = configSource.indexOf("blueTick: Object.freeze({");
        const end = configSource.indexOf("    }),", start);
        const section = configSource.slice(start, end);
        const malformed = key === "acceptedDegrees"
            ? section.replace('"master"', '"invalid"')
            : section.replace(new RegExp(`(^[ \\t]*${key}:)[^,\\n]*(?=,|\\n)`, "m"), `$1 ${invalid}`);
        for (const changed of [section.replace(pattern, `$1${key}Renamed:`), malformed]) {
            assert.notEqual(changed, section, key);
            const run = loadBlueTick(configSource.slice(0, start) + changed + configSource.slice(end));
            assert.equal(run("getBlueTickRequirements().configurationValid"), false, key);
            assert.equal(run("evaluateBlueTick({...application, caseCount:200}).awarded"), false, key);
        }
    }
});

test("valid experience can be evaluated without the verification module", () => {
    const context = vm.createContext({});
    vm.runInContext(configSource, context);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/lawyer-experience.js"), "utf8"), context);
    assert.equal(vm.runInContext(
        "meetsBlueTickExperience({valid:true, verified:true, totalMonths:60})", context), true);
});

test("central contract rejects unsupported values and inconsistent timing", () => {
    const config = structuredClone(loadConfig());
    config.mode = "typo";
    config.consultation.initialDurationMinutes = 0;
    config.consultation.extension.paymentTimeoutSeconds = 0;
    config.branding.primaryColor = "not-a-color";
    assert.deepEqual(validate(config).sort(), [
        "branding.primaryColor", "consultation.extension.paymentTimeoutSeconds",
        "consultation.initialDurationMinutes", "mode"
    ]);
    const timing = structuredClone(loadConfig());
    timing.consultation.warningBeforeEndMinutes = timing.consultation.initialDurationMinutes;
    assert.deepEqual(validate(timing), ["consultation.warningBeforeEndMinutes"]);
});
