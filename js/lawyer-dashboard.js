// Lawyer Dashboard
// Version 9.0.1

"use strict";

const DASHBOARD_APPLICATION_KEY="legal_platform_demo_lawyer_application";
const DASHBOARD_SESSION_KEY="legal_platform_demo_lawyer_session";

let dashboardLawyer=null;
let dashboardSession=null;
let dashboardCurrentPage="home";
let dashboardAvailability="offline";

const DASHBOARD_VERIFICATION={
    pending:{title:"🟡 در انتظار بررسی",css:"verificationPending"},
    reviewing:{title:"🔵 در حال بررسی",css:"verificationReviewing"},
    incomplete:{title:"🟠 دارای نقص مدارک",css:"verificationIncomplete"},
    approved:{title:"🟢 تأیید صلاحیت",css:"verificationApproved"},
    rejected:{title:"🔴 رد درخواست",css:"verificationRejected"},
    suspended:{title:"⚫ تعلیق حساب",css:"verificationSuspended"}
};

const DASHBOARD_PAGES={
    home:"dashboardHome",
    requests:"dashboardRequests",
    assistant:"dashboardAssistant",
    income:"dashboardIncome",
    account:"dashboardAccount"
};

const DASHBOARD_FEATURES={
    consultation:"مدیریت مشاوره حقوقی",
    representation:"درخواست‌های وکالت",
    documents:"تنظیم اوراق قضایی",
    pricing:"تعرفه خدمات",
    appointments:"مدیریت نوبت‌ها",
    reviews:"امتیازات و نظرات",
    profile:"پروفایل و رزومه",
    blueTick:"مدیریت تیک آبی",
    membership:"اسناد و مدارک عضویت",
    reports:"گزارش عملکرد",
    support:"پشتیبانی اختصاصی",
    settings:"تنظیمات",
    notifications:"اعلان‌ها",
    calendar:"تقویم کاری شمسی",
    cases:"مدیریت پرونده‌ها",
    hearings:"اوقات دادرسی",
    deadlines:"مهلت‌های قانونی",
    tasks:"فهرست وظایف",
    notes:"یادداشت‌های خصوصی",
    workingHours:"تنظیم ساعات کاری",
    reminders:"یادآوری‌ها",
    workReports:"گزارش فعالیت‌ها",
    ai:"دستیار هوش مصنوعی حقوقی",
    transactions:"تاریخچه تراکنش‌ها",
    settlement:"تسویه‌حساب",
    financialReports:"گزارش مالی",
    verification:"احراز صلاحیت",
    license:"مدیریت اعتبار پروانه",
    licenseRenewal:"درخواست تمدید پروانه",
    licenseChange:"اعلام تغییر وضعیت پروانه",
    licenseInquiry:"سوابق استعلام پروانه",
    experience:"سوابق حرفه‌ای"
};

const RESTRICTED_DASHBOARD_FEATURES=[
    "consultation","representation","documents",
    "pricing","appointments","settlement"
];

function dashboardElement(id){
    return document.getElementById(id);
}

function dashboardSetText(id,value){
    const element=dashboardElement(id);
    if(element)element.textContent=value??"";
}

function dashboardSetHidden(id,hidden){
    const element=dashboardElement(id);
    if(element)element.hidden=hidden;
}

function dashboardNumber(value){
    const number=Number(value);
    return Number.isFinite(number)
        ? number.toLocaleString("fa-IR")
        : "تعیین نشده";
}

function dashboardFormatDate(value){
    if(!value)return "تعیین نشده";
    return typeof formatLicensePersianDate==="function"
        ? formatLicensePersianDate(value)
        : value;
}

// دریافت اطلاعات وکیل

function getDashboardLawyer(){
    try{
        const saved=sessionStorage.getItem(
            DASHBOARD_APPLICATION_KEY
        );
        if(!saved)return null;
        const lawyer=JSON.parse(saved);
        if(!lawyer ||
           lawyer.demo!==true ||
           lawyer.phone!=="09000000000" ||
           lawyer.nationalCode!=="0000000000" ||
           !/^TEST-[0-9]{1,10}$/i.test(
               lawyer.licenseNumber||""
           )){
            return null;
        }
        return lawyer;
    }catch{
        return null;
    }
}

// مدیریت نشست

