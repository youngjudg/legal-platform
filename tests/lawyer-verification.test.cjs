"use strict";

// Platform Quality Check V4.4
// Dedicated Lawyer Verification Tests

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const context = vm.createContext({
    console,
    Intl,
    Date,
    Math
});

function load(file){
    const source = fs.readFileSync(
        path.join(root, file),
        "utf8"
    );

    vm.runInContext(source, context, {
        filename: file
    });
}

// Load verification module

load("js/config.js");
load("js/lawyer-verification.js");

// Create isolated test environment

vm.runInContext(`

var testConfig;

function resetSettings(){
    testConfig = {
        ...PLATFORM_CONFIG.blueTick,
        enabled: true,
        requireVerifiedExperience: true,
        minimumExperienceYears: 5,
        minimumCaseCount: 150,
        acceptedDegrees: [
            "master",
            "doctorate"
        ]
    };
}

function getBlueTickConfig(){
    return testConfig;
}

function calculateProfessionalExperience(data){
    return data.professionalExperience || null;
}

function getLicenseRemainingDays(expiryDate){
    if(expiryDate === "2099-01-01"){
        return 10000;
    }

    if(expiryDate === "2000-01-01"){
        return -10000;
    }

    return null;
}

function canProvideServicesByLicense(license){
    return !!license &&
        license.verified === true &&
        license.status === "valid" &&
        getLicenseRemainingDays(
            license.expiryDate
        ) >= 0 &&
        getLicenseRemainingDays(
            license.expiryDate
        ) !== null;
}

function canAcceptRequestsByInquiry(
    inquiry,
    license
){
    return !!inquiry &&
        inquiry.valid === true &&
        canProvideServicesByLicense(license);
}

function hasBlockingLicenseChangeReport(record){
    return record.reports.some(
        item => item.affectsEligibility === true
    );
}

function makeApplication(){
    return {
        degree: "master",
        caseCount: 150,
        disciplinaryHistory: "no",

        professionalExperience: {
            valid: true,
            verified: true,
            totalMonths: 60
        },

        license: {
            status: "valid",
            verified: true,
            expiryDate: "2099-01-01"
        },

        inquiry: {
            valid: true
        },

        licenseChange: {
            reports: []
        },

        verification: {
            status: "approved",
            professionalVerified: true,
            blueTickAwarded: true
        },

        demo: true
    };
}

resetSettings();

`, context);

// Test runner

let passed = 0;
let failed = 0;

function test(name, code){
    try {
        vm.runInContext(
            "resetSettings();",
            context
        );

        const result = vm.runInContext(
            code,
            context
        );

        assert.equal(result, true);

        passed++;

        console.log("PASS: " + name);

    } catch(error){

        failed++;

        console.error(
            "FAIL: " + name
        );

        console.error(error.message);
    }
}

// TEST 01
// Dynamic experience threshold

test("Dynamic experience threshold", `
(()=>{
    const data = makeApplication();

    if(!evaluateBlueTick(data).awarded){
        return false;
    }

    testConfig.minimumExperienceYears = 6;

    if(evaluateBlueTick(data).eligible){
        return false;
    }

    data.professionalExperience.totalMonths = 72;

    return evaluateBlueTick(data).awarded;
})()
`);

// TEST 02
// Dynamic case count threshold

test("Dynamic case count threshold", `
(()=>{
    const data = makeApplication();

    testConfig.minimumCaseCount = 200;

    if(evaluateBlueTick(data).eligible){
        return false;
    }

    data.caseCount = 200;

    return evaluateBlueTick(data).awarded;
})()
`);

// TEST 03
// Dynamic accepted degrees

test("Dynamic accepted degrees", `
(()=>{
    const data = makeApplication();

    testConfig.acceptedDegrees = [
        "doctorate"
    ];

    if(evaluateBlueTick(data).eligible){
        return false;
    }

    data.degree = "doctorate";

    return evaluateBlueTick(data).awarded;
})()
`);

// TEST 04
// Dynamic degree title

test("Dynamic degree title", `
(()=>{
    const data = makeApplication();

    testConfig.acceptedDegrees = [
        "doctorate"
    ];

    const result = evaluateBlueTick(data);

    return result.criteria[1].title.includes(
        "دکتری"
    ) &&
    !result.criteria[1].title.includes(
        "کارشناسی ارشد"
    );
})()
`);

// TEST 05
// Invalid central configuration

test("Invalid central configuration", `
(()=>{
    const invalidValues = [
        -1,
        NaN,
        Infinity,
        2.5,
        "150",
        true
    ];

    for(const value of invalidValues){

        resetSettings();

        testConfig.minimumCaseCount = value;

        let result = evaluateBlueTick(
            makeApplication()
        );

        if(result.configurationValid ||
           result.awarded){
            return false;
        }

        resetSettings();

        testConfig.minimumExperienceYears = value;

        result = evaluateBlueTick(
            makeApplication()
        );

        if(result.configurationValid ||
           result.awarded){
            return false;
        }
    }

    for(const degrees of [
        [],
        ["unknown"],
        "master"
    ]){
        resetSettings();

        testConfig.acceptedDegrees = degrees;

        const result = evaluateBlueTick(
            makeApplication()
        );

        if(result.configurationValid ||
           result.awarded){
            return false;
        }
    }

    resetSettings();

    testConfig.enabled = "true";

    const result = evaluateBlueTick(
        makeApplication()
    );

    return !result.configurationValid &&
        !result.awarded;
})()
`);

