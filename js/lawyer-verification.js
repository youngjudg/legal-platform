// ماژول احراز صلاحیت و تیک آبی وکلا
// Version 9.0.2

"use strict";

const LAWYER_VERIFICATION_STATUSES = {
    pending:{title:"در انتظار بررسی",icon:"🟡"},
    reviewing:{title:"در حال بررسی",icon:"🔵"},
    incomplete:{title:"نقص مدارک",icon:"🟠"},
    approved:{title:"تأیید صلاحیت",icon:"🟢"},
    rejected:{title:"رد درخواست",icon:"🔴"},
    suspended:{title:"تعلیق حساب",icon:"⚫"}
};

const BLUE_TICK_REQUIREMENTS = Object.freeze({
    minimumExperience:5,
    acceptedDegrees:Object.freeze([
        "master",
        "doctorate"
    ]),
    minimumCases:150,
    disciplinaryHistory:"no"
});

const LAWYER_DEGREE_TITLES = Object.freeze({
    bachelor:"کارشناسی",
    master:"کارشناسی ارشد",
    doctorate:"دکتری"
});

const BLUE_TICK_STATUSES = {
    ineligible:"⚪ شرایط دریافت تیک آبی تکمیل نیست",
    pending:"🟡 واجد شرایط اولیه؛ در انتظار تأیید",
    approved:"🔵 دارای تیک آبی تأییدشده",
    inactive:"⚫ تیک آبی غیرفعال"
};

// اعتبارسنجی مقادیر عددی تنظیمات

function isValidBlueTickNumber(value){
    return typeof value==="number" &&
        Number.isSafeInteger(value) &&
        value>=0;
}

// دریافت و اعتبارسنجی تنظیمات مرکزی

function getBlueTickRequirements(){

    const config=
        typeof getBlueTickConfig==="function"
        ? getBlueTickConfig()
        : null;

    const validConfig=
        !!config &&
        typeof config==="object" &&
        !Array.isArray(config);

    const safeConfig=validConfig?config:{};

    const minimumExperience=
        safeConfig.minimumExperienceYears!==undefined
        ? safeConfig.minimumExperienceYears
        : safeConfig.minimumExperience!==undefined
        ? safeConfig.minimumExperience
        : BLUE_TICK_REQUIREMENTS.minimumExperience;

    const minimumCases=
        safeConfig.minimumCaseCount!==undefined
        ? safeConfig.minimumCaseCount
        : BLUE_TICK_REQUIREMENTS.minimumCases;

    const acceptedDegrees=
        safeConfig.acceptedDegrees!==undefined
        ? safeConfig.acceptedDegrees
        : BLUE_TICK_REQUIREMENTS.acceptedDegrees;

    const validExperience=
        isValidBlueTickNumber(minimumExperience);

    const validCases=
        isValidBlueTickNumber(minimumCases);

    const validDegrees=
        Array.isArray(acceptedDegrees) &&
        acceptedDegrees.length>0 &&
        acceptedDegrees.every(degree=>
            Object.prototype.hasOwnProperty.call(
                LAWYER_DEGREE_TITLES,
                degree
            )
        );

    const validEnabled=
        safeConfig.enabled===undefined ||
        typeof safeConfig.enabled==="boolean";

    const configurationValid=
        validConfig &&
        validExperience &&
        validCases &&
        validDegrees &&
        validEnabled;

    return {
        enabled:configurationValid &&
            safeConfig.enabled!==false,

        configurationValid,

        minimumExperience:
            validExperience
            ? minimumExperience
            : null,

        minimumCases:
            validCases
            ? minimumCases
            : null,

        acceptedDegrees:
            validDegrees
            ? [...new Set(acceptedDegrees)]
            : [],

        disciplinaryHistory:"no"
    };
}

// تولید عنوان پویای مدارک تحصیلی

function getBlueTickDegreeTitle(degrees){

    if(!Array.isArray(degrees) ||
       degrees.length===0){

        return "مدارک تحصیلی قابل قبول تعیین نشده است";
    }

    const titles=degrees
        .map(degree=>LAWYER_DEGREE_TITLES[degree])
        .filter(Boolean);

    return "مدرک تحصیلی قابل قبول: "+
        titles.join(" یا ");
}

// محاسبه سابقه حرفه‌ای

function getBlueTickExperience(data,refresh=false){

    if(!data)return null;

    if(refresh){

        if(typeof calculateProfessionalExperience
            !=="function"){

            return null;
        }

        return calculateProfessionalExperience(data);
    }

    return data.professionalExperience || null;
}

// بررسی گزارش محدودکننده پروانه

function isBlueTickLicenseChangeClear(data){

    if(!data ||
       !data.licenseChange ||
       !Array.isArray(data.licenseChange.reports) ||
       typeof hasBlockingLicenseChangeReport
       !=="function"){

        return false;
    }

    return hasBlockingLicenseChangeReport(
        data.licenseChange
    )===false;
}

