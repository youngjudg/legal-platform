"use strict";

// Consultation Browser Security Check
// Version 1.0

const assert = require("node:assert/strict");

const { chromium } = require("playwright");

const base =
    process.env.CONSULTATION_TEST_BASE || "http://127.0.0.1:8080/legal-platform/";

let passed = 0;
let failed = 0;


/* اجرای مستقل آزمون‌ها */

async function run() {

    const browser = await chromium.launch({
        headless: true, executablePath: process.env.QUALITY_CHROMIUM_PATH
    });


    async function test(title, callback) {

        const context = await browser.newContext();

        const page = await context.newPage();

        const errors = [];

        page.on("pageerror", error => {

            errors.push(error.message);
        });

        try {

            const response = await page.goto(
                base + "consultation.html",
                {
                    waitUntil: "load"
                }
            );

            assert.ok(
                response && response.ok(),
                "Consultation page failed to load"
            );

            await callback(page);

            assert.equal(
                errors.length,
                0,
                errors.join("\n")
            );

            passed++;

            console.log("PASS: " + title);

        } catch (error) {

            failed++;

            console.error("FAIL: " + title);

            console.error(error.message);

        } finally {

            await context.close();
        }
    }


    /* آزمون شماره ۱ */

    try {

        await test(

            "Lawyer name is rendered as plain text",

            async page => {

                const result = await page.evaluate(() => {

                    const marker =
                        "<b>TEST-NAME</b>";

                    const lawyer = {
                        ...lawyers[0],
                        name: marker
                    };

                    const heading =
                        createConsultationLawyerHeading(
                            lawyer
                        );

                    return {

                        text: heading.textContent,

                        unexpectedElements:
                            heading.querySelectorAll("b").length
                    };
                });

                assert.ok(
                    result.text.includes(
                        "<b>TEST-NAME</b>"
                    )
                );

                assert.equal(
                    result.unexpectedElements,
                    0
                );
            }
        );


        /* آزمون شماره ۲ */

        await test(

            "Profile details are rendered as plain text",

            async page => {

                const result = await page.evaluate(() => {

                    const container =
                        document.createElement("div");

                    const marker =
                        "<strong>TEST-PROFILE</strong>";

                    appendConsultationDetail(
                        container,
                        "رزومه",
                        marker
                    );

                    return {

                        text: container.textContent,

                        unexpectedElements:
                            container.querySelectorAll(
                                "strong"
                            ).length
                    };
                });

                assert.ok(
                    result.text.includes(
                        "<strong>TEST-PROFILE</strong>"
                    )
                );

                assert.equal(
                    result.unexpectedElements,
                    0
                );
            }
        );


        /* آزمون شماره ۳ */

        await test(

            "Specialty data remains plain text",

            async page => {

                const result = await page.evaluate(() => {

                    const container =
                        document.createElement("div");

                    const specialties = [

                        "حقوقی و مدنی",

                        "<i>TEST-SPECIALTY</i>"
                    ];

                    appendConsultationDetail(
                        container,
                        "تخصص",
                        specialties.join("، ")
                    );

                    return {

                        text: container.textContent,

                        unexpectedElements:
                            container.querySelectorAll(
                                "i"
                            ).length
                    };
                });

                assert.ok(
                    result.text.includes(
                        "<i>TEST-SPECIALTY</i>"
                    )
                );

                assert.equal(
                    result.unexpectedElements,
                    0
                );
            }
        );


        /* آزمون شماره ۴ */

        await test(

            "Unexpected HTML elements are not created",

            async page => {

                const result = await page.evaluate(() => {

                    const marker =
                        '<span id="qc-test-marker">' +
                        'TEST' +
                        '</span>';

                    const element =
                        createConsultationElement(
                            "div",
                            marker
                        );

                    document.body.appendChild(element);

                    const output = {

                        text: element.textContent,

                        markerExists:
                            document.getElementById(
                                "qc-test-marker"
                            ) !== null
                    };

                    element.remove();

                    return output;
                });

                assert.ok(
                    result.text.includes(
                        "qc-test-marker"
                    )
                );

                assert.equal(
                    result.markerExists,
                    false
                );
            }
        );


        /* آزمون شماره ۵ */

        await test(

            "Invalid lawyer price is excluded from list",

            async page => {

                const result = await page.evaluate(() => {

                    selectTopic("حقوقی و مدنی");

                    selectType("متنی");

                    const lawyer = lawyers[0];

                    const originalPrice = lawyer.price;

                    try {

                        lawyer.price = -100;

                        renderLawyers();

                        const list =
                            document.getElementById(
                                "lawyerList"
                            );

                        return !list.textContent.includes(
                            lawyer.name
                        );

                    } finally {

                        lawyer.price = originalPrice;

                        renderLawyers();
                    }
                });

                assert.equal(result, true);
            }
        );


        /* آزمون شماره ۶ */

        await test(

            "Demo excellence filter remains functional",

            async page => {

                const result = await page.evaluate(() => {

                    selectTopic("حقوقی و مدنی");

                    selectType("متنی");

                    const filter =
                        document.getElementById(
                            "verified"
                        );

                    const container =
                        document.getElementById(
                            "lawyerList"
                        );

                    filter.value = "all";

                    renderLawyers();

                    const allCount =
                        container.querySelectorAll(
                            ".card"
                        ).length;

                    filter.value = "yes";

                    renderLawyers();

                    const excellentCount =
                        container.querySelectorAll(
                            ".card"
                        ).length;

                    return {

                        allCount,

                        excellentCount
                    };
                });

                assert.equal(
                    result.allCount,
                    3
                );

                assert.equal(
                    result.excellentCount,
                    2
                );
            }
        );

    } finally {

        await browser.close();
    }


    /* گزارش نهایی */

    console.log("");

    console.log(
        "========================================"
    );

    console.log(
        "Consultation Browser Security Check V1.0"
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
            "BROWSER SECURITY CHECK FAILED"
        );

        process.exitCode = 1;

    } else {

        console.log(
            "BROWSER SECURITY CHECK PASSED"
        );
    }
}


run().catch(error => {

    console.error(error);

    process.exitCode = 1;
});


// END consultation-browser-security.cjs V1.0
