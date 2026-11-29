"use strict";

// Lawyer Validation Module
// Version 9.0.1

const LAWYER_PROVINCES = [

    "آذربایجان شرقی",
    "آذربایجان غربی",
    "اردبیل",
    "اصفهان",
    "البرز",
    "ایلام",
    "بوشهر",
    "تهران",
    "چهارمحال و بختیاری",
    "خراسان جنوبی",
    "خراسان رضوی",
    "خراسان شمالی",
    "خوزستان",
    "زنجان",
    "سمنان",
    "سیستان و بلوچستان",
    "فارس",
    "قزوین",
    "قم",
    "کردستان",
    "کرمان",
    "کرمانشاه",
    "کهگیلویه و بویراحمد",
    "گلستان",
    "گیلان",
    "لرستان",
    "مازندران",
    "مرکزی",
    "هرمزگان",
    "همدان",
    "یزد"

];

const LAWYER_SPECIALTIES = [

    "حقوقی و مدنی",
    "کیفری",
    "خانواده",
    "ملکی و ثبتی",
    "قراردادها",
    "کار و تأمین اجتماعی",
    "تجاری و شرکت‌ها",
    "چک و سفته",
    "اداری و شهرداری",
    "ارث و امور حسبی",
    "بین‌المللی و مهاجرت",
    "سایر موضوعات"

];

const LAWYER_AUTHORITIES = {

    bar: "کانون وکلای دادگستری",

    judiciary:
        "مرکز وکلا، کارشناسان رسمی و مشاوران خانواده قوه قضائیه"

};


/* توابع عمومی */

function lawyerValue(id) {

    const element = document.getElementById(id);

    return element ? element.value.trim() : "";

}


function lawyerNormalizeDigits(value) {

    return String(value ?? "")

        .replace(/[۰-۹]/g, d =>
            "۰۱۲۳۴۵۶۷۸۹".indexOf(d))

        .replace(/[٠-٩]/g, d =>
            "٠١٢٣٤٥٦٧٨٩".indexOf(d))

        .trim();

}


function lawyerValidName(name) {

    return name.length >= 3 &&
           name.length <= 80 &&
           /^[\p{L}\p{M}\s‌]+$/u.test(name);

}


function lawyerValidNumber(value, min, max) {

    const normalized = lawyerNormalizeDigits(value);

    if (!/^\d+$/.test(normalized)) {

        return false;

    }

    const number = Number(normalized);

    return Number.isInteger(number) &&
           number >= min &&
           number <= max;

}


function lawyerValidationError(message, id) {

    alert(message);

    if (id) {

        const element = document.getElementById(id);

        if (element) element.focus();

    }

    return false;

}


function fillLawyerSelect(id, items, placeholder) {

    const select = document.getElementById(id);

    if (!select) return;

    select.textContent = "";

    const first = document.createElement("option");

    first.value = "";

    first.textContent = placeholder;

    select.appendChild(first);

    items.forEach(item => {

        const option = document.createElement("option");

        option.value = item;

        option.textContent = item;

        select.appendChild(option);

    });

}


/* مدیریت مرجع صدور پروانه */

function updateLicenseAuthority() {

    const authority = lawyerValue("licenseAuthority");

    const field =
        document.getElementById("authorityBranchField");

    const label =
        document.getElementById("authorityBranchLabel");

    if (!field || !label) return;

    if (!authority) {

        field.hidden = true;

        fillLawyerSelect(
            "authorityBranch",
            [],
            "انتخاب کنید"
        );

        return;

    }

    field.hidden = false;

    if (authority === "bar") {

        label.textContent =
            "کانون وکلای دادگستری مربوط";

        fillLawyerSelect(

            "authorityBranch",

            LAWYER_PROVINCES.map(
                province => "گزینه آزمایشی ـ " + province
            ),

            "انتخاب کانون مربوط"

        );

    } else if (authority === "judiciary") {

        label.textContent =
            "واحد استانی مرکز وکلا";

        fillLawyerSelect(

            "authorityBranch",

            LAWYER_PROVINCES.map(
                province => "واحد آزمایشی استان " + province
            ),

            "انتخاب واحد استانی"

        );

    }

}


/* مدیریت حوزه‌های تخصصی */

