// ماژول احراز صلاحیت و تیک آبی وکلا
// Version 9.0.1

"use strict";

const LAWYER_VERIFICATION_STATUSES = {
    pending: {title:"در انتظار بررسی",icon:"🟡"},
    reviewing: {title:"در حال بررسی",icon:"🔵"},
    incomplete: {title:"نقص مدارک",icon:"🟠"},
    approved: {title:"تأیید صلاحیت",icon:"🟢"},
    rejected: {title:"رد درخواست",icon:"🔴"},
    suspended: {title:"تعلیق حساب",icon:"⚫"}
};

const BLUE_TICK_REQUIREMENTS = {
    minimumExperience:5,
    acceptedDegrees:["master","doctorate"],
    minimumCases:150,
    disciplinaryHistory:"no"
};

const LAWYER_DEGREE_TITLES = {
    bachelor:"کارشناسی",
    master:"کارشناسی ارشد",
    doctorate:"دکتری"
};

const BLUE_TICK_STATUSES = {
    ineligible:"⚪ شرایط دریافت تیک آبی تکمیل نیست",
    pending:"🟡 واجد شرایط اولیه؛ در انتظار تأیید",
    approved:"🔵 دارای تیک آبی تأییدشده",
    inactive:"⚫ تیک آبی غیرفعال"
};

// دریافت معیارها از تنظیمات مرکزی

function getBlueTickRequirements(){
    const config=typeof getBlueTickConfig==="function"
        ? getBlueTickConfig() : {};
    return {
        enabled:config.enabled!==false,
        minimumExperience:Number(
            config.minimumExperienceYears ??
            config.minimumExperience ??
            BLUE_TICK_REQUIREMENTS.minimumExperience
        ),
        acceptedDegrees:Array.isArray(config.acceptedDegrees)
            ? config.acceptedDegrees
            : BLUE_TICK_REQUIREMENTS.acceptedDegrees,
        minimumCases:Number(
            config.minimumCaseCount ??
            BLUE_TICK_REQUIREMENTS.minimumCases
        ),
        disciplinaryHistory:"no"
    };
}

// محاسبه سابقه حرفه‌ای قابل احتساب

function getBlueTickExperience(data,refresh=false){
    if(!data)return null;

    if(refresh &&
       typeof calculateProfessionalExperience==="function"){
        return calculateProfessionalExperience(data);
    }

    return data.professionalExperience || null;
}

// بررسی شرایط اولیه و نهایی

function evaluateBlueTick(data={},options={}){
    const requirements=getBlueTickRequirements();
    const experience=getBlueTickExperience(
        data,options.refreshExperience===true
    );
    const months=experience?.valid===true
        ? experience.totalMonths : null;

    const caseCount=Number(data.caseCount);

    const expiryDate=data.license?.expiryDate ||
        data.expiryDate;

    const remainingDays=
        typeof getLicenseRemainingDays==="function"
        ? getLicenseRemainingDays(expiryDate)
        : null;

    const criteria=[
        {
            title:"حداقل "+requirements.minimumExperience
                +" سال سابقه حرفه‌ای قابل احتساب",
            passed:Number.isFinite(months) &&
                months>=requirements.minimumExperience*12
        },
        {
            title:"حداقل مدرک کارشناسی ارشد",
            passed:requirements.acceptedDegrees.includes(
                data.degree
            )
        },
        {
            title:"سابقه وکالت در حداقل "
                +requirements.minimumCases+" پرونده",
            passed:data.caseCount!=="" &&
                data.caseCount!=null &&
                Number.isInteger(caseCount) &&
                caseCount>=requirements.minimumCases
        },
        {
            title:"فقدان سابقه محکومیت انتظامی",
            passed:data.disciplinaryHistory==="no"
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

    const eligible=requirements.enabled &&
        passedCount===criteria.length;

    const verifiedExperience=
        experience?.verified===true;

    const verifiedLicense=
        !!data.license &&
        typeof canProvideServicesByLicense==="function" &&
        canProvideServicesByLicense(data.license);

    const validInquiry=
        !!data.inquiry &&
        typeof canAcceptRequestsByInquiry==="function" &&
        canAcceptRequestsByInquiry(
            data.inquiry,data.license
        );

    const professionalVerified=
        data.verification?.status==="approved" &&
        data.verification?.professionalVerified===true;

    const finalCriteria=[
        {
            title:"تأیید سابقه حرفه‌ای",
            passed:verifiedExperience
        },
        {
            title:"اعتبار تأییدشده پروانه وکالت",
            passed:verifiedLicense
        },
        {
            title:"اعتبار استعلام پروانه",
            passed:validInquiry
        },
        {
            title:"تأیید صلاحیت حرفه‌ای وکیل",
            passed:professionalVerified
        }
    ];

    const verified=eligible &&
        finalCriteria.every(item=>item.passed);

    const managementApproved=
        data.verification?.blueTickAwarded===true;

    const awarded=verified && managementApproved;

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
        typeof collectLawyerProfessionalData==="function"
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

// نمایش ارزیابی اولیه تیک آبی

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
    title.textContent="🔷 بررسی اولیه شرایط دریافت تیک آبی";
    container.appendChild(title);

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
            years.toLocaleString("fa-IR")+" سال و "+
            months.toLocaleString("fa-IR")+" ماه";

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
        ? "#9a741d" : "#777";

    container.appendChild(conclusion);

    const notice=document.createElement("p");
    notice.textContent=
        "اعطای تیک آبی منوط به بررسی مدارک، تأیید سابقه حرفه‌ای، اعتبار پروانه، استعلام معتبر و تأیید مدیریت پلتفرم است. برخورداری از شرایط اولیه به معنای اعطای تیک آبی نیست.";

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
       application.verification?.professionalVerified!==true){
        return false;
    }

    if(typeof canProvideServicesByLicense!=="function" ||
       !canProvideServicesByLicense(application.license)){
        return false;
    }

    if(typeof canAcceptRequestsByInquiry!=="function" ||
       !canAcceptRequestsByInquiry(
           application.inquiry,application.license
       )){
        return false;
    }

    if(typeof hasBlockingLicenseChangeReport!=="function" ||
       !application.licenseChange ||
       hasBlockingLicenseChangeReport(application.licenseChange)){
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
    if(!application ||
       !meetsLawyerServiceRequirements(application)){
        return false;
    }

    return evaluateBlueTick(application,{
        refreshExperience:true
    }).awarded===true;
}

// دریافت وضعیت فعلی تیک آبی

function getLawyerBlueTickStatus(application){
    const result=evaluateBlueTick(application || {},{
        refreshExperience:!!application
    });

    if(result.awarded &&
       !meetsLawyerServiceRequirements(application)){
        result.awarded=false;
        result.status="inactive";
        result.statusTitle=BLUE_TICK_STATUSES.inactive;
    }

    return result;
}

// ایجاد کد رهگیری آزمایشی

function generateLawyerTrackingCode(){
    const timestamp=Date.now()
        .toString(36).toUpperCase();

    const random=Math.random()
        .toString(36).substring(2,8).toUpperCase();

    return "LAW-TEST-"+timestamp+"-"+random;
}