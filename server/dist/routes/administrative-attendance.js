"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.administrativeMarks = administrativeMarks;
exports.administrativeDaySchedule = administrativeDaySchedule;
const express_1 = require("express");
const client_1 = __importDefault(require("../db/client"));
const user_auth_1 = require("../middleware/user-auth");
const router = (0, express_1.Router)();
router.use(user_auth_1.userAuthMiddleware, user_auth_1.requirePasswordChangeComplete, (0, user_auth_1.requireRole)('superadmin'));
const valid = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
function administrativeMarks(day, start, end, meal, mealMinutes, rest, restMinutes) {
    const minute = (s) => { if (!/^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(s))
        throw Error('Horario no válido'); const [h, m] = s.split(':').map(Number); return h * 60 + m; };
    if (!start || !end)
        throw Error('Falta configurar la hora de entrada o salida');
    const s = minute(start), e = minute(end) + (minute(end) <= s ? 1440 : 0), base = Date.parse(day + 'T00:00:00-06:00');
    const list = [{ event_type: 'CLOCK_IN', occurred_at: base + s * 60000, break_kind: null }, { event_type: 'CLOCK_OUT', occurred_at: base + e * 60000, break_kind: null }];
    const intervals = [];
    for (const [time, duration, kind] of [[meal, mealMinutes, 'MEAL'], [rest, restMinutes, 'REST']]) {
        if (!time || !duration)
            continue;
        let at = minute(time);
        if (at < s)
            at += 1440;
        if (at < s || at + duration > e)
            throw Error('Pausa fuera de jornada');
        if (intervals.some(([a, b]) => at < b && at + duration > a))
            throw Error('Pausas superpuestas');
        intervals.push([at, at + duration]);
        list.push({ event_type: 'MEAL_START', occurred_at: base + at * 60000, break_kind: kind }, { event_type: 'MEAL_END', occurred_at: base + (at + duration) * 60000, break_kind: kind });
    }
    return list.sort((a, b) => a.occurred_at - b.occurred_at);
}
function administrativeDaySchedule(row, specific = {}, general = {}) {
    const own = (key) => Object.prototype.hasOwnProperty.call(specific, key);
    const defaultEnd = (start, duration) => { if (!start || !Number(duration))
        return ''; const [h, m] = String(start).split(':').map(Number), end = (h * 60 + m + Number(duration)) % 1440; return String(Math.floor(end / 60)).padStart(2, '0') + ':' + String(end % 60).padStart(2, '0'); };
    const schedule = { ...row, start_time: specific.entry_time || general.entry_time || row.start_time, end_time: specific.exit_time || general.exit_time || row.end_time };
    for (const [prefix, defaultDuration] of [['meal', 60], ['rest', 30]]) {
        const startKey = prefix + '_start_time', endKey = prefix + '_end_time', durationKey = prefix + '_duration_minutes';
        schedule[startKey] = own(startKey) ? specific[startKey] : (row[startKey] && Number(row[durationKey] ?? defaultDuration) ? String(row[startKey]).slice(0, 5) : '');
        schedule[endKey] = own(endKey) ? specific[endKey] : defaultEnd(row[startKey], row[durationKey] ?? defaultDuration);
    }
    const labels = { meal: 'comida', rest: 'descanso' };
    for (const prefix of ['meal', 'rest']) {
        const start = schedule[prefix + '_start_time'], end = schedule[prefix + '_end_time'];
        if (!start && !end) {
            schedule[prefix + '_duration_minutes'] = 0;
            continue;
        }
        if (!start || !end)
            throw Error('Completa salida y regreso de ' + labels[prefix] + ' o deja ambos vacíos');
        const [sh, sm] = start.split(':').map(Number), [eh, em] = end.split(':').map(Number), duration = (eh * 60 + em - sh * 60 - sm + 1440) % 1440;
        if (!duration)
            throw Error('El regreso de ' + labels[prefix] + ' debe ser distinto de su salida');
        schedule[prefix + '_duration_minutes'] = duration;
    }
    return schedule;
}
router.get('/pending', async (req, res, next) => { try {
    res.json((await client_1.default.query(`SELECT c.id,c.name,COUNT(*)::int AS workers FROM administrative_attendance_policies p JOIN companies c ON c.id=p.company_id WHERE p.active AND COALESCE(p.confirmed_through+1,p.start_date)<=(NOW() AT TIME ZONE 'America/Mexico_City')::date-7 GROUP BY c.id,c.name`)).rows);
}
catch (e) {
    next(e);
} });
router.get('/companies/:companyId/workers', async (req, res, next) => { try {
    const r = await client_1.default.query(`SELECT e.id_remote AS id,e.full_name,e.employee_code,p.active,p.entry_time,p.exit_time,p.confirmed_through::text,p.start_date::text,COALESCE(p.confirmed_through+1,p.start_date)::text AS pending_from FROM employees e LEFT JOIN administrative_attendance_policies p ON p.employee_id=e.id_remote WHERE e.company_id=$1 AND e.is_active ORDER BY e.full_name`, [req.params.companyId]);
    res.json(r.rows);
}
catch (e) {
    next(e);
} });
router.post('/companies/:companyId/selection', async (req, res) => { const ids = req.body?.employee_ids; if (!Array.isArray(ids)) {
    res.status(400).json({ error: 'Selección no válida' });
    return;
} const db = await client_1.default.connect(); try {
    await db.query('BEGIN');
    await db.query('UPDATE administrative_attendance_policies SET active=FALSE WHERE company_id=$1 AND NOT(employee_id=ANY($2::uuid[]))', [req.params.companyId, ids]);
    await db.query(`INSERT INTO administrative_attendance_policies(company_id,employee_id,active,start_date) SELECT company_id,id_remote,TRUE,(NOW() AT TIME ZONE 'America/Mexico_City')::date FROM employees WHERE company_id=$1 AND id_remote=ANY($2::uuid[]) AND is_active ON CONFLICT(employee_id) DO UPDATE SET active=TRUE`, [req.params.companyId, ids]);
    await db.query('COMMIT');
    res.json({ saved: true });
}
catch (e) {
    await db.query('ROLLBACK');
    res.status(400).json({ error: 'No se pudo guardar la selección' });
}
finally {
    db.release();
} });
router.post('/companies/:companyId/policies', async (req, res, next) => { const { employee_ids, active, start_date } = req.body || {}; if (!Array.isArray(employee_ids) || !employee_ids.length || !valid(start_date)) {
    res.status(400).json({ error: 'Selecciona trabajadores y fecha inicial válida' });
    return;
} try {
    const r = await client_1.default.query(`INSERT INTO administrative_attendance_policies(company_id,employee_id,active,start_date) SELECT company_id,id_remote,$3,$4::date FROM employees WHERE company_id=$1 AND id_remote=ANY($2::uuid[]) ON CONFLICT(employee_id) DO UPDATE SET active=EXCLUDED.active RETURNING employee_id`, [req.params.companyId, employee_ids, active === true, start_date]);
    res.json({ saved: r.rowCount });
}
catch (e) {
    next(e);
} });
async function preview(db, cid, body, includeUnfinished = false) {
    const { from, to, employee_ids } = body;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    if (to > today)
        throw Error('No se puede confirmar asistencia futura');
    if (!valid(from) || !valid(to) || from > to || (Date.parse(to) - Date.parse(from)) / 86400000 > 92 || !Array.isArray(employee_ids) || !employee_ids.length)
        throw Error('Selecciona trabajadores y un periodo de máximo 93 días');
    const rows = await db.query(`SELECT e.id_remote AS employee_id,e.id_local,e.full_name,d.day::date::text AS day,e.site_id,c.id AS category_id,COALESCE(NULLIF(p.entry_time,''),NULLIF(cw.start_time,''),c.start_time) AS start_time,COALESCE(NULLIF(p.exit_time,''),NULLIF(cw.end_time,''),c.end_time) AS end_time,c.meal_start_time,c.meal_duration_minutes,c.rest_start_time,c.rest_duration_minutes,
 EXTRACT(EPOCH FROM NOW())*1000 AS now_ms,p.confirmed_through::text
 FROM administrative_attendance_policies p JOIN employees e ON e.id_remote=p.employee_id
 CROSS JOIN generate_series($2::date,$3::date,INTERVAL '1 day')d(day)
 LEFT JOIN employee_day_categories dc ON dc.employee_id=e.id_remote AND dc.weekday=EXTRACT(ISODOW FROM d.day)::int
 JOIN categories c ON c.id=COALESCE(dc.category_id,e.category_id)
 JOIN category_workdays cw ON cw.category_id=c.id AND cw.weekday=EXTRACT(ISODOW FROM d.day)::int AND cw.is_workday
 WHERE p.company_id=$1 AND p.active AND e.is_active AND e.id_remote=ANY($4::uuid[]) AND d.day::date>=p.start_date
 AND d.day::date>COALESCE(p.confirmed_through,DATE '1900-01-01')
 AND NOT EXISTS(SELECT 1 FROM attendance_records a WHERE a.company_id=$1 AND a.employee_id IN(e.id_local,e.id_remote::text,e.employee_code) AND (to_timestamp(a.occurred_at/1000.0) AT TIME ZONE 'America/Mexico_City')::date=d.day::date)
 AND NOT EXISTS(SELECT 1 FROM category_rest_days rd WHERE rd.category_id=c.id AND rd.weekday=EXTRACT(ISODOW FROM d.day)::int)
 AND NOT EXISTS(SELECT 1 FROM employee_vacations v WHERE v.employee_id=e.id_remote AND d.day::date BETWEEN v.start_date AND v.end_date)
 ORDER BY e.full_name,d.day`, [cid, from, to, employee_ids]);
    const exclude = new Set(Array.isArray(body.exclusions) ? body.exclusions : []);
    const days = [];
    for (const r of rows.rows) {
        if (exclude.has(r.employee_id + ':' + r.day))
            continue;
        const general = body.overrides?.[r.employee_id] || {}, specific = body.day_overrides?.[r.employee_id]?.[r.day];
        let effective = { ...r };
        try {
            if (specific !== undefined && (!specific || typeof specific !== 'object' || Array.isArray(specific)))
                throw Error('Horario del día no válido');
            for (const field of ['entry_time', 'exit_time', 'meal_start_time', 'meal_end_time', 'rest_start_time', 'rest_end_time'])
                if (specific?.[field] !== undefined && specific[field] !== '' && (typeof specific[field] !== 'string' || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(specific[field])))
                    throw Error('Usa horas válidas en los movimientos del día');
            effective = administrativeDaySchedule(r, specific || {}, general);
            const marks = administrativeMarks(r.day, effective.start_time, effective.end_time, effective.meal_start_time, effective.meal_duration_minutes, effective.rest_start_time, effective.rest_duration_minutes);
            const unfinished = marks.at(-1).occurred_at > Number(r.now_ms);
            if (unfinished && !includeUnfinished)
                continue;
            days.push({ ...effective, marks, not_finished: unfinished });
        }
        catch (e) {
            days.push({ ...effective, error: e instanceof Error ? e.message : 'Horario incompleto' });
        }
    }
    return days;
}
router.post('/companies/:companyId/preview', async (req, res) => { try {
    res.json({ days: await preview(client_1.default, req.params.companyId, req.body || {}, true) });
}
catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'No se pudo preparar el periodo' });
} });
router.post('/companies/:companyId/confirm', async (req, res) => {
    const b = req.body || {};
    if (b.confirmed !== true || typeof b.browser_id !== 'string' || b.browser_id.trim().length < 8 || b.browser_id.length > 100) {
        res.status(400).json({ error: 'Confirma expresamente la asistencia real y el identificador del navegador' });
        return;
    }
    const db = await client_1.default.connect();
    try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['administrative:' + req.params.companyId]);
        const days = await preview(db, req.params.companyId, b);
        if (days.some(d => d.error))
            throw Error('Corrige los horarios incompletos o excluye esos días antes de confirmar');
        if (!days.length) {
            await db.query('ROLLBACK');
            res.json({ saved: 0 });
            return;
        }
        const batch = (await db.query(`INSERT INTO administrative_attendance_batches(company_id,confirmed_by,browser_id,from_date,to_date,details) VALUES($1,$2,$3,$4::date,$5::date,$6::jsonb) RETURNING id`, [req.params.companyId, req.user.id, b.browser_id, b.from, b.to, JSON.stringify({ days, exclusions: b.exclusions || [] })])).rows[0];
        let saved = 0;
        for (const d of days) {
            for (const [index, m] of d.marks.entries()) {
                const r = await db.query(`INSERT INTO attendance_records(id_local,employee_id,event_type,occurred_at,company_id,site_id,device_id,record_origin,administrative_batch_id,break_kind) VALUES($1,$2,$3,$4,$5,$6,$7,'ADMINISTRATIVE',$8,$9) ON CONFLICT(id_local) DO NOTHING`, ['administrative:' + d.employee_id + ':' + d.day + ':' + index, d.id_local, m.event_type, m.occurred_at, req.params.companyId, d.site_id, b.browser_id, batch.id, m.break_kind]);
                saved += r.rowCount || 0;
            }
            const reconciled = await db.query(`DELETE FROM attendance_auto_incidents WHERE company_id=$1 AND employee_id=$2 AND incident_date=$3::date AND status='pending' AND attendance_record_id IS NULL AND (origin='ABSENCE' OR origin LIKE 'MISSING_%') RETURNING id,origin,notes`, [req.params.companyId, d.employee_id, d.day]);
            if (reconciled.rows.length)
                await db.query(`UPDATE administrative_attendance_batches SET details=details||jsonb_build_object('reconciled_incidents',COALESCE(details->'reconciled_incidents','[]'::jsonb)||$2::jsonb) WHERE id=$1`, [batch.id, JSON.stringify(reconciled.rows)]);
        }
        const through = new Map();
        for (const day of days)
            through.set(day.employee_id, [through.get(day.employee_id) || '', day.day].sort().at(-1));
        for (const [id, lastDay] of through) {
            await db.query('UPDATE administrative_attendance_policies SET confirmed_through=GREATEST(COALESCE(confirmed_through,start_date-1),$3::date) WHERE company_id=$1 AND employee_id=$2', [req.params.companyId, id, lastDay]);
            const edit = b.overrides?.[id];
            if (edit) {
                if ((edit.entry_time && !/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(edit.entry_time)) || (edit.exit_time && !/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(edit.exit_time)))
                    throw Error('Horario no válido');
                await db.query('UPDATE administrative_attendance_policies SET entry_time=$3,exit_time=$4 WHERE company_id=$1 AND employee_id=$2', [req.params.companyId, id, edit.entry_time || null, edit.exit_time || null]);
            }
        }
        await db.query('COMMIT');
        res.json({ saved, batch_id: batch.id });
    }
    catch (e) {
        await db.query('ROLLBACK');
        res.status(400).json({ error: e instanceof Error ? e.message : 'No se pudo confirmar el periodo' });
    }
    finally {
        db.release();
    }
});
router.get('/companies/:companyId/audit', async (req, res, next) => { try {
    res.json((await client_1.default.query('SELECT id,confirmed_by,browser_id,confirmed_at,from_date,to_date,details FROM administrative_attendance_batches WHERE company_id=$1 ORDER BY confirmed_at DESC LIMIT 100', [req.params.companyId])).rows);
}
catch (e) {
    next(e);
} });
exports.default = router;
