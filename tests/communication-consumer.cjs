const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        const text = "سلام، این پیام آزمایشی است.\nسطر دوم <b>نمونه</b> <script>window.executed = true</script>";
        const label = "پیوست ساختگی <b>نمونه</b>";
        const payload = JSON.stringify({ text, attachment: { label } });
        const result = await page.evaluate((wire) => {
            const message = JSON.parse(wire);
            const body = document.createElement("p");
            body.dir = "auto";
            body.style.whiteSpace = "pre-wrap";
            body.textContent = message.text;
            const attachment = document.createElement("span");
            attachment.textContent = message.attachment.label;
            document.body.append(body, attachment);
            return {
                text: body.innerText, label: attachment.textContent,
                direction: getComputedStyle(body).direction,
                children: body.childElementCount + attachment.childElementCount,
                executed: window.executed === true,
                links: document.links.length,
            };
        }, payload);
        assert.deepEqual(result, { text, label, direction: "rtl", children: 0, executed: false, links: 0 });
    } finally {
        await browser.close();
    }
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
