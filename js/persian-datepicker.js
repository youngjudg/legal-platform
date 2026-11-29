"use strict";

/* Persian Datepicker
   Version 1.0
   Shared Platform Module
*/

(function () {

    const DAY = 86400000;

    const MONTHS = [
        "فروردین",
        "اردیبهشت",
        "خرداد",
        "تیر",
        "مرداد",
        "شهریور",
        "مهر",
        "آبان",
        "آذر",
        "دی",
        "بهمن",
        "اسفند"
    ];

    const WEEKDAYS = [
        "ش",
        "ی",
        "د",
        "س",
        "چ",
        "پ",
        "ج"
    ];

    const formatter = new Intl.DateTimeFormat(
        "en-US-u-ca-persian-nu-latn",
        {
            year: "numeric",
            month: "numeric",
            day: "numeric",
            timeZone: "UTC"
        }
    );

    let activeInput = null;

    let calendar = null;

    let selectedYear = 0;

    let selectedMonth = 0;

    let previousFocus = null;


    /* تبدیل اعداد به فارسی */

    function fa(value) {

        return String(value).replace(
            /\d/g,
            digit => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]
        );

    }


    /* تبدیل اعداد به انگلیسی */

    function en(value) {

        return String(value ?? "")

            .replace(/[۰-۹]/g, digit =>
                "۰۱۲۳۴۵۶۷۸۹".indexOf(digit))

            .replace(/[٠-٩]/g, digit =>
                "٠١٢٣٤٥٦٧٨٩".indexOf(digit));

    }


    /* استخراج اجزای تاریخ شمسی */

    function persianParts(date) {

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


    /* تاریخ امروز بر اساس ساعت ایران */

    function today() {

        const parts = new Intl.DateTimeFormat(
            "en-US-u-ca-gregory-nu-latn",
            {
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
                timeZone: "Asia/Tehran"
            }
        ).formatToParts(new Date());

        const get = type =>
            parts.find(part => part.type === type).value;

        return persianParts(
            new Date(Date.UTC(
                Number(get("year")),
                Number(get("month")) - 1,
                Number(get("day"))
            ))
        );

    }


    /* کلید عددی تاریخ برای مقایسه */

    function dateKey(date) {

        return date.year * 10000 +
               date.month * 100 +
               date.day;

    }


    /* تبدیل تاریخ شمسی به میلادی */

    function toGregorian(year, month, day) {

        if (
            !Number.isInteger(year) ||
            !Number.isInteger(month) ||
            !Number.isInteger(day) ||
            year < 1300 ||
            year > 1500 ||
            month < 1 ||
            month > 12 ||
            day < 1 ||
            day > 31
        ) {
            return null;
        }

        const target = dateKey({
            year,
            month,
            day
        });

        let low = Math.floor(
            Date.UTC(year + 621, 2, 18) / DAY
        );

        let high = Math.floor(
            Date.UTC(year + 622, 2, 23) / DAY
        );

        while (low <= high) {

            const middle = Math.floor(
                (low + high) / 2
            );

            const date = new Date(middle * DAY);

            const current = dateKey(
                persianParts(date)
            );

            if (current === target) {
                return date;
            }

            if (current < target) {
                low = middle + 1;
            } else {
                high = middle - 1;
            }

        }

        return null;

    }


    /* تعداد روزهای ماه */

    function daysInMonth(year, month) {

        if (month <= 6) return 31;

        if (month <= 11) return 30;

        return toGregorian(year, 12, 30)
            ? 30
            : 29;

    }


    /* خواندن تاریخ شمسی */

    function parseDate(value) {

        const text = en(value)
            .trim()
            .replace(/-/g, "/");

        const match = text.match(
            /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/
        );

        if (!match) return null;

        const result = {
            year: Number(match[1]),
            month: Number(match[2]),
            day: Number(match[3])
        };

        if (!toGregorian(
            result.year,
            result.month,
            result.day
        )) {
            return null;
        }

        return result;

    }


    /* قالب استاندارد تاریخ شمسی */

    function formatDate(date) {

        return date.year + "/" +

            String(date.month).padStart(2, "0") +

            "/" +

            String(date.day).padStart(2, "0");

    }


    /* دریافت محدودیت تاریخ */

    function getBoundary(input, type) {

        const value = input.dataset[type + "Date"];

        if (!value) return null;

        if (value === "today") {
            return today();
        }

        if (value.startsWith("#")) {

            const field = document.getElementById(
                value.slice(1)
            );

            return field
                ? parseDate(field.value)
                : null;

        }

        return parseDate(value);

    }


    /* بررسی مجاز بودن تاریخ */

    function isAllowed(date, input = activeInput) {

        if (!input) return false;

        const minimum = getBoundary(
            input,
            "min"
        );

        const maximum = getBoundary(
            input,
            "max"
        );

        const key = dateKey(date);

        if (minimum) {

            const minKey = dateKey(minimum);

            if (
                key < minKey ||
                (
                    key === minKey &&
                    input.dataset.minExclusive === "true"
                )
            ) {
                return false;
            }

        }

        if (maximum) {

            const maxKey = dateKey(maximum);

            if (
                key > maxKey ||
                (
                    key === maxKey &&
                    input.dataset.maxExclusive === "true"
                )
            ) {
                return false;
            }

        }

        return true;

    }


    /* ایجاد دکمه تقویم */

    function createButton(text, className) {

        const button = document.createElement(
            "button"
        );

        button.type = "button";

        button.textContent = text;

        button.className = className;

        return button;

    }


    /* بستن تقویم */

    function closeCalendar() {

        if (calendar) {

            calendar.remove();

            calendar = null;

        }

        if (activeInput) {

            activeInput.setAttribute(
                "aria-expanded",
                "false"
            );

        }

        activeInput = null;

        if (previousFocus) {

            previousFocus.focus();

            previousFocus = null;

        }

    }


    /* ثبت تاریخ انتخاب‌شده */

    function selectDate(date) {

        if (!activeInput || !isAllowed(date)) {
            return;
        }

        const input = activeInput;

        input.value = formatDate(date);

        input.dispatchEvent(
            new Event("input", {
                bubbles: true
            })
        );

        input.dispatchEvent(
            new Event("change", {
                bubbles: true
            })
        );

        closeCalendar();

    }


    /* تغییر ماه */

    function changeMonth(direction) {

        let year = selectedYear;

        let month = selectedMonth + direction;

        if (month > 12) {

            month = 1;

            year++;

        }

        if (month < 1) {

            month = 12;

            year--;

        }

        if (year < 1300 || year > 1500) {
            return;
        }

        selectedYear = year;

        selectedMonth = month;

        renderCalendar();

    }


    /* ترسیم تقویم */

    function renderCalendar() {

        if (!calendar || !activeInput) {
            return;
        }

        const panel = calendar.querySelector(
            ".pdp-panel"
        );

        panel.replaceChildren();

        const heading = document.createElement(
            "h3"
        );

        heading.id = "pdp-title";

        heading.textContent = "انتخاب تاریخ";

        panel.appendChild(heading);


        /* انتخاب مستقیم سال و ماه */

        const controls = document.createElement(
            "div"
        );

        controls.className = "pdp-controls";

        const yearSelect = document.createElement(
            "select"
        );

        yearSelect.setAttribute(
            "aria-label",
            "انتخاب سال"
        );

        for (let year = 1300; year <= 1500; year++) {

            const option = document.createElement(
                "option"
            );

            option.value = year;

            option.textContent = fa(year);

            option.selected = year === selectedYear;

            yearSelect.appendChild(option);

        }

        yearSelect.addEventListener(
            "change",
            function () {

                selectedYear = Number(this.value);

                renderCalendar();

                panel.querySelector(
                    'select[aria-label="انتخاب سال"]'
                ).focus();

            }
        );

        const monthSelect = document.createElement(
            "select"
        );

        monthSelect.setAttribute(
            "aria-label",
            "انتخاب ماه"
        );

        MONTHS.forEach((name, index) => {

            const option = document.createElement(
                "option"
            );

            option.value = index + 1;

            option.textContent = name;

            option.selected =
                index + 1 === selectedMonth;

            monthSelect.appendChild(option);

        });

        monthSelect.addEventListener(
            "change",
            function () {

                selectedMonth = Number(this.value);

                renderCalendar();

                panel.querySelector(
                    'select[aria-label="انتخاب ماه"]'
                ).focus();

            }
        );

        controls.append(
            yearSelect,
            monthSelect
        );

        panel.appendChild(controls);


        /* جابه‌جایی میان ماه‌ها */

        const navigation = document.createElement(
            "div"
        );

        navigation.className = "pdp-navigation";

        const previous = createButton(
            "ماه قبل",
            "pdp-nav-button"
        );

        const next = createButton(
            "ماه بعد",
            "pdp-nav-button"
        );

        previous.disabled =
            selectedYear === 1300 &&
            selectedMonth === 1;

        next.disabled =
            selectedYear === 1500 &&
            selectedMonth === 12;

        previous.onclick = () => changeMonth(-1);

        next.onclick = () => changeMonth(1);

        const monthTitle = document.createElement(
            "strong"
        );

        monthTitle.textContent =
            MONTHS[selectedMonth - 1] +
            " " +
            fa(selectedYear);

        navigation.append(
            previous,
            monthTitle,
            next
        );

        panel.appendChild(navigation);


        /* جدول روزهای ماه */

        const grid = document.createElement(
            "div"
        );

        grid.className = "pdp-grid";

        WEEKDAYS.forEach(name => {

            const cell = document.createElement(
                "span"
            );

            cell.className = "pdp-weekday";

            cell.textContent = name;

            grid.appendChild(cell);

        });

        const firstDay = toGregorian(
            selectedYear,
            selectedMonth,
            1
        );

        const offset =
            (firstDay.getUTCDay() + 1) % 7;

        for (let i = 0; i < offset; i++) {

            const empty = document.createElement(
                "span"
            );

            empty.className = "pdp-empty";

            grid.appendChild(empty);

        }

        const currentToday = today();

        const currentValue = parseDate(
            activeInput.value
        );

        const count = daysInMonth(
            selectedYear,
            selectedMonth
        );

        for (let day = 1; day <= count; day++) {

            const date = {
                year: selectedYear,
                month: selectedMonth,
                day
            };

            const button = createButton(
                fa(day),
                "pdp-day"
            );

            button.setAttribute(
                "aria-label",
                fa(day) + " " +
                MONTHS[selectedMonth - 1] + " " +
                fa(selectedYear)
            );

            if (
                dateKey(date) === dateKey(currentToday)
            ) {

                button.classList.add("pdp-today");

                button.setAttribute(
                    "aria-current",
                    "date"
                );

            }

            if (
                currentValue &&
                dateKey(date) === dateKey(currentValue)
            ) {

                button.classList.add("pdp-selected");

                button.setAttribute(
                    "aria-pressed",
                    "true"
                );

            }

            if (!isAllowed(date)) {

                button.disabled = true;

            }

            button.onclick = () => selectDate(date);

            grid.appendChild(button);

        }

        panel.appendChild(grid);


        /* دکمه‌های پایین تقویم */

        const actions = document.createElement(
            "div"
        );

        actions.className = "pdp-actions";

        const todayButton = createButton(
            "امروز",
            "pdp-today-button"
        );

        todayButton.disabled = !isAllowed(
            currentToday
        );

        todayButton.onclick = () =>
            selectDate(currentToday);

        const clearButton = createButton(
            "پاک کردن",
            "pdp-clear-button"
        );

        clearButton.onclick = function () {

            activeInput.value = "";

            activeInput.dispatchEvent(
                new Event("input", {
                    bubbles: true
                })
            );

            activeInput.dispatchEvent(
                new Event("change", {
                    bubbles: true
                })
            );

            closeCalendar();

        };

        const cancelButton = createButton(
            "انصراف",
            "pdp-cancel-button"
        );

        cancelButton.onclick = closeCalendar;

        actions.append(
            todayButton,
            clearButton,
            cancelButton
        );

        panel.appendChild(actions);

    }


    /* باز کردن تقویم */

    function openCalendar(input) {

        if (!input || input.disabled) return;

        if (calendar) closeCalendar();

        previousFocus = input;

        activeInput = input;

        const initial =

            parseDate(input.value) ||

            getBoundary(input, "max") ||

            today();

        selectedYear = initial.year;

        selectedMonth = initial.month;

        calendar = document.createElement(
            "div"
        );

        calendar.className = "pdp-overlay";

        calendar.dir = "rtl";

        const panel = document.createElement(
            "div"
        );

        panel.className = "pdp-panel";

        panel.setAttribute("role", "dialog");

        panel.setAttribute("aria-modal", "true");

        panel.setAttribute(
            "aria-labelledby",
            "pdp-title"
        );

        calendar.appendChild(panel);

        calendar.addEventListener(
            "click",
            event => {

                if (event.target === calendar) {

                    closeCalendar();

                }

            }
        );

        input.setAttribute(
            "aria-expanded",
            "true"
        );

        document.body.appendChild(calendar);

        renderCalendar();

        panel.querySelector("select").focus();

    }


    /* اتصال فیلدهای تاریخ */

    function initialize(root = document) {

        root.querySelectorAll(
            "input[data-persian-datepicker]"
        ).forEach(input => {

            if (input.dataset.pdpInitialized) {
                return;
            }

            input.dataset.pdpInitialized = "true";

            input.readOnly = true;

            input.inputMode = "none";

            input.autocomplete = "off";

            input.classList.add("pdp-input");

            input.setAttribute(
                "aria-haspopup",
                "dialog"
            );

            input.setAttribute(
                "aria-expanded",
                "false"
            );

            input.placeholder = "انتخاب تاریخ";

            input.addEventListener(
                "click",
                () => openCalendar(input)
            );

            input.addEventListener(
                "keydown",
                event => {

                    if (
                        event.key === "Enter" ||
                        event.key === " "
                    ) {

                        event.preventDefault();

                        openCalendar(input);

                    }

                }
            );

        });

    }


    /* کنترل صفحه‌کلید */

    document.addEventListener(
        "keydown",
        event => {

            if (!calendar) return;

            if (event.key === "Escape") {

                event.preventDefault();

                closeCalendar();

            }

            if (event.key === "Tab") {

                const elements = Array.from(
                    calendar.querySelectorAll(
                        "button:not(:disabled), select"
                    )
                );

                if (!elements.length) return;

                const first = elements[0];

                const last =
                    elements[elements.length - 1];

                if (
                    event.shiftKey &&
                    document.activeElement === first
                ) {

                    event.preventDefault();

                    last.focus();

                } else if (
                    !event.shiftKey &&
                    document.activeElement === last
                ) {

                    event.preventDefault();

                    first.focus();

                }

            }

        }
    );


    /* رابط عمومی ماژول */

    window.PersianDatepicker = Object.freeze({

        version: "1.0",

        initialize,

        open: openCalendar,

        close: closeCalendar,

        parse: parseDate,

        format: formatDate,

        today,

        daysInMonth,

        toGregorian,

        toISO(value) {

            const date = parseDate(value);

            if (!date) return null;

            const gregorian = toGregorian(
                date.year,
                date.month,
                date.day
            );

            return gregorian
                ? gregorian.toISOString().slice(0, 10)
                : null;

        }

    });


    /* راه‌اندازی خودکار */

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            () => initialize()
        );

    } else {

        initialize();

    }

})();