function getDashboardSession(){
    try{
        const saved=sessionStorage.getItem(
            DASHBOARD_SESSION_KEY
        );
        if(!saved)return null;
        const session=JSON.parse(saved);
        const lawyer=getDashboardLawyer();

        if(!lawyer || !session ||
           session.demo!==true ||
           session.role!=="lawyer" ||
           !Number.isFinite(session.expiresAt) ||
           Date.now()>=session.expiresAt ||
           session.trackingCode!==lawyer.trackingCode){
            sessionStorage.removeItem(
                DASHBOARD_SESSION_KEY
            );
            return null;
        }
        return session;
    }catch{
        return null;
    }
}

function isDashboardLoggedIn(){
    return Boolean(getDashboardSession());
}

// دریافت گزارش اعتبار پروانه

function getDashboardLicenseReport(){
    if(!dashboardLawyer?.license ||
       typeof getLawyerLicenseReport!=="function"){
        return null;
    }
    return getLawyerLicenseReport(
        dashboardLawyer.license
    );
}

// دریافت گزارش استعلام

function getDashboardInquiryReport(){
    if(!dashboardLawyer?.inquiry ||
       !dashboardLawyer?.license ||
       typeof getLawyerInquiryReport!=="function"){
        return null;
    }
    return getLawyerInquiryReport(
        dashboardLawyer.inquiry,
        dashboardLawyer.license
    );
}

// محاسبه به‌روز سابقه حرفه‌ای

function getDashboardExperienceReport(){
    if(!dashboardLawyer ||
       typeof calculateProfessionalExperience!=="function" ||
       typeof getProfessionalExperienceReport!=="function"){
        return null;
    }

    const result=calculateProfessionalExperience(
        dashboardLawyer
    );

    if(!result?.valid)return null;

    return getProfessionalExperienceReport(result);
}

// بررسی شرایط حرفه‌ای فعالیت

function meetsDashboardServiceRequirements(){
    return typeof meetsLawyerServiceRequirements==="function" &&
        meetsLawyerServiceRequirements(dashboardLawyer);
}

// خدمات واقعی در نسخه آزمایشی غیرفعال است

function canDashboardProvideServices(){
    return false;
}

// ارزیابی پویای تیک آبی

function getDashboardBlueTickReport(){
    if(!dashboardLawyer ||
       typeof getLawyerBlueTickStatus!=="function"){
        return null;
    }
    return getLawyerBlueTickStatus(dashboardLawyer);
}

function hasDashboardBlueTick(){
    return typeof hasLawyerBlueTick==="function" &&
        hasLawyerBlueTick(dashboardLawyer);
}

// دریافت هشدارهای حساب

function getDashboardAlerts(){
    const alerts=[];
    if(!dashboardLawyer)return alerts;

    const license=getDashboardLicenseReport();
    const inquiry=getDashboardInquiryReport();
    const verification=dashboardLawyer.verification;
    const blueTick=getDashboardBlueTickReport();

    if(verification?.status==="pending"){
        alerts.push(
            "درخواست عضویت در انتظار بررسی مدیریت است."
        );
    }

    if(!license){
        alerts.push(
            "اطلاعات اعتبار پروانه نیازمند تکمیل است."
        );
    }else{
        if(Number.isFinite(license.remainingDays)){
            if(license.remainingDays<0){
                alerts.push(
                    "اعتبار زمانی پروانه وکالت پایان یافته است."
                );
            }else if(license.remainingDays===0){
                alerts.push(
                    "امروز آخرین روز اعتبار پروانه وکالت است."
                );
            }else if(license.warning){
                alerts.push(
                    dashboardNumber(license.remainingDays)+
                    " روز تا پایان اعتبار پروانه باقی مانده است."
                );
            }
        }

        if(["suspended","revoked","deposited",
            "prohibited","restricted"].includes(license.status)){
            alerts.push(
                "وضعیت فعلی پروانه مانع ارائه خدمات است."
            );
        }

        if(license.status==="renewalPending"){
            alerts.push(
                "درخواست تمدید پروانه در انتظار بررسی است."
            );
        }
    }

    if(inquiry){
        const messages={
            required:"استعلام اولیه پروانه انجام نشده است.",
            upcoming:"موعد استعلام دوره‌ای پروانه نزدیک است.",
            due:"موعد استعلام دوره‌ای پروانه فرا رسیده است.",
            grace:"استعلام پروانه در مهلت ارفاقی قرار دارد.",
            overdue:"مهلت استعلام دوره‌ای پروانه پایان یافته است.",
            blocked:"نتیجه استعلام مانع ارائه خدمات است."
        };

        if(messages[inquiry.status]){
           