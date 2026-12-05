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

function validate(config, schema = contract, prefix = "") {
    if (!config || typeof config !== "object" || Array.isArray(config)) {
        return [prefix || "PLATFORM_CONFIG"];
    }

    return Object.entries(schema).flatMap(([key, fields]) => {
        if (Object.hasOwn(validValue, key)) {
            return fields.filter(field =>
                !Object.hasOwn(config, field) || !validValue[key](config[field])
            ).map(field => prefix + field);
        }
        return validate(Object.hasOwn(config, key) ? config[key] : undefined,
            fields, prefix + key + ".");
    }).map(field => field.replace(/\.$/, ""));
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
