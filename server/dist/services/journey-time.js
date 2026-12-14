"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mergedDuration = mergedDuration;
exports.journeyTime = journeyTime;
function mergedDuration(ranges) {
    const sorted = ranges.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((a, b) => a[0] - b[0]);
    let total = 0, last = null;
    for (const [a, b] of sorted) {
        if (last && a <= last[1])
            last[1] = Math.max(last[1], b);
        else {
            if (last)
                total += last[1] - last[0];
            last = [a, b];
        }
    }
    if (last)
        total += last[1] - last[0];
    return total;
}
function journeyTime(entry, targetMs, scheduledBreakMs, marks, pauses, now = Date.now()) {
    const sorted = [...marks].sort((a, b) => Number(a.occurred_at) - Number(b.occurred_at));
    const exit = sorted.find(m => m.event_type === 'CLOCK_OUT' && Number(m.occurred_at) >= entry), stop = Math.min(now, exit ? Number(exit.occurred_at) : now);
    const ranges = [], breakRanges = [];
    let meal = null;
    for (const m of sorted) {
        const time = Number(m.occurred_at);
        if (time < entry || time > stop)
            continue;
        if (m.event_type === 'MEAL_START' && meal === null)
            meal = time;
        if (m.event_type === 'MEAL_END' && meal !== null) {
            breakRanges.push([meal, time]);
            meal = null;
        }
    }
    if (meal !== null)
        breakRanges.push([meal, stop]);
    ranges.push(...breakRanges);
    for (const p of pauses)
        ranges.push([Math.max(entry, Number(p.started_at)), Math.min(stop, p.ended_at == null ? stop : Number(p.ended_at))]);
    const worked = Math.max(0, stop - entry - mergedDuration(ranges)), remaining = Math.max(0, targetMs - worked), paused = !exit && pauses.some(p => p.ended_at == null), onBreak = !exit && meal !== null;
    const pendingBreak = Math.max(0, scheduledBreakMs - mergedDuration(breakRanges));
    return { worked_ms: worked, target_ms: targetMs, remaining_ms: remaining, shortfall_ms: exit ? remaining : 0, paused, on_break: onBreak, closed: !!exit, exit_at: exit ? Number(exit.occurred_at) : null,
        expected_exit_at: exit || paused ? null : entry + targetMs + mergedDuration(ranges) + pendingBreak, paused_ms: mergedDuration(pauses.map(p => [Number(p.started_at), Math.min(stop, p.ended_at == null ? stop : Number(p.ended_at))])), active_at: entry };
}