// ارزیابی شرایط اولیه و نهایی تیک آبی

function evaluateBlueTick(data={},options={}){

    data=data || {};

    const requirements=getBlueTickRequirements();

    const experience=getBlueTickExperience(
        data,
        options.refreshExperience===true
    );

    const months=experience?.valid===true
        ? experience.totalMonths
        : null;

    const rawCaseCount=data.caseCount;

    const caseCount=Number(rawCaseCount);

    const validCaseCount=(
        typeof rawCaseCount==="number" ||
        (
            typeof rawCaseCount==="string" &&
            /^[0-9]+$/.test(rawCaseCount.trim())
        )
    ) &&
        Number.isSafeInteger(caseCount) &&
        caseCount>=0;

    const expiryDate=
        data.license?.expiryDate ||
        data.expiryDate;

    const remainingDays=
        typeof getLicenseRemainingDays==="function"
        ? getLicenseRemainingDays(expiryDate)
        : null;

    const criteria=[

        {
            title:requirements.minimumExperience!==null
                ? "حداقل "+
                  requirements.minimumExperience+
                  " سال سابقه حرفه‌ای قابل احتساب"
                : "تنظیمات سابقه حرفه‌ای نامعتبر است",

            passed:
                requirements.minimumExperience!==null &&
                Number.isFinite(months) &&
                months>=0 &&
                months>=requirements.minimumExperience*12
        },

        {
            title:getBlueTickDegreeTitle(
                requirements.acceptedDegrees
            ),

            passed:requirements.acceptedDegrees.includes(
                data.degree
            )
        },

        {
            title:requirements.minimumCases!==null
                ? "سابقه وکالت در حداقل "+
                  requirements.minimumCases+
                  " پرونده"
                : "تنظیمات تعداد پرونده‌ها نامعتبر است",

            passed:
                requirements.minimumCases!==null &&
                validCaseCount &&
                caseCount>=requirements.minimumCases
        },

        {
            title:"فقدان سابقه محکومیت انتظامی",

            passed:data.disciplinaryHistory===
                requirements.disciplinaryHistory
        },

        {
            title:"عدم انقضای زمانی پروانه وکالت",

            passed:Number.isFinite(remainingDays) &&
                remainingDays>=0
        }
    ];

    const passedCount=criteria.filter(
        item=>item.passed
    ).length;

    const eligible=
        requirements.configurationValid &&
        requirements.enabled &&
        passedCount===criteria.length;

    const finalCriteria=[

        {
            title:"تأیید سابقه حرفه‌ای",

            passed:
                experience?.valid===true &&
                experience?.verified===true
        },

        {
            title:"اعتبار تأییدشده پروانه وکالت",

            passed:
                !!data.license &&
                typeof canProvideServicesByLicense
                ==="function" &&
                canProvideServicesByLicense(
                    data.license
                )===true
        },

        {
            title:"اعتبار استعلام پروانه",

            passed:
                !!data.inquiry &&
                typeof canAcceptRequestsByInquiry
                ==="function" &&
                canAcceptRequestsByInquiry(
                    data.inquiry,
                    data.license
                )===true
        },

        {
            title:"تأیید صلاحیت حرفه‌ای وکیل",

            passed:
                data.verification?.status==="approved" &&
                data.verification?.professionalVerified
                ===true
        },

        {
            title:"فقدان گزارش محدودکننده تغییر وضعیت پروانه",

            passed:isBlueTickLicenseChangeClear(data)
        }
    ];

    const verified=
        eligible &&
        finalCriteria.every(
            item=>item.passed===true
        );

    const managementApproved=
        data.verification?.blueTickAwarded===true;

    const awarded=
        verified && managementApproved;

    let status="ineligible";

    if(awarded){

        status="approved";

    }else if(managementApproved){

        status="inactive";

    }else if(eligible){

        status="pending";
    }

    return {
        eligible,
        passedCount,
        totalCriteria:criteria.length,
        criteria,
        finalCriteria,
        experienceMonths:months,
        configurationValid:
            requirements.configurationValid,
        verified,
        managementApproved,
        awarded,
        status,
        statusTitle:BLUE_TICK_STATUSES[status],
        evaluatedAt:new Date().toISOString(),
        demo:true
    };
}

// دریافت اطلاعات فرم ثبت‌نام

function getBlueTickFormData(){

    const professionalData=
        typeof collectLawyerProfessionalData
        ==="function"
        ? collectLawyerProfessionalData()
        : null;

    return {
        ...(professionalData || {}),

        degree:lawyerValue("degree"),

        caseCount:lawyerNormalizeDigits(
            lawyerValue("caseCount")
        ),

        disciplinaryHistory:lawyerValue(
            "disciplinaryHistory"
        ),

        demo:true
    };
}

