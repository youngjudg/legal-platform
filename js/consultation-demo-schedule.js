"use strict";

// Version 1.0

function consultationTimeZone() {
    return PLATFORM_CONFIG.timeZone;
}

function consultationDateParts(timestamp) {
    const format = new Intl.DateTimeFormat("en-GB", {
        timeZone: consultationTimeZone(), calendar: "gregory", numberingSystem: "latn",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    });
    return Object.fromEntries(format.formatToParts(timestamp).map(({ type, value }) => [type, value]));
}

function consultationDateKey(timestamp) {
    const { year, month, day } = consultationDateParts(timestamp);
    return [year, month, day].join("-");
}

function parseConsultationBookingTime(date, time) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;

    const wall = Date.parse(date + "T" + time + ":00Z");
    if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== date + "T" + time) {
        return null;
    }

    // Sample the offsets on both sides of any nearby zone transition, then round-trip the result.
    const candidates = [-86400000, 0, 86400000].map(delta => {
        const sample = wall + delta;
        const { year, month, day, hour, minute } = consultationDateParts(sample);
        return wall - (Date.parse(`${year}-${month}-${day}T${hour}:${minute}:00Z`) - sample);
    }).filter(candidate => {
        const { hour, minute } = consultationDateParts(candidate);
        return consultationDateKey(candidate) === date && hour + ":" + minute === time;
    });
    return candidates.length ? Math.min(...candidates) : null;
}

function createConsultationDemoSchedule(getBlocks) {
    function available({ lawyerId, start, end }) {
        return Number.isSafeInteger(start) && Number.isSafeInteger(end) && end > start &&
            !getBlocks({ lawyerId, start, end }).some(block =>
                String(block.lawyerId) === String(lawyerId) && block.start < end && start < block.end);
    }

    return Object.freeze({
        checkBooking: available,
        checkExtension({ lawyerId, minutes, sessionDeadline, currentTime }) {
            const start = Math.max(sessionDeadline ?? currentTime, currentTime);
            return available({ lawyerId, start, end: start + minutes * 60000 });
        }
    });
}

function getConsultationDemoBlocks({ lawyerId, start, end }) {
    const day = consultationDateKey(start);
    const finalDay = consultationDateKey(end);
    return [...new Set([day, finalDay])].map(date => ({
        lawyerId,
        start: parseConsultationBookingTime(date, "19:00"),
        end: parseConsultationBookingTime(date, "20:00")
    }));
}

// END consultation-demo-schedule.js V1.0