function initializeLawyerSpecialties() {

    const container =
        document.getElementById("specialtyList");

    if (!container) return;

    container.textContent = "";

    LAWYER_SPECIALTIES.forEach(specialty => {

        const label = document.createElement("label");

        label.className = "checkItem";

        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";

        checkbox.name = "lawyerSpecialty";

        checkbox.value = specialty;

        label.appendChild(checkbox);

        label.appendChild(
            document.createTextNode(specialty)
        );

        container.appendChild(label);

    });

}


function getSelectedLawyerSpecialties() {

    return Array.from(

        document.querySelectorAll(
            'input[name="lawyerSpecialty"]:checked'
        )

    ).map(item => item.value);

}


function getSelectedLawyerServices() {

    return Array.from(

        document.querySelectorAll(
            'input[name="lawyerService"]:checked'
        )

    ).map(item => item.value);

}


/* ===================================
   مدیریت تاریخ‌های شمسی
   =================================== */

function getLawyerPersianDateParts(date) {

    const formatter = new Intl.DateTimeFormat(

        "en-US-u-ca-persian-nu-latn",

        {

            year: "numeric",

            month: "numeric",

            day: "numeric",

            timeZone: "UTC"

        }

    );

    const parts = formatter.formatToParts(date);

    const get = type => Number(

        parts.find(part => part.type === type).value

    );

    return {

        year: get("year"),

        month: get("month"),

        day: get("day")

    };

}


/* تبدیل تاریخ شمسی به تاریخ استاندارد */

function lawyerPersianToISO(value) {

    const text = lawyerNormalizeDigits(value)

        .replace(/-/g, "/");

    const match = text.match(

        /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/

    );

    if (!match) return null;

    const year = Number(match[1]);

    const month = Number(match[2]);

    const day = Number(match[3]);

    if (

        year < 1300 ||

        year > 1500 ||

        month < 1 ||

        month > 12 ||

        day < 1 ||

        day > 31

    ) {

        return null;

    }

    if (month >= 7 && day > 30) {

        return null;

    }

    const target =

        year * 10000 +

        month * 100 +

        day;

    let low = Math.floor(

        Date.UTC(year + 621, 2, 18) / 86400000

    );

    let high = Math.floor(

        Date.UTC(year + 622, 2, 23) / 86400000

    );

    while (low <= high) {

        const middle = Math.floor((low + high) / 2);

        const date = new Date(middle * 86400000);

        const parts = getLawyerPersianDateParts(date);

        const current =

            parts.year * 10000 +

            parts.month * 100 +

            parts.day;

        if (current === target) {

            return date.toISOString().slice(0, 10);

        }

        if (current < target) {

            low = middle + 1;

        } else {

            high = middle - 1;

        }

    }

    return null;

}


/* ===================================
   دریافت تاریخ‌های حرفه‌ای
   =================================== */

function getLawyerProfessionalDates() {

    const internshipChoice = lawyerValue("hasInternship");

    const hasInternship =

        internshipChoice === "yes"

            ? true

            : internshipChoice === "no"

                ? false

                : null;

    const neverRenewed =

        document.getElementById("neverRenewed")

            ?.checked === true;

    const firstIssueDate = lawyerPersianToISO(

        lawyerValue("firstIssueDate")

    );

    const internshipLicenseIssueDate =

        hasInternship === true

            ? lawyerPersianToISO(

                lawyerValue("internshipLicenseIssueDate")

            )

            : null;

    const internshipEndDate =

        hasInternship === true

            ? lawyerPersianToISO(

                lawyerValue("internshipEndDate")

            )

            : null;

    const lastRenewalDate =

        neverRenewed

            ? null

            : lawyerPersianToISO(

                lawyerValue("lastRenewalDate")

            );

    const expiryDate = lawyerPersianToISO(

        lawyerValue("expiryDate")

    );

    return {

        hasInternship,

        internshipLicenseIssueDate,

        internshipEndDate,

        firstIssueDate,

        lastRenewalDate,

        expiryDate,

        neverRenewed,

        currentIssueDate:

            lastRenewalDate || firstIssueDate,

        internshipDatesVerified: false,

        firstIssueDateVerified: false,

        inactivePeriodsVerified: false,

        inactivePeriods: []

    };

}


/* نمایش یا مخفی کردن اطلاعات کارآموزی */