// نمایش ارزیابی اولیه

function renderBlueTickPreview(){

    const container=document.getElementById(
        "blueTickPreview"
    );

    if(!container)return;

    const result=evaluateBlueTick(
        getBlueTickFormData()
    );

    container.textContent="";

    const title=document.createElement("h3");

    title.textContent=
        "🔷 بررسی اولیه شرایط دریافت تیک آبی";

    container.appendChild(title);

    if(!result.configurationValid){

        const warning=document.createElement("p");

        warning.textContent=
            "تنظیمات ارزیابی تیک آبی نامعتبر است.";

        warning.style.color="#b91c1c";

        container.appendChild(warning);
    }

    result.criteria.forEach(item=>{

        const row=document.createElement("p");

        row.textContent=
            (item.passed?"✅ ":"❌ ")+item.title;

        container.appendChild(row);
    });

    if(Number.isFinite(result.experienceMonths)){

        const row=document.createElement("p");

        const years=Math.floor(
            result.experienceMonths/12
        );

        const months=result.experienceMonths%12;

        row.textContent=
            "سابقه حرفه‌ای قابل احتساب: "+
            years.toLocaleString("fa-IR")+
            " سال و "+
            months.toLocaleString("fa-IR")+
            " ماه";

        container.appendChild(row);
    }

    const summary=document.createElement("p");

    summary.textContent=
        "شرایط اولیه احرازشده بر اساس اطلاعات اظهارشده: "+
        result.passedCount.toLocaleString("fa-IR")+
        " از "+
        result.totalCriteria.toLocaleString("fa-IR");

    container.appendChild(summary);

    const conclusion=document.createElement("p");

    conclusion.textContent=result.statusTitle;

    conclusion.style.fontWeight="bold";

    conclusion.style.color=result.eligible
        ? "#9a741d"
        : "#777";

    container.appendChild(conclusion);

    const notice=document.createElement("p");

    notice.textContent=
        "اعطای تیک آبی منوط به بررسی مدارک، تأیید سابقه حرفه‌ای، اعتبار پروانه، استعلام معتبر، فقدان گزارش محدودکننده و تأیید مدیریت پلتفرم است. برخورداری از شرایط اولیه به معنای اعطای تیک آبی نیست.";

    container.appendChild(notice);

    return result;
}

// ایجاد پرونده احراز صلاحیت

function createLawyerVerification(){

    const now=new Date().toISOString();

    return {
        status:"pending",
        submittedAt:now,
        reviewedAt:null,
        approvedAt:null,
        reviewerId:null,
        rejectionReason:null,
        missingDocuments:[],
        professionalVerified:false,
        blueTickAwarded:false,
        blueTickAwardedAt:null,
        blueTickAwardedBy:null,

        history:[{
            status:"pending",
            date:now,
            description:"ثبت آزمایشی درخواست عضویت"
        }],

        demo:true
    };
}

// عنوان وضعیت احراز صلاحیت

function getLawyerVerificationTitle(status){

    const definition=
        LAWYER_VERIFICATION_STATUSES[status];

    return definition
        ? definition.icon+" "+definition.title
        : "وضعیت نامشخص";
}

// بررسی صلاحیت پذیرش درخواست

function meetsLawyerServiceRequirements(application){

    if(!application ||
       application.verification?.status!=="approved" ||
       application.verification?.professionalVerified
       !==true){

        return false;
    }

    if(typeof canProvideServicesByLicense
       !=="function" ||

       canProvideServicesByLicense(
           application.license
       )!==true){

        return false;
    }

    if(typeof canAcceptRequestsByInquiry
       !=="function" ||

       canAcceptRequestsByInquiry(
           application.inquiry,
           application.license
       )!==true){

        return false;
    }

    if(!isBlueTickLicenseChangeClear(application)){

        return false;
    }

    return true;
}

// ارائه خدمات واقعی در نسخه آزمایشی ممنوع است

function canLawyerProvideServices(application){

    return false;
}

// بررسی اعتبار فعلی تیک آبی

function hasLawyerBlueTick(application){

    if(!application)return false;

    return getLawyerBlueTickStatus(
        application
    ).awarded===true;
}

// دریافت وضعیت فعلی تیک آبی

function getLawyerBlueTickStatus(application){

    return evaluateBlueTick(
        application || {},
        {
            refreshExperience:!!application
        }
    );
}

// ایجاد کد رهگیری آزمایشی

function generateLawyerTrackingCode(){

    const timestamp=Date.now()
        .toString(36)
        .toUpperCase();

    const random=Math.random()
        .toString(36)
        .substring(2,8)
        .toUpperCase();

    return "LAW-TEST-"+timestamp+"-"+random;
}

// END lawyer-verification.js V9.0.2
