"use strict";

// Consultation Quality Check
// Version 4.7

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

let passed = 0;
let failed = 0;


/* خواندن فایل‌های پروژه */

function readFile(file) {

    return fs.readFileSync(
        path.join(root, file),
        "utf8"
    );
}


/* اجرای آزمون */

function test(title, callback) {

    try {

        callback();

        passed++;

        console.log("PASS: " + title);

    } catch (error) {

        failed++;

        console.error("FAIL: " + title);

        console.error(error.message);
    }
}


/* استخراج نسخه ماژول جاوااسکریپت */

function extractModuleVersion(source) {

    const matches = Array.from(

        source.matchAll(
            /^\/\/ Version (\d+(?:\.\d+)+)\s*$/gm
        )
    );

    assert.equal(

        matches.length,

        1,

        "Missing or duplicate module version"
    );

    return matches[0][1];
}


/* استخراج نسخه ارجاع HTML */

function extractHtmlReferenceVersion(
    source,
    moduleName
) {

    const modulePath =
        "js/" + moduleName;

    const prefix =
        modulePath + "?v=";

    const references = Array.from(

        source.matchAll(
            /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi
        )

    ).map(match => match[1]);

    const matches = references.filter(
        reference =>
            reference.split(/[?#]/)[0] === modulePath
    );

    assert.equal(

        matches.length,

        1,

        "Missing or duplicate reference: " +
            moduleName
    );

    assert.ok(

        matches[0].startsWith(prefix),

        "Missing version parameter: " +
            moduleName
    );

    const version =
        matches[0].slice(prefix.length);

    assert.match(

        version,

        /^\d+(?:\.\d+)+$/,

        "Invalid reference version: " +
            moduleName
    );

    return version;
}


/* بررسی نشانگر انتهای ماژول */

function checkModuleEnding(
    source,
    moduleName,
    version
) {

    assert.ok(

        source.trimEnd().endsWith(
            "// END " +
            moduleName +
            " V" +
            version
        ),

        "Invalid completion marker: " +
            moduleName
    );
}


/* محیط آزمایشی مستقل */

let demoMode = true;

let blueTickConfig = {

    enabled: true,

    minimumExperienceYears: 5,

    minimumCaseCount: 150,

    acceptedDegrees: [
        "master",
        "doctorate"
    ]
};


const demoLawyer = {

    id: 1,

    name: "وکیل آزمایشی",

    experience: 12,

    degree: "دکتری حقوق",

    cases: 420,

    disciplinary: false,

    price: 450000
};


const context = vm.createContext({

    console,

    isPlatformDemo: () => demoMode,

    getBlueTickConfig: () => blueTickConfig,

    getPlatformVersion: () => "V9.0.1",

    document: {

        readyState: "loading",

        addEventListener() {},

        getElementById() {
            return null;
        }
    },

    window: {

        scrollTo() {},

        location: {
            href: ""
        }
    }
});


const commonSource = readFile(
    "js/common.js"
);

const consultationSource = readFile(
    "js/consultation.js"
);

const { baseline } = require("./consultation-legacy-fixture.cjs");
const historical = file => require("node:child_process").execFileSync(
    "git", ["show", baseline + ":" + file], {encoding:"utf8"});
const htmlSource = historical("consultation.html");


vm.runInContext(
    commonSource,
    context,
    {
        filename: "common.js"
    }
);

vm.runInContext(
    consultationSource,
    context,
    {
        filename: "consultation.js"
    }
);


/* بازیابی تنظیمات اولیه */

function resetConfig() {

    demoMode = true;

    blueTickConfig = {

        enabled: true,

        minimumExperienceYears: 5,

        minimumCaseCount: 150,

        acceptedDegrees: [
            "master",
            "doctorate"
        ]
    };
}


/* آزمون شماره ۱ */

test(
    "Demo lawyer meets initial criteria",
    () => {

        resetConfig();

        assert.equal(
            context.meetsDemoLawyerCriteria(
                demoLawyer
            ),
            true
        );
    }
);


/* آزمون شماره ۲ */

test(
    "Minimum case count follows central configuration",
    () => {

        resetConfig();

        blueTickConfig.minimumCaseCount = 500;

        assert.equal(
            context.meetsDemoLawyerCriteria(
                demoLawyer
            ),
            false
        );
    }
);


/* آزمون شماره ۳ */

test(
    "Minimum experience follows central configuration",
    () => {

        resetConfig();

        blueTickConfig.minimumExperienceYears = 15;

        assert.equal(
            context.meetsDemoLawyerCriteria(
                demoLawyer
            ),
            false
        );
    }
);


/* آزمون شماره ۴ */

test(
    "Accepted degrees follow central configuration",
    () => {

        resetConfig();

        blueTickConfig.acceptedDegrees = [
            "master"
        ];

        assert.equal(
            context.meetsDemoLawyerCriteria(
                demoLawyer
            ),
            false
        );
    }
);


/* آزمون شماره ۵ */

test(
    "Invalid configuration rejects eligibility",
    () => {

        resetConfig();

        blueTickConfig.minimumCaseCount = -1;

        assert.equal(
            context.meetsDemoLawyerCriteria(
                demoLawyer
            ),
            false
        );
    }
);


/* آزمون شماره ۶ */

test(
    "Disabled blue tick criteria reject eligibility",
    () => {

        resetConfig();

        blueTickConfig.enabled = false;

        assert.equal(
            context.meetsDemoLawyerCriteria(
                demoLawyer
            ),
            false
        );
    }
);


/* آزمون شماره ۷ */

test(
    "Demo criteria cannot authorize production lawyers",
    () => {

        resetConfig();

        demoMode = false;

        assert.equal(
            context.meetsDemoLawyerCriteria(
                demoLawyer
            ),
            false
        );
    }
);


/* آزمون شماره ۸ */

test(
    "Disciplinary record rejects eligibility",
    () => {

        resetConfig();

        const lawyer = {

            ...demoLawyer,

            disciplinary: true
        };

        assert.equal(
            context.meetsDemoLawyerCriteria(
                lawyer
            ),
            false
        );
    }
);


/* آزمون شماره ۹ */

test(
    "Consultation module uses central demo criteria",
    () => {

        resetConfig();

        assert.equal(
            context.isDemoExcellentLawyer(
                demoLawyer
            ),
            true
        );

        blueTickConfig.minimumCaseCount = 1000;

        assert.equal(
            context.isDemoExcellentLawyer(
                demoLawyer
            ),
            false
        );
    }
);


/* آزمون شماره ۱۰ */

test(
    "Consultation module avoids unsafe HTML sinks",
    () => {

        assert.equal(

            /\b(innerHTML|outerHTML|insertAdjacentHTML)\b/
                .test(consultationSource),

            false
        );

        assert.ok(
            consultationSource.includes(
                "textContent"
            )
        );
    }
);


/* آزمون شماره ۱۱ */

test(
    "Invalid page navigation is rejected",
    () => {

        assert.equal(
            context.showPage(""),
            false
        );

        assert.equal(
            context.showPage(null),
            false
        );

        assert.equal(
            context.showPage("unknown-page"),
            false
        );
    }
);


/* آزمون شماره ۱۲ */

test(
    "Invalid consultation prices are rejected",
    () => {

        assert.ok(
            Number.isNaN(
                context.getPrice({
                    price: -100
                })
            )
        );

        assert.ok(
            Number.isNaN(
                context.getPrice({
                    price: Infinity
                })
            )
        );

        assert.ok(
            Number.isNaN(
                context.getPrice(null)
            )
        );
    }
);


/* آزمون شماره ۱۳ */

test(
    "Consultation prices are calculated correctly",
    () => {

        vm.runInContext(
            'type = "متنی";',
            context
        );

        assert.equal(
            context.getPrice(demoLawyer),
            450000
        );

        vm.runInContext(
            'type = "صوتی";',
            context
        );

        assert.equal(
            context.getPrice(demoLawyer),
            550000
        );

        vm.runInContext(
            'type = "تصویری";',
            context
        );

        assert.equal(
            context.getPrice(demoLawyer),
            650000
        );
    }
);


/* آزمون شماره ۱۴ */

test(
    "HTML references strictly match module versions",
    () => {

        const commonVersion =
            extractModuleVersion(
                commonSource
            );

        assert.equal(extractHtmlReferenceVersion(htmlSource, "common.js"), commonVersion);
        const activeModules = [
            "session.js", "consultation-state-v2.2.js", "consultation-controller-v1.1.js",
            "consultation-demo-schedule.js", "consultation-demo-session.js",
            "consultation-catalog.js", "consultation-page.js"
        ];
        let previous = -1;
        for (const name of activeModules) {
            assert.equal(extractHtmlReferenceVersion(htmlSource, name),
                extractModuleVersion(historical("js/" + name)), name);
            const position = htmlSource.indexOf('src="js/' + name);
            assert.ok(position > previous, "Incorrect dependency order: " + name);
            previous = position;
        }
        const references = [...htmlSource.matchAll(/<script\b[^>]*\bsrc=["']js\/([^?"']+)/gi)]
            .map(match => match[1]);
        assert.deepEqual(references, [
            "config.js", "platform-ui.js", "data.js", "common.js", ...activeModules
        ]);

    }
);


/* آزمون شماره ۱۵ */

test(
    "Demo excellence is distinguished from real verification",
    () => {

        assert.ok(
            consultationSource.includes(
                "ممتاز آزمایشی"
            )
        );

        assert.ok(
            consultationSource.includes(
                "تیک آبی معتبر"
            )
        );

        assert.ok(
            consultationSource.includes(
                "اعطا نشده است"
            )
        );

        assert.ok(
            htmlSource.includes(
                "فقط وکلای ممتاز آزمایشی"
            )
        );
    }
);


/* آزمون شماره ۱۶ */

test(
    "Module completion markers are valid",
    () => {

        const commonVersion =
            extractModuleVersion(
                commonSource
            );

        const consultationVersion =
            extractModuleVersion(
                consultationSource
            );

        checkModuleEnding(

            commonSource,

            "common.js",

            commonVersion
        );

        checkModuleEnding(

            consultationSource,

            "consultation.js",

            consultationVersion
        );

        const htmlMarkers = Array.from(

            htmlSource.matchAll(
                /<!-- END consultation\.html V(\d+(?:\.\d+)+) -->/g
            )
        );

        assert.equal(

            htmlMarkers.length,

            1,

            "Missing or duplicate HTML completion marker"
        );

        const htmlVersion =
            htmlMarkers[0][1];

        assert.ok(

            htmlSource.trimEnd().endsWith(
                "<!-- END consultation.html V" +
                htmlVersion +
                " -->"
            ),

            "HTML completion marker is not at the end"
        );

        console.log(
            "Consultation HTML version: " +
            htmlVersion
        );
    }
);


/* گزارش نهایی */

console.log("");

console.log(
    "========================================"
);

console.log(
    "Consultation Quality Check V4.7"
);

console.log("Passed: " + passed);

console.log("Failed: " + failed);

console.log(
    "Total: " + (passed + failed)
);

console.log(
    "========================================"
);

if (failed > 0) {

    console.error(
        "CONSULTATION QUALITY CHECK FAILED"
    );

    process.exitCode = 1;

} else {

    console.log(
        "CONSULTATION QUALITY CHECK PASSED"
    );
}


// END consultation-quality-check.js V4.7