function updateLawyerInternshipFields() {

    const choice = document.getElementById("hasInternship");

    const container =

        document.getElementById("internshipFields");

    if (!choice || !container) return;

    const enabled = choice.value === "yes";

    container.hidden = !enabled;

    [

        "internshipLicenseIssueDate",

        "internshipEndDate"

    ].forEach(id => {

        const element = document.getElementById(id);

        if (!element) return;

        element.disabled = !enabled;

        if (!enabled) {

            element.value = "";

        }

    });

    updateLawyerExperiencePreview();

}


/* مدیریت گزینه عدم تمدید پروانه */

function updateLawyerRenewalField() {

    const checkbox =

        document.getElementById("neverRenewed");

    const field =

        document.getElementById("lastRenewalDate");

    if (!checkbox || !field) return;

    field.disabled = checkbox.checked;

    if (checkbox.checked) {

        field.value = "";

    }

}


/* ===================================
   نمایش خودکار سابقه حرفه‌ای
   =================================== */

function updateLawyerExperiencePreview() {

    const preview =

        document.getElementById("experiencePreview");

    const experienceField =

        document.getElementById("experience");

    if (!preview) return;

    preview.textContent = "";

    if (experienceField) {

        experienceField.value = "";

    }

    if (

        typeof calculateProfessionalExperience !== "function" ||

        typeof formatLawyerExperience !== "function"

    ) {

        preview.textContent =

            "ماژول محاسبه سابقه بارگذاری نشده است.";

        return;

    }

    const dates = getLawyerProfessionalDates();

    const result = calculateProfessionalExperience(dates);

    if (!result.valid) {

        preview.textContent =

            "برای محاسبه سابقه، تاریخ‌های مربوط را تکمیل کنید.";

        return;

    }

    const items = [

        [

            "سابقه کارآموزی وکالت",

            formatLawyerExperience(
                result.internshipExperience
            )

        ],

        [

            "سابقه وکالت پایه یک",

            formatLawyerExperience(
                result.fullLawyerExperience
            )

        ],

        [

            "مجموع سابقه حرفه‌ای",

            formatLawyerExperience(result)

        ]

    ];

    items.forEach(item => {

        const paragraph = document.createElement("p");

        const title = document.createElement("strong");

        title.textContent = item[0] + ": ";

        paragraph.appendChild(title);

        paragraph.appendChild(

            document.createTextNode(item[1])

        );

        preview.appendChild(paragraph);

    });

    const notice = document.createElement("p");

    notice.textContent =

        "🟡 سابقه اولیه؛ در انتظار بررسی و تأیید مدیریت";

    preview.appendChild(notice);

    if (experienceField) {

        experienceField.value = result.years;

    }

}


/* ===================================
   اعتبارسنجی تاریخ‌های حرفه‌ای
   =================================== */