// TEST 06
// Invalid case count

test("Invalid case count", `
(()=>{
    const invalidValues = [
        -1,
        149,
        150.5,
        NaN,
        Infinity,
        "",
        " ",
        "abc",
        "1e3",
        "0xFF",
        true,
        null,
        undefined,
        []
    ];

    for(const value of invalidValues){

        const data = makeApplication();

        data.caseCount = value;

        if(evaluateBlueTick(data).eligible){
            return false;
        }
    }

    const data = makeApplication();

    data.caseCount = "150";

    return evaluateBlueTick(data).awarded;
})()
`);

// TEST 07
// Disabled blue tick

test("Disabled blue tick configuration", `
(()=>{
    const data = makeApplication();

    testConfig.enabled = false;

    const result = evaluateBlueTick(data);

    return !result.eligible &&
        !result.awarded &&
        result.status === "inactive";
})()
`);

// TEST 08
// Management approval

test("Management approval is required", `
(()=>{
    const data = makeApplication();

    data.verification.blueTickAwarded = false;

    const result = evaluateBlueTick(data);

    return result.eligible &&
        result.verified &&
        !result.awarded &&
        result.status === "pending";
})()
`);

// TEST 09
// Expired license

test("Expired license disables blue tick", `
(()=>{
    const data = makeApplication();

    data.license.expiryDate = "2000-01-01";

    const result = evaluateBlueTick(data);

    return !result.awarded &&
        result.status === "inactive" &&
        !hasLawyerBlueTick(data);
})()
`);

// TEST 10
// Restricted license statuses

test("Restricted license disables blue tick", `
(()=>{
    const statuses = [
        "expired",
        "suspended",
        "revoked",
        "deposited",
        "prohibited",
        "restricted"
    ];

    for(const status of statuses){

        const data = makeApplication();

        data.license.status = status;

        const result = evaluateBlueTick(data);

        if(result.awarded ||
           result.status !== "inactive" ||
           hasLawyerBlueTick(data)){
            return false;
        }
    }

    return true;
})()
`);

// TEST 11
// Invalid inquiry

test("Valid inquiry is required", `
(()=>{
    const data = makeApplication();

    data.inquiry.valid = false;

    const result = evaluateBlueTick(data);

    return !result.awarded &&
        !result.verified &&
        result.status === "inactive";
})()
`);

// TEST 12
// Blocking license change reports

test("Blocking license change report", `
(()=>{
    const data = makeApplication();

    data.licenseChange.reports.push({
        affectsEligibility: false
    });

    if(!evaluateBlueTick(data).awarded){
        return false;
    }

    data.licenseChange.reports.push({
        affectsEligibility: true
    });

    const result = evaluateBlueTick(data);

    return !result.awarded &&
        !result.verified &&
        !hasLawyerBlueTick(data) &&
        !meetsLawyerServiceRequirements(data);
})()
`);

// TEST 13
// Incomplete application

test("Incomplete application is rejected", `
(()=>{
    const requiredFields = [
        "professionalExperience",
        "license",
        "inquiry",
        "licenseChange",
        "verification"
    ];

    for(const field of requiredFields){

        const data = makeApplication();

        delete data[field];

        if(evaluateBlueTick(data).awarded){
            return false;
        }
    }

    const data = makeApplication();

    data.professionalExperience.verified = false;

    if(evaluateBlueTick(data).awarded){
        return false;
    }

    const unapproved = makeApplication();

    unapproved.verification.status = "pending";

    if(evaluateBlueTick(unapproved).awarded){
        return false;
    }

    const malformed = makeApplication();

    malformed.licenseChange = {};

    return !evaluateBlueTick(malformed).awarded;
})()
`);

// TEST 14
// Consistency of verification functions

test("Verification function consistency", `
(()=>{
    const data = makeApplication();

    function consistent(application){

        const evaluation = evaluateBlueTick(
            application,
            {refreshExperience: true}
        );

        const status = getLawyerBlueTickStatus(
            application
        );

        const hasTick = hasLawyerBlueTick(
            application
        );

        return evaluation.awarded === status.awarded &&
            status.awarded === hasTick &&
            evaluation.status === status.status;
    }

    if(!consistent(data) ||
       !hasLawyerBlueTick(data)){
        return false;
    }

    data.licenseChange.reports.push({
        affectsEligibility: true
    });

    return consistent(data) &&
        !hasLawyerBlueTick(data);
})()
`);

// TEST 15
// Demo restrictions

test("Real services remain disabled", `
(()=>{
    const data = makeApplication();

    return meetsLawyerServiceRequirements(data) &&
        hasLawyerBlueTick(data) &&
        canLawyerProvideServices(data) === false &&
        canLawyerProvideServices(null) === false;
})()
`);

// Final report

console.log("");
console.log("====================================");
console.log("Lawyer Verification Quality Report");
console.log("Version: V4.4");
console.log("====================================");
console.log("Total tests: " + (passed + failed));
console.log("Passed: " + passed);
console.log("Failed: " + failed);
console.log("====================================");

if(failed > 0){
    console.error(
        "Lawyer verification quality check FAILED."
    );

    process.exitCode = 1;

} else {

    console.log(
        "All 15 lawyer verification tests PASSED."
    );
}

// END lawyer-verification.test.cjs V4.4
