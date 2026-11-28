// Platform User Interface Manager
// Version 9.0.1


// به‌روزرسانی شماره نسخه در متن

function updatePlatformVersionText(text) {

    return text.replace(

        /نسخه\s+آزمایشی\s+V?\d+(?:\.\d+)+/gi,

        getPlatformVersionTitle()

    ).replace(

        /نسخه\s+V?\d+(?:\.\d+)+/gi,

        "نسخه " + getPlatformVersion()

    );

}


// به‌روزرسانی شماره نسخه در بخش مشخص

function updatePlatformTextNodes(container) {

    if (!container) return;

    const walker = document.createTreeWalker(

        container,

        NodeFilter.SHOW_TEXT

    );

    let node;

    while (node = walker.nextNode()) {

        const parent = node.parentElement;

        if (!parent) continue;

        if (parent.closest(

            "script, style, textarea, input, code, pre"

        )) continue;

        node.nodeValue =

            updatePlatformVersionText(

                node.nodeValue

            );

    }

}


// مدیریت شماره نسخه پایین صفحات

function updatePlatformFooters() {

    document.querySelectorAll(

        "footer"

    ).forEach(footer => {

        updatePlatformTextNodes(footer);

    });

}


// مدیریت شماره نسخه پیام‌های آزمایشی

function updatePlatformNotices() {

    document.querySelectorAll(

        ".notice, .dashboardNotice"

    ).forEach(notice => {

        updatePlatformTextNodes(notice);

    });

}


// مدیریت نام پلتفرم

function updatePlatformBrandName() {

    document.querySelectorAll(

        "header h1"

    ).forEach(heading => {

        heading.textContent =

            heading.textContent.replace(

                /پلتفرم خدمات حقوقی/g,

                getPlatformName()

            );

    });

}


// اجرای تنظیمات مشترک

function initializePlatformUI() {

    if (

        typeof PLATFORM_CONFIG === "undefined" ||

        typeof getPlatformVersion !== "function" ||

        typeof getPlatformVersionTitle !== "function" ||

        typeof getPlatformName !== "function"

    ) {

        console.warn(

            "Platform configuration is not loaded."

        );

        return;

    }

    if (

        typeof applyPlatformConfig === "function"

    ) {

        applyPlatformConfig();

    }

    updatePlatformFooters();

    updatePlatformNotices();

    updatePlatformBrandName();

}


// اجرای اولیه هنگام بارگذاری صفحه

if (document.readyState === "loading") {

    document.addEventListener(

        "DOMContentLoaded",

        initializePlatformUI

    );

} else {

    initializePlatformUI();

}


// اجرای مجدد هنگام بازگشت به صفحه

window.addEventListener(

    "pageshow",

    initializePlatformUI

);