function validateLawyerProfessionalDates() {

    if (

        typeof getLicenseToday !== "function" ||

        typeof calculateProfessionalExperience !== "function"

    ) {

        return lawyerValidationError(

            "ماژول‌های مدیریت پروانه و سابقه بارگذاری نشده‌اند."

        );

    }

    const dates = getLawyerProfessionalDates();

    const today = getLicenseToday();

    if (!dates.firstIssueDate) {

        return lawyerValidationError(

            "تاریخ صدور اولین پروانه وکالت پایه یک را وارد کنید.",

            "firstIssueDate"

        );

    }

    if (dates.firstIssueDate > today) {

        return lawyerValidationError(

            "تاریخ صدور اولین پروانه نمی‌تواند در آینده باشد.",

            "firstIssueDate"

        );

    }

    if (dates.hasInternship === null) {

        return lawyerValidationError(

            "وضعیت سابقه کارآموزی وکالت را مشخص کنید.",

            "hasInternship"

        );

    }

    if (dates.hasInternship === true) {

        if (!dates.internshipLicenseIssueDate) {

            return lawyerValidationError(

                "تاریخ صدور پروانه کارآموزی را وارد کنید.",

                "internshipLicenseIssueDate"

            );

        }

        if (!dates.internshipEndDate) {

            return lawyerValidationError(

                "تاریخ پایان دوره مجاز فعالیت کارآموزی را وارد کنید.",

                "internshipEndDate"

            );

        }

        if (

            dates.internshipLicenseIssueDate >=

            dates.firstIssueDate

        ) {

            return lawyerValidationError(

                "تاریخ صدور پروانه کارآموزی باید قبل از صدور پروانه پایه یک باشد.",

                "internshipLicenseIssueDate"

            );

        }

        if (

            dates.internshipEndDate <=

            dates.internshipLicenseIssueDate

        ) {

            return lawyerValidationError(

                "تاریخ پایان دوره کارآموزی باید بعد از تاریخ صدور پروانه کارآموزی باشد.",

                "internshipEndDate"

            );

        }

        if (

            dates.internshipEndDate >

            dates.firstIssueDate

        ) {

            return lawyerValidationError(

                "تاریخ پایان دوره کارآموزی نمی‌تواند بعد از صدور پروانه پایه یک باشد.",

                "internshipEndDate"

            );

        }

    }

    if (!dates.neverRenewed) {

        if (!dates.lastRenewalDate) {

            return lawyerValidationError(

                "تاریخ آخرین تمدید پروانه را وارد کنید یا گزینه عدم تمدید را انتخاب کنید.",

                "lastRenewalDate"

            );

        }

        if (

            dates.lastRenewalDate < dates.firstIssueDate ||

            dates.lastRenewalDate > today

        ) {

            return lawyerValidationError(

                "تاریخ آخرین تمدید پروانه معتبر نیست.",

                "lastRenewalDate"

            );

        }

    }

    if (!dates.expiryDate) {

        return lawyerValidationError(

            "تاریخ پایان اعتبار پروانه وکالت را وارد کنید.",

            "expiryDate"

        );

    }

    if (dates.expiryDate < dates.currentIssueDate) {

        return lawyerValidationError(

            "تاریخ پایان اعتبار پروانه نمی‌تواند قبل از تاریخ صدور یا آخرین تمدید باشد.",

            "expiryDate"

        );

    }

    if (dates.expiryDate < today) {

        return lawyerValidationError(

            "پروانه وکالت منقضی شده است. برای ثبت‌نام اولیه باید پروانه معتبر داشته باشید.",

            "expiryDate"

        );

    }

    const result = calculateProfessionalExperience(

        dates,

        today

    );

    if (!result.valid) {

        return lawyerValidationError(

            result.message ||

            "اطلاعات مربوط به سابقه حرفه‌ای معتبر نیست."

        );

    }

    if (result.totalMonths > 840) {

        return lawyerValidationError(

            "سابقه حرفه‌ای واردشده بیش از محدوده مجاز آزمایشی است.",

            "firstIssueDate"

        );

    }

    updateLawyerExperiencePreview();

    return true;

}


/* ===================================
   اعتبارسنجی مرحله اول
   =================================== */

function validateLawyerStep1() {

    const name = lawyerValue("lawyerName");

    const nationalCode = lawyerNormalizeDigits(

        lawyerValue("nationalCode")

    );

    const phone = lawyerNormalizeDigits(

        lawyerValue("lawyerPhone")

    );

    if (!lawyerValidName(name)) {

        return lawyerValidationError(

            "نام و نام خانوادگی آزمایشی معتبر وارد کنید.",

            "lawyerName"

        );

    }

    if (nationalCode !== "0000000000") {

        return lawyerValidationError(

            "فقط از کد ملی فرضی 0000000000 استفاده کنید.",

            "nationalCode"

        );

    }

    if (phone !== "09000000000") {

        return lawyerValidationError(

            "فقط از شماره همراه آزمایشی 09000000000 استفاده کنید.",

            "lawyerPhone"

        );

    }

    return true;

}


/* ===================================
   اعتبارسنجی مرحله دوم
   =================================== */

