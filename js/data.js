const topics = [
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

const lawyers = [
    {
        id: 1,
        name: "وکیل آزمایشی شماره ۱",
        city: "تهران",
        experience: 12,
        degree: "دکتری حقوق",
        rating: 4.9,
        cases: 420,
        consultations: 850,
        disciplinary: false,
        price: 450000,
        status: "online",
        specialties: [
            "کیفری",
            "حقوقی و مدنی",
            "چک و سفته"
        ]
    },
    {
        id: 2,
        name: "وکیل آزمایشی شماره ۲",
        city: "کرج",
        experience: 8,
        degree: "کارشناسی ارشد حقوق",
        rating: 4.8,
        cases: 250,
        consultations: 620,
        disciplinary: false,
        price: 350000,
        status: "online",
        specialties: [
            "خانواده",
            "ارث و امور حسبی",
            "حقوقی و مدنی"
        ]
    },
    {
        id: 3,
        name: "وکیل آزمایشی شماره ۳",
        city: "شیراز",
        experience: 4,
        degree: "کارشناسی حقوق",
        rating: 4.5,
        cases: 90,
        consultations: 180,
        disciplinary: false,
        price: 220000,
        status: "offline",
        specialties: [
            "ملکی و ثبتی",
            "قراردادها",
            "حقوقی و مدنی"
        ]
    },
    {
        id: 4,
        name: "وکیل آزمایشی شماره ۴",
        city: "مشهد",
        experience: 15,
        degree: "دکتری حقوق",
        rating: 4.9,
        cases: 600,
        consultations: 950,
        disciplinary: false,
        price: 600000,
        status: "busy",
        specialties: [
            "کیفری",
            "اداری و شهرداری",
            "کار و تأمین اجتماعی"
        ]
    },
    {
        id: 5,
        name: "وکیل آزمایشی شماره ۵",
        city: "اصفهان",
        experience: 7,
        degree: "کارشناسی ارشد حقوق",
        rating: 4.7,
        cases: 190,
        consultations: 410,
        disciplinary: false,
        price: 300000,
        status: "online",
        specialties: [
            "تجاری و شرکت‌ها",
            "قراردادها",
            "چک و سفته"
        ]
    },
    {
        id: 6,
        name: "وکیل آزمایشی شماره ۶",
        city: "تهران",
        experience: 3,
        degree: "کارشناسی حقوق",
        rating: 4.3,
        cases: 60,
        consultations: 120,
        disciplinary: false,
        price: 180000,
        status: "offline",
        specialties: [
            "بین‌المللی و مهاجرت",
            "سایر موضوعات",
            "خانواده"
        ]
    }
];
function getConsultationDemoPrice(lawyer, consultationType) {
    if (!lawyer || !Number.isFinite(lawyer.price) || lawyer.price < 0) return NaN;
    if (consultationType === "صوتی") return lawyer.price + 100000;
    if (consultationType === "تصویری") return lawyer.price + 200000;
    return lawyer.price;
}
