const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const base="http://127.0.0.1:8080/legal-platform/";
const key="legal_platform_demo_consultation_v43";
async function run(b){
 for(const mode of ["instant","scheduled"]){
 const p=await b.newPage();
 await p.clock.install({time:new Date("2027-01-05T05:30:00Z")});
 await p.goto(base+"consultation.html");
 await p.evaluate(mode=>{
 selectTopic(topics[0]);selectType("متنی");chooseLawyer(lawyers[0].id);
 if(mode==="scheduled"){ bookingDate.value="2027-01-05";bookingTime.value="10:00";reserveBooking(); }else instantBooking();
 },mode);
 await p.locator("#acceptRules").check();await p.locator("#payButton").click();await p.evaluate(()=>paymentSuccess());
 const get=()=>p.evaluate(key=>sessionStorage.getItem(key),key);
 const snap=()=>p.evaluate(()=>consultationPage.getSnapshot());
 if(mode==="scheduled") await p.clock.fastForward(3600000);
 await p.locator("#roomButton").click();
 const active=await snap();
 assert.equal(active.state,"active");
 await p.clock.pauseAt(new Date(await p.evaluate(()=>Date.now()+1000)));
 const bytes=await get();
 const early=await p.evaluate(()=>Date.now());
 const target="**/consultation-state-v2.2.js?*";
 await p.route(target,r=>r.fulfill({status:503}));
 await p.clock.setSystemTime(new Date(active.sessionDeadline+10000));
 await p.reload();
 assert.deepEqual(JSON.parse(await get()).events,JSON.parse(bytes).events);
 await p.unroute(target);
 await p.clock.setSystemTime(new Date(active.sessionDeadline+11000));
 await p.evaluate(()=>window.name="inject");
 await p.addInitScript(key=>{
 const original=Storage.prototype.setItem;
 window.transferFailures=0;
 Storage.prototype.setItem=function(k,v){
 if(window.name==="inject" && k===key && /\.commit/.test(new Error().stack)){
 window.transferFailures++;
 throw new DOMException("Synthetic write failure","QuotaExceededError");
 }
 return original.call(this,k,v);
 };
 },key);
 await p.reload();
 assert.equal(await p.evaluate(()=>transferFailures),1);
 const ended=await snap();
 assert.equal(ended.state,"ended");
 assert.deepEqual(JSON.parse(await get()).events,JSON.parse(bytes).events);
 const initialNotice=await p.locator("#consultationRecoveryStatus").isVisible();
 await p.evaluate(()=>window.name="");
 await p.clock.setSystemTime(new Date(early+2000));
 await p.reload();
 const recovered=await snap();
 assert.notEqual(recovered.state,"active",mode);
 assert(initialNotice);
 assert.equal(await p.evaluate(()=>consultationPage.getRecoveryTrust()),"UNCERTAIN");
 assert.equal(await p.evaluate(()=>consultationPage.confirmPayment("TEST-DUP","TEST-DUP")),false);
 assert.equal(recovered.trackingCode,active.trackingCode);
 assert(await p.locator("#consultationTimeStatus").isVisible());
 console.log(JSON.stringify({mode,expired:ended.state,recovered:recovered.state,initialNotice,
 oldWatermark:JSON.parse(bytes).watermark,previousDeadline:active.sessionDeadline,recoveredDeadline:recovered.sessionDeadline,trackingSame:recovered.trackingCode===active.trackingCode}));
 await p.close();
 }
}
module.exports = {run};
if (require.main === module) {
    (async () => {
        const browser = await chromium.launch({executablePath:process.env.QUALITY_CHROMIUM_PATH});
        try { await run(browser); } finally { await browser.close(); }
    })().catch(error => { console.error(error); process.exitCode = 1; });
}