function validateLawyerStep2() {

    const license = lawyerValue("licenseNumber");

    if (!/^TEST-[0-9]{1,10}$/i.test(license)) {

        return lawyerValidationError(

            "شماره پروانه فرضی مانند TEST-1001 وارد کنید.",

            "licenseNumber"

        );

    }

    if (!Object.keys(LAWYER_AUTHORITIES).includes(

        lawyerValue("licenseAuthority")

    )) {

        return lawyerValidationError(

            "مرجع صدور پروانه را انتخاب کنید.",

            "licenseAuthority"

        );

    }

    if (!lawyerValue("authorityBranch")) {

        return lawyerValidationError(

            "کانون یا واحد استانی مربوط را انتخاب کنید.",

            "authorityBranch"

        );

    }

    if (!LAWYER_PROVINCES.includes(

        lawyerValue("workProvince")

    )) {

        return lawyerValidationError(

            "استان محل فعالیت را انتخاب کنید.",

            "workProvince"

        );

    }

    if (!lawyerValue("workCity")) {

        return lawyerValidationError(

            "شهر محل فعالیت را وارد کنید.",

            "workCity"

        );

    }


    /* سازگاری موقت با فرم قدیمی */

    if (document.getElementById("firstIssueDate")) {

        if (!validateLawyerProfessionalDates()) {

            return false;

        }

    } else {

        if (!lawyerValidNumber(

            lawyerValue("experience"), 0, 70

        )) {

            return lawyerValidationError(

                "سابقه وکالت باید عددی بین صفر تا ۷۰ باشد.",

                "experience"

            );

        }

    }


    if (!["bachelor", "master", "doctorate"].includes(

        lawyerValue("degree")

    )) {

        return lawyerValidationError(

            "مدرک تحصیلی را انتخاب کنید.",

            "degree"

        );

    }

    if (!lawyerValue("university")) {

        return lawyerValidationError(

            "نام دانشگاه فرضی را وارد کنید.",

            "university"

        );

    }

    if (!lawyerValue("studyField")) {

        return lawyerValidationError(

            "رشته و گرایش تحصیلی را وارد کنید.",

            "studyField"

        );

    }

    if (!lawyerValidNumber(

        lawyerValue("caseCount"), 0, 100000

    )) {

        return lawyerValidationError(

            "تعداد پرونده‌های آزمایشی را وارد کنید.",

            "caseCount"

        );

    }

    if (!["yes", "no"].includes(

        lawyerValue("disciplinaryHistory")

    )) {

        return lawyerValidationError(

            "وضعیت سابقه محکومیت انتظامی را مشخص کنید.",

            "disciplinaryHistory"

        );

    }

    if (getSelectedLawyerSpecialties().length === 0) {

        return lawyerValidationError(

            "حداقل یک حوزه تخصصی انتخاب کنید."

        );

    }

    if (!lawyerValue("resume")) {

        return lawyerValidationError(

            "رزومه کاری فرضی را وارد کنید.",

            "resume"

        );

    }

    if (!["license", "province", "country"].includes(

        lawyerValue("activityArea")

    )) {

        return lawyerValidationError(

            "محدوده جغرافیایی فعالیت را انتخاب کنید.",

            "activityArea"

        );

    }

    return true;

}


/* ===================================
   اعتبارسنجی مرحله سوم
   =================================== */

function validateLawyerStep3() {

    if (getSelectedLawyerServices().length === 0) {

        return lawyerValidationError(

            "حداقل یک خدمت حقوقی انتخاب کنید."

        );

    }

    return true;

}


/* ===================================
   اعتبارسنجی مرحله پنجم
   =================================== */

function validateLawyerStep5() {

    if (!document.getElementById(

        "confirmInformation"

    )?.checked) {

        return lawyerValidationError(

            "لطفاً اطلاعات واردشده را تأیید کنید."

        );

    }

    if (!document.getElementById(

        "acceptLawyerRules"

    )?.checked) {

        return lawyerValidationError(

            "لطفاً شرایط و مقررات را بپذیرید."

        );

    }

    return true;

}


/* ===================================
   راه‌اندازی اولیه
   =================================== */

document.addEventListener("DOMContentLoaded", () => {

    fillLawyerSelect(

        "workProvince",

        LAWYER_PROVINCES,

        "انتخاب استان"

    );

    initializeLawyerSpecialties();

    updateLicenseAuthority();

    [

        "internshipLicenseIssueDate",

        "internshipEndDate",

        "firstIssueDate",

        "lastRenewalDate",

        "expiryDate"

    ].forEach(id => {

        const element = document.getElementById(id);

        if (element) {

            element.addEventListener(

                "input",

                updateLawyerExperiencePreview

            );

        }

    });

    const internshipChoice =

        document.getElementById("hasInternship");

    if (internshipChoice) {

        internshipChoice.addEventListener(

            "change",

            updateLawyerInternshipFields

        );

    }

    const neverRenewed =

        document.getElementById("neverRenewed");

    if (neverRenewed) {

        neverRenewed.addEventListener(

            "change",

            updateLawyerRenewalField

        );

    }

    updateLawyerInternshipFields();

    updateLawyerRenewalField();

    updateLawyerExperiencePreview();

});