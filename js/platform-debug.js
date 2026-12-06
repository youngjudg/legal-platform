// ماژول عیب‌یابی پلتفرم
// Version 1.0
(function(){
"use strict";
if(window.PlatformDebug)return;
const errors=[];
const checks=[];
function render(){
if(!document.body)return;
let panel=document.getElementById("platformDebugPanel");
if(!panel){
panel=document.createElement("div");
panel.id="platformDebugPanel";
panel.style.cssText="margin:15px;padding:15px;background:#fff8e6;color:#333;border:2px solid #c5a059;border-radius:12px;direction:rtl;text-align:right;font-size:14px;line-height:1.9;overflow-wrap:anywhere";
document.body.appendChild(panel);
}
panel.textContent="";
const title=document.createElement("h3");
title.textContent="🛠 گزارش عیب‌یابی پلتفرم V1.0";
panel.appendChild(title);
const summary=document.createElement("p");
summary.textContent="تعداد خطاهای شناسایی‌شده: "+errors.length;
panel.appendChild(summary);
errors.forEach(function(error,index){
const row=document.createElement("p");
row.style.color="#a00000";
row.style.borderBottom="1px solid #ddd";
row.textContent=(index+1)+". "+error;
panel.appendChild(row);
});
checks.forEach(function(check){
const row=document.createElement("p");
row.style.color=check.passed?"#16865c":"#a00000";
row.textContent=(check.passed?"✅ ":"❌ ")+check.name;
panel.appendChild(row);
});
}
function addError(message){
if(!errors.includes(message)){
errors.push(message);
}
render();
}
function onError(event){
if(event.target&&event.target.tagName==="SCRIPT"){
addError("خطای بارگذاری فایل: "+event.target.src);
return;
}
if(event.message){
addError(
"خطا: "+event.message+
" | فایل: "+(event.filename||"نامشخص")+
" | خط: "+(event.lineno||"نامشخص")+
" | ستون: "+(event.colno||"نامشخص")
);
}
}
function onRejection(event){
const reason=event.reason;
addError("خطای پردازش: "+(reason&&reason.message?reason.message:String(reason)));
}
function runChecks(){
checks.length=0;
const modules=[
["تنظیمات مرکزی",typeof getPlatformName==="function"],
["مدیریت صفحات",typeof showPage==="function"],
["اعتبارسنجی ثبت‌نام",typeof validateLawyerStep1==="function"],
["مدیریت اعتبار پروانه",typeof getLawyerLicenseReport==="function"],
["استعلام پروانه",typeof getLawyerInquiryReport==="function"],
["اعلام تغییر وضعیت پروانه",typeof createLicenseChangeRecord==="function"],
["محاسبه سابقه حرفه‌ای",typeof calculateProfessionalExperience==="function"],
["مدیریت مدارک",typeof getLawyerDocuments==="function"],
["احراز صلاحیت",typeof createLawyerVerification==="function"],
["ارزیابی تیک آبی",typeof evaluateBlueTick==="function"],
["ماژول PDF",typeof printMembershipPDF==="function"],
["جمع‌آوری اطلاعات حرفه‌ای",typeof collectLawyerProfessionalData==="function"],
["ایجاد پرونده حرفه‌ای",typeof createLawyerProfessionalRecords==="function"],
["خلاصه سابقه حرفه‌ای",typeof getLawyerRegistrationExperienceSummary==="function"],
["پاک‌سازی اطلاعات حرفه‌ای",typeof resetLawyerProfessionalDates==="function"],
["شروع ثبت‌نام وکلا",typeof startLawyerRegistration==="function"],
["مدیریت مراحل ثبت‌نام",typeof showLawyerStep==="function"],
["ورود وکلا",typeof loginLawyer==="function"]
];
modules.forEach(function(item){
checks.push({name:item[0],passed:item[1]});
});
render();
}
window.PlatformDebug={
run:runChecks,
getErrors:function(){
return errors.slice();
},
disable:function(){
window.removeEventListener("error",onError,true);
window.removeEventListener("unhandledrejection",onRejection);
window.removeEventListener("load",runChecks);
document.getElementById("platformDebugPanel")?.remove();
errors.length=0;
checks.length=0;
delete window.PlatformDebug;
}
};
window.addEventListener("error",onError,true);
window.addEventListener("unhandledrejection",onRejection);
window.addEventListener("load",runChecks);
if(document.readyState==="complete"){
runChecks();
}
})();
