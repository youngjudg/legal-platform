// Lawyer Dashboard
// Version 9.0.1.20
"use strict";
const DASHBOARD_APPLICATION_KEY =
    "legal_platform_demo_lawyer_application";
const DASHBOARD_SESSION_KEY =
    "legal_platform_demo_lawyer_session";
let dashboardLawyer = null;
let dashboardSession = null;
let dashboardCurrentPage = "home";
let dashboardAvailability = "offline";
// وضعیت‌های احراز صلاحیت
const DASHBOARD_VERIFICATION = {
    pending: {
        title: "🟡 در انتظار بررسی",
        css: "verificationPending"
    },
    reviewing: {
        title: "🔵 در حال بررسی",
        css: "verificationReviewing"
    },
    incomplete: {
        title: "🟠 دارای نقص مدارک",
        css: "verificationIncomplete"
    },
    approved: {
        title: "🟢 تأیید صلاحیت",
        css: "verificationApproved"
    },
    rejected: {
        title: "🔴 رد درخواست",
        css: "verificationRejected"
    },
    suspended: {
        title: "⚫ تعلیق حساب",
        css: "verificationSuspended"
    }
};
// عناوین صفحات
const DASHBOARD_PAGES = {
    home: "dashboardHome",
    requests: "dashboardRequests",
    assistant: "dashboardAssistant",
    income: "dashboardIncome",
    account: "dashboardAccount"
};
// عناوین امکانات
const DASHBOARD_FEATURES = {
    consultation: "مدیریت مشاوره حقوقی",
    representation: "درخواست‌های وکالت",
    documents: "تنظیم اوراق قضایی",
    pricing: "تعرفه خدمات",
    appointments: "مدیریت نوبت‌ها",
    reviews: "امتیازات و نظرات",
    profile: "پروفایل و رزومه",
    blueTick: "مدیریت تیک آبی",
    membership: "اسناد و مدارک عضویت",
    reports: "گزارش عملکرد",
    support: "پشتیبانی اختصاصی",
    settings: "تنظیمات",
    notifications: "اعلان‌ها",
    calendar: "تقویم کاری شمسی",
    cases: "مدیریت پرونده‌ها",
    hearings: "اوقات دادرسی",
    deadlines: "مهلت‌های قانونی",
    tasks: "فهرست وظایف",
    notes: "یادداشت‌های خصوصی",
    workingHours: "تنظیم ساعات کاری",
    reminders: "یادآوری‌ها",
    workReports: "گزارش فعالیت‌ها",
    ai: "دستیار هوش مصنوعی حقوقی",
    transactions: "تاریخچه تراکنش‌ها",
    settlement: "تسویه‌حساب",
    financialReports: "گزارش مالی",
    verification: "احراز صلاحیت",
license: "مدیریت اعتبار پروانه",
experience: "سوابق حرفه‌ای",
licenseInquiry: "سوابق استعلام پروانه",
licenseRenewal: "درخواست تمدید پروانه",
licenseChange: "اعلام تغییر وضعیت پروانه"
};
// خدمات نیازمند تأیید صلاحیت
const RESTRICTED_DASHBOARD_FEATURES = [
    "consultation",
    "representation",
    "documents",
    "pricing",
    "appointments",
    "settlement"
];
// دریافت عنصر صفحه
function dashboardElement(id) {
    return document.getElementById(id);
}
// نمایش امن متن
function dashboardSetText(id, value) {
    const element = dashboardElement(id);
    if (element) {
        element.textContent = value ?? "";
    }
}
// تبدیل اعداد به فارسی
function dashboardNumber(value) {
    return Number(value || 0)
        .toLocaleString("fa-IR");
}
// دریافت اطلاعات ثبت‌نام وکیل
function getDashboardLawyer() {
    try {
        const saved = sessionStorage.getItem(
            DASHBOARD_APPLICATION_KEY
        );
        if (!saved) return null;
        const lawyer = JSON.parse(saved);
        if (
            lawyer.demo !== true ||
            lawyer.phone !== "09000000000" ||
            lawyer.nationalCode !== "0000000000" ||
            !/^TEST-[0-9]{1,10}$/i.test(
                lawyer.licenseNumber || ""
            )
        ) {
            return null;
        }
        return lawyer;
    } catch {
        return null;
    }
}
// بررسی نشست کاربری
function getDashboardSession() {
    try {
        const saved = sessionStorage.getItem(
            DASHBOARD_SESSION_KEY
        );
        if (!saved) return null;
        const session = JSON.parse(saved);
        const lawyer = getDashboardLawyer();
        if (
            !lawyer ||
            session.demo !== true ||
            session.role !== "lawyer" ||
            !Number.isFinite(session.expiresAt) ||
            Date.now() >= session.expiresAt ||
            session.trackingCode !==
                lawyer.trackingCode
        ) {
            sessionStorage.removeItem(
                DASHBOARD_SESSION_KEY
            );
            return null;
        }
        return session;
    } catch {
        return null;
    }
}
// بررسی وضعیت ورود
function isDashboardLoggedIn() {
    return Boolean(getDashboardSession());
}
// بررسی مجوز ارائه خدمات
function canDashboardProvideServices() {
    // در نسخه آزمایشی ارائه خدمات
    // واقعی برای همه حساب‌ها غیرفعال است.
    return false;
}
// بررسی تیک آبی
function hasDashboardBlueTick(){return typeof hasLawyerBlueTick==="function" && hasLawyerBlueTick(dashboardLawyer);}
// ورود به سامانه ثبت‌نام وکلا
function openLawyerAuth() {
    window.location.href =
        "lawyer-auth.html?v=9.0.1.20";
}
// بازگشت به صفحه اصلی
function goDashboardHome() {
    window.location.href =
        "index.html?v=9.0.1";
}
// نمایش محیط مهمان
function showDashboardGuest() {
    dashboardLawyer = null;
    dashboardSession = null;
    dashboardElement(
        "lawyerGuest"
    ).hidden = false;
    dashboardElement(
        "lawyerWorkspace"
    ).hidden = true;
    dashboardElement(
        "dashboardBottomNav"
    ).hidden = true;
}
// نمایش محیط اختصاصی وکیل
function showDashboardWorkspace() {
    dashboardElement(
        "lawyerGuest"
    ).hidden = true;
    dashboardElement(
        "lawyerWorkspace"
    ).hidden = false;
    dashboardElement(
        "dashboardBottomNav"
    ).hidden = false;
    renderDashboardIdentity();
    renderDashboardVerification();
    renderDashboardAvailability();
    renderDashboardStatistics();
    renderDashboardAccount();
    renderDashboardActivities();
    renderDashboardDate();
    renderDashboardProfessionalStatus();
    showDashboardPage(
        dashboardCurrentPage
    );
}
// نمایش مشخصات وکیل
function renderDashboardIdentity() {
    if (!dashboardLawyer) return;
    dashboardSetText(
        "dashboardLawyerName",
        dashboardLawyer.name
    );
    dashboardSetText(
        "dashboardLawyerLicense",
        "شماره پروانه آزمایشی: " +
        dashboardLawyer.licenseNumber
    );
    dashboardSetText(
        "dashboardLawyerLocation",
        dashboardLawyer.workProvince +
        " ـ " +
        dashboardLawyer.workCity
    );
    dashboardElement(
        "dashboardBlueTick"
    ).hidden = !hasDashboardBlueTick();
}
// نمایش وضعیت احراز صلاحیت
function renderDashboardVerification() {
    const status =
        dashboardLawyer?.verification?.status ||
        "pending";
    const verification =
        DASHBOARD_VERIFICATION[status] ||
        DASHBOARD_VERIFICATION.pending;
    const badge = dashboardElement(
        "dashboardVerification"
    );
    badge.className =
        "verificationBadge " +
        verification.css;
    badge.textContent = verification.title;
    const restriction = dashboardElement(
        "serviceRestriction"
    );
    restriction.hidden = false;
    if (status === "approved") {
        restriction.textContent =
            "این سامانه آزمایشی است و ارائه خدمات واقعی هنوز فعال نشده است.";
    } else {
        restriction.textContent =
            "تا زمان تأیید صلاحیت حرفه‌ای، ارائه خدمات به کاربران امکان‌پذیر نیست. دسترسی به ساختار دفتر کار دیجیتال برقرار است.";
    }
}
// نمایش وضعیت فعالیت
function renderDashboardAvailability() {
    const allowed =
        canDashboardProvideServices();
    if (!allowed) {
        dashboardAvailability = "offline";
    }
    const statuses = {
        online: "🟢 آنلاین",
        busy: "🟠 مشغول",
        offline: "⚪ آفلاین"
    };
    dashboardSetText(
        "currentAvailability",
        statuses[dashboardAvailability]
    );
    const buttons = {
        online: "availabilityOnline",
        busy: "availabilityBusy",
        offline: "availabilityOffline"
    };
    Object.entries(buttons).forEach(
        ([status, id]) => {
            const button =
                dashboardElement(id);
            if (!button) return;
            button.disabled = !allowed;
            button.classList.toggle(
                "selected",
                dashboardAvailability === status
            );
        }
    );
}
// تغییر وضعیت فعالیت
function setLawyerAvailability(status) {
    if (!isDashboardLoggedIn()) {
        openLawyerAuth();
        return;
    }
    if (!canDashboardProvideServices()) {
        alert(
            "ارائه خدمات در نسخه آزمایشی غیرفعال است."
        );
        return;
    }
    if (![
        "online",
        "busy",
        "offline"
    ].includes(status)) return;
    dashboardAvailability = status;
    renderDashboardAvailability();
}
// نمایش آمار داشبورد
function renderDashboardStatistics() {
    dashboardSetText(
        "statNewRequests",
        dashboardNumber(0)
    );
    dashboardSetText(
        "statActiveCases",
        dashboardNumber(0)
    );
    dashboardSetText(
        "statTodayEvents",
        dashboardNumber(0)
    );
    dashboardSetText(
        "statMonthlyIncome",
        dashboardNumber(0)
    );
    const badge = dashboardElement("notificationBadge");
    const count = getDashboardWarnings().length;
    badge.hidden = !count;
    badge.textContent = dashboardNumber(count);
}
// نمایش تاریخ شمسی
function renderDashboardDate() {
    try {
        const date = new Intl.DateTimeFormat(
            "fa-IR-u-ca-persian",
            {
                timeZone: "Asia/Tehran",
                weekday: "long",
                year: "numeric",
                month: "long",
                day: "numeric"
            }
        ).format(new Date());
        dashboardSetText(
            "dashboardTodayDate",
            date
        );
    } catch {
        dashboardSetText(
            "dashboardTodayDate",
            new Date().toLocaleDateString("fa-IR")
        );
    }
}
// افزودن اطلاعات حساب
function appendDashboardDetail(
    container,
    title,
    value
) {
    const row = document.createElement("p");
    const label = document.createElement("strong");
    label.textContent = title + ": ";
    const content = document.createTextNode(
        String(value ?? "")
    );
    row.appendChild(label);
    row.appendChild(content);
    container.appendChild(row);
}
// نمایش اطلاعات حساب کاربری
function renderDashboardAccount() {
    if (!dashboardLawyer) return;
    const container = dashboardElement(
        "dashboardAccountDetails"
    );
    container.textContent = "";
    const authorities = {
        bar: "کانون وکلای دادگستری",
        judiciary: "مرکز وکلا، کارشناسان رسمی و مشاوران خانواده قوه قضائیه"
    };
    const degrees = {
        bachelor: "کارشناسی",
        master: "کارشناسی ارشد",
        doctorate: "دکتری"
    };
    const status =
        dashboardLawyer.verification?.status ||
        "pending";
    const verification =
        DASHBOARD_VERIFICATION[status] ||
        DASHBOARD_VERIFICATION.pending;
    const details = [
        [
            "نام و نام خانوادگی",
            dashboardLawyer.name
        ],
        [
            "شماره پروانه آزمایشی",
            dashboardLawyer.licenseNumber
        ],
        [
            "مرجع صدور پروانه",
            authorities[
                dashboardLawyer.licenseAuthority
            ] || "ثبت نشده"
        ],
        [
            "کانون یا واحد مربوط",
            dashboardLawyer.authorityBranch
        ],
        [
            "محل فعالیت",
            dashboardLawyer.workProvince +
            " ـ " +
            dashboardLawyer.workCity
        ],
        [
            "سابقه وکالت",
            getDashboardReports().experience?.totalProfessionalExperience || "تعیین نشده"
        ],
        [
            "مدرک تحصیلی",
            degrees[dashboardLawyer.degree] ||
            "ثبت نشده"
        ],
        [
            "کد رهگیری عضویت",
            dashboardLawyer.trackingCode
        ],
        [
            "وضعیت احراز صلاحیت",
            verification.title
        ],
        [
            "فرم درخواست عضویت",
            dashboardLawyer.membershipConfirmation
                ?.confirmed
                ? "تأیید آزمایشی شده"
                : "تأیید نشده"
        ],
        [
            "تیک آبی",
            hasDashboardBlueTick()
                ? "اعطا شده"
                : "اعطا نشده"
        ]
    ];
    details.push(...getDashboardProfessionalRows());
    details.forEach(([title, value]) => {
        appendDashboardDetail(
            container,
            title,
            value
        );
    });
}
// افزودن فعالیت به داشبورد
function appendDashboardActivity(
    container,
    icon,
    title,
    description,
    date
) {
    const item = document.createElement("div");
    item.className = "dashboardActivityItem";
    const iconElement =
        document.createElement("div");
    iconElement.className = "activityIcon";
    iconElement.textContent = icon;
    const content =
        document.createElement("div");
    content.className = "activityContent";
    const heading =
        document.createElement("h4");
    heading.textContent = title;
    const paragraph =
        document.createElement("p");
    paragraph.textContent = description;
    content.appendChild(heading);
    content.appendChild(paragraph);
    item.appendChild(iconElement);
    item.appendChild(content);
    if (date) {
        const parsedDate = new Date(date);
        if (!Number.isNaN(
            parsedDate.getTime()
        )) {
            const time =
                document.createElement("span");
            time.className = "activityTime";
            time.textContent =
                parsedDate.toLocaleDateString(
                    "fa-IR"
                );
            item.appendChild(time);
        }
    }
    container.appendChild(item);
}
// نمایش فعالیت‌های اخیر
function renderDashboardActivities() {
    if (!dashboardLawyer) return;
    const container = dashboardElement(
        "dashboardRecentActivities"
    );
    container.textContent = "";
    if (dashboardSession?.loginAt) {
        appendDashboardActivity(
            container,
            "🔐",
            "ورود به حساب کاربری",
            "ورود آزمایشی موفق به سامانه",
            dashboardSession.loginAt
        );
    }
    if (
        dashboardLawyer.membershipConfirmation
            ?.confirmed
    ) {
        appendDashboardActivity(
            container,
            "📄",
            "تأیید فرم درخواست عضویت",
            "فرم عضویت به‌صورت آزمایشی تأیید شد.",
            dashboardLawyer
                .membershipConfirmation
                .confirmedAt
        );
    }
    appendDashboardActivity(
        container,
        "📋",
        "ثبت درخواست عضویت",
        "درخواست عضویت آزمایشی در سامانه ثبت شد.",
        dashboardLawyer.createdAt
    );
}
// مدیریت نوار ناوبری
function showDashboardPage(page) {
    if (!isDashboardLoggedIn()) {
        showDashboardGuest();
        return;
    }
    if (!DASHBOARD_PAGES[page]) return;
    dashboardCurrentPage = page;
    document.querySelectorAll(
        ".dashboardPage"
    ).forEach(section => {
        const active =
            section.id === DASHBOARD_PAGES[page];
        section.classList.toggle(
            "active",
            active
        );
        section.hidden = !active;
    });
    document.querySelectorAll(
        ".dashboardNavItem"
    ).forEach(button => {
        const active =
            button.dataset.page === page;
        button.classList.toggle(
            "active",
            active
        );
        if (active) {
            button.setAttribute(
                "aria-current",
                "page"
            );
        } else {
            button.removeAttribute(
                "aria-current"
            );
        }
    });
    window.scrollTo(0, 0);
}
// مدیریت امکانات داشبورد
function openDashboardFeature(feature) {
    if (!isDashboardLoggedIn()) {
        openLawyerAuth();
        return;
    }
    if (!DASHBOARD_FEATURES[feature]) return;
    if (
        feature === "membership" ||
        feature === "verification"
    ) {
        openLawyerAuth();
        return;
    }
    if (feature === "blueTick") {
        showDashboardBlueTickStatus();
        return;
    }
    if (["license","experience","licenseInquiry"].includes(feature)) {
        alert(getDashboardProfessionalDetails(feature).join("\n")); return;
    }
    if (feature === "notifications") {
        alert(
            getDashboardWarnings().join("\n") || "در حال حاضر اعلان جدیدی وجود ندارد."
        );
        return;
    }
    if (
        RESTRICTED_DASHBOARD_FEATURES
            .includes(feature) &&
        !canDashboardProvideServices()
    ) {
        alert(
            "بخش " +
            DASHBOARD_FEATURES[feature] +
            " در نسخه آزمایشی فعال نیست."
        );
        return;
    }
    alert(
        DASHBOARD_FEATURES[feature] +
        "\n\n" +
        "این بخش در مراحل بعدی توسعه فعال خواهد شد."
    );
}
// نمایش وضعیت تیک آبی
function showDashboardBlueTickStatus() {
    if (!dashboardLawyer) return;
    const blueTick = typeof getLawyerBlueTickStatus === "function" ? getLawyerBlueTickStatus(dashboardLawyer) : null;
    if (!blueTick) {
        alert(
            "ارزیابی اولیه تیک آبی موجود نیست."
        );
        return;
    }
    const lines = [
        "وضعیت تیک آبی",
        "",
        blueTick.eligible
            ? "واجد شرایط اولیه"
            : "شرایط اولیه تکمیل نیست",
        "",
        "تعداد معیارهای احرازشده: " +
        dashboardNumber(blueTick.passedCount) +
        " از " +
        dashboardNumber(blueTick.totalCriteria),
        ""
    ];
    if (Array.isArray(blueTick.criteria)) {
        blueTick.criteria.forEach(criterion => {
            lines.push(
                (criterion.passed ? "✅ " : "❌ ") +
                criterion.title
            );
        });
    }
    lines.push(
        "",
        hasDashboardBlueTick()
            ? "تیک آبی اعطا شده است."
            : "تیک آبی هنوز اعطا نشده است."
    );
    alert(lines.join("\n"));
}
// خروج از حساب کاربری
function logoutDashboardLawyer() {
    if (!confirm(
        "آیا از حساب کاربری خارج می‌شوید؟"
    )) return;
    try {
        sessionStorage.removeItem(
            DASHBOARD_SESSION_KEY
        );
    } catch {
        alert("خروج از حساب ناموفق بود.");
        return;
    }
    dashboardLawyer = null;
    dashboardSession = null;
    dashboardCurrentPage = "home";
    dashboardAvailability = "offline";
    showDashboardGuest();
    window.scrollTo(0, 0);
    alert(
        "با موفقیت از حساب کاربری خارج شدید."
    );
}
// بررسی اعتبار نشست
function checkDashboardSession() {
    const session = getDashboardSession();
    if (!session) {
        const wasLoggedIn =
            Boolean(dashboardSession);
        showDashboardGuest();
        if (wasLoggedIn) {
            alert(
                "اعتبار نشست پایان یافته است. لطفاً دوباره وارد شوید."
            );
        }
        return;
    }
    dashboardSession = session;
    dashboardLawyer = getDashboardLawyer();
    renderDashboardProfessionalStatus();
    renderDashboardIdentity();
    renderDashboardAccount();
}
// راه‌اندازی داشبورد
function initializeLawyerDashboard() {
    dashboardSession = getDashboardSession();
    dashboardLawyer = getDashboardLawyer();
    if (
        !dashboardSession ||
        !dashboardLawyer
    ) {
        showDashboardGuest();
        return;
    }
    showDashboardWorkspace();
}
// اجرای اولیه
document.addEventListener(
    "DOMContentLoaded",
    () => {
        initializeLawyerDashboard();
        setInterval(
            checkDashboardSession,
            30000
        );
    }
);
// بررسی هنگام بازگشت به صفحه
window.addEventListener(
    "pageshow",
    initializeLawyerDashboard
);
function getDashboardReports(){
 const d=dashboardLawyer||{};
 const license=d.license&&typeof getLawyerLicenseReport==="function"?getLawyerLicenseReport(d.license):null;
 const inquiry=d.inquiry&&d.license&&typeof getLawyerInquiryReport==="function"?getLawyerInquiryReport(d.inquiry,d.license):null;
 const result=typeof calculateProfessionalExperience==="function"?calculateProfessionalExperience(d):null;
 const experience=result?.valid&&typeof getProfessionalExperienceReport==="function"?getProfessionalExperienceReport(result):null;
 const blue=typeof getLawyerBlueTickStatus==="function"?getLawyerBlueTickStatus(d):null;
 return {license,inquiry,experience,blue};
}
function getDashboardWarnings(){
 if(!dashboardLawyer)return [];
 const {license,inquiry}=getDashboardReports(); const a=[];
 if(dashboardLawyer.verification?.status==="pending")a.push("درخواست عضویت در انتظار بررسی است.");
 if(!license)a.push("اطلاعات پروانه نیازمند تکمیل است.");
 else {if(license.status!=="valid")a.push(license.title||"اعتبار پروانه تأیید نشده است.");if(license.warning)a.push(license.warning.message||("روز باقی‌مانده: "+dashboardNumber(license.remainingDays)));}
 if(inquiry&&inquiry.status!=="current")a.push(inquiry.title||"استعلام نیازمند بررسی است.");
 if(typeof hasBlockingLicenseChangeReport==="function"&&dashboardLawyer.licenseChange&&hasBlockingLicenseChangeReport(dashboardLawyer.licenseChange))a.push("گزارش تغییر وضعیت در انتظار بررسی است.");
 return a;
}
function getDashboardProfessionalRows(){
 const {license:l,inquiry:i,experience:e,blue:b}=getDashboardReports();
 return [["وضعیت پروانه",l?.title],["پایان اعتبار",l?.expiryDatePersian||formatDashboardDate(l?.expiryDate)],["روز باقی‌مانده",Number.isFinite(l?.remainingDays)?dashboardNumber(l.remainingDays):null],["کارآموزی واقعی",e?.actualInternshipExperience],["کارآموزی قابل احتساب",e?.creditedInternshipExperience],["وکالت پایه یک",e?.fullLawyerExperience],["مجموع سابقه حرفه‌ای",e?.totalProfessionalExperience],["تأیید سابقه",e?.status],["وضعیت استعلام",i?.title],["استعلام بعدی",formatDashboardDate(i?.nextInquiryDate)],["وضعیت تیک آبی",b?.statusTitle]].map(([k,v])=>[k,v??"تعیین نشده"]);
}
function formatDashboardDate(v){return v?(typeof formatLicensePersianDate==="function"?formatLicensePersianDate(v):v):"تعیین نشده";}
function getDashboardProfessionalDetails(feature){const rows=getDashboardProfessionalRows();return (feature==="license"?rows.slice(0,3):feature==="experience"?rows.slice(3,8):rows.slice(8,10)).map(([k,v])=>k+": "+v);}
function renderDashboardProfessionalStatus(){
 const {license:l,inquiry:i,experience:e,blue:b}=getDashboardReports();
 const values={dashboardLicenseStatus:l?.title,dashboardLicenseExpiry:formatDashboardDate(l?.expiryDate),dashboardLicenseRemaining:Number.isFinite(l?.remainingDays)?dashboardNumber(l.remainingDays)+" روز":null,dashboardProfessionalExperience:e?.totalProfessionalExperience,dashboardInquiryStatus:i?.title,dashboardNextInquiry:formatDashboardDate(i?.nextInquiryDate),dashboardBlueTickStatus:b?.statusTitle};
 Object.entries(values).forEach(([k,v])=>dashboardSetText(k,v??"تعیین نشده"));
 const warning=dashboardElement("dashboardLicenseWarning");const alerts=getDashboardWarnings();if(warning){warning.hidden=!alerts.length;warning.textContent=alerts.join(" | ");}
}
// END lawyer-dashboard.js V9.0.1.20
