"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.journeyDeviceRouter = void 0;
exports.refreshJourney = refreshJourney;
exports.processJourneys = processJourneys;
exports.startJourneyJob = startJourneyJob;
const express_1 = require("express");
const client_1 = __importDefault(require("../db/client"));
const user_auth_1 = require("../middleware/user-auth");
const auth_1 = require("../middleware/auth");
const journey_time_1 = require("../services/journey-time");
const router = (0, express_1.Router)();
exports.journeyDeviceRouter = (0, express_1.Router)();
router.use(['/companies/:companyId/journeys', '/companies/:companyId/employees/:employeeCode/journey'], user_auth_1.userAuthMiddleware, user_auth_1.requirePasswordChangeComplete, (0, user_auth_1.requireRole)('admin', 'superadmin'));
function access(req, res) { const id = req.params.companyId; if (req.user?.role === 'superadmin' || req.user?.companyId === id || req.user?.companyIds.includes(id))
    return true; res.status(403).json({ error: 'No puede administrar otra empresa' }); return false; }
const minutes = (s) => { if (typeof s !== 'string' || !/^([01]?\d|2[0-3]):[0-5]\d/.test(s))
    return null; const [h, m] = s.split(':').map(Number); return h * 60 + m; };
async function ensure(db, employee, entry) {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(entry));
    const c = (await db.query(`SELECT c.id,COALESCE(NULLIF(cw.start_time,''),c.start_time) AS start_time,COALESCE(NULLIF(cw.end_time,''),c.end_time) AS end_time,
 c.meal_start_time,c.meal_duration_minutes,c.rest_start_time,c.rest_duration_minutes,c.overtime_allowed
 FROM employees e LEFT JOIN employee_day_categories dc ON dc.employee_id=e.id_remote AND dc.weekday=EXTRACT(ISODOW FROM $2::date)::int
 JOIN categories c ON c.id=COALESCE(dc.category_id,CASE WHEN NOT e.workdays_customized THEN e.category_id END)
 JOIN category_workdays cw ON cw.category_id=c.id AND cw.weekday=EXTRACT(ISODOW FROM $2::date)::int AND cw.is_workday
 WHERE e.id_remote=$1`, [employee.id_remote, day])).rows[0];
    const start = minutes(c?.start_time), end = minutes(c?.end_time);
    if (start === null || end === null)
        return null;
    const gross = ((end - start + 1440) % 1440 || 1440) * 60000;
    const breakRanges = [];
    for (const [time, duration] of [[c.meal_start_time, c.meal_duration_minutes], [c.rest_start_time, c.rest_duration_minutes]]) {
        const minute = minutes(time);
        if (minute === null)
            continue;
        const position = ((minute - start + 1440) % 1440) * 60000, length = Math.max(0, Number(duration) || 0) * 60000;
        if (position < gross && length > 0)
            breakRanges.push([position, Math.min(gross, position + length)]);
    }
    const breaks = (0, journey_time_1.mergedDuration)(breakRanges);
    if (gross <= breaks)
        return null;
    return (await db.query(`INSERT INTO employee_journeys(company_id,employee_id,entry_at,work_date,target_ms,scheduled_break_ms,overtime_allowed)
 VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(employee_id,entry_at) DO UPDATE SET employee_id=EXCLUDED.employee_id RETURNING *`, [employee.company_id, employee.id_remote, entry, day, gross - breaks, breaks, c.overtime_allowed])).rows[0];
}
async function refreshJourney(db, session, employee, now = Date.now()) {
    const marks = (await db.query(`SELECT event_type,occurred_at FROM attendance_records WHERE company_id=$1 AND employee_id IN($2,$3,$4) AND occurred_at >= $5 AND occurred_at <= $6 ORDER BY occurred_at`, [session.company_id, employee.id_local, employee.id_remote, employee.employee_code, session.entry_at, Math.min(now, Number(session.entry_at) + 48 * 3600000)])).rows;
    const pauses = (await db.query('SELECT started_at,ended_at FROM employee_journey_pauses WHERE journey_id=$1 ORDER BY started_at', [session.id])).rows;
    const state = (0, journey_time_1.journeyTime)(Number(session.entry_at), Number(session.target_ms), Number(session.scheduled_break_ms), marks, pauses, now);
    // A deadline remains stable after work has been completed; it must not drift with polling.
    let expected = state.expected_exit_at;
    if (!state.paused && !state.closed && state.remaining_ms === 0 && session.expected_exit_at)
        expected = Math.min(Number(session.expected_exit_at), expected);
    await db.query('UPDATE employee_journeys SET expected_exit_at=$2,closed_at=$3,shortfall_ms=$4,updated_at=NOW() WHERE id=$1', [session.id, expected, state.exit_at, state.shortfall_ms]);
    return { ...session, ...state, expected_exit_at: expected, full_name: employee.full_name, employee_code: employee.employee_code };
}
async function current(db, e) {
    const marks = (await db.query(`SELECT event_type,occurred_at FROM attendance_records WHERE company_id=$1 AND employee_id IN($2,$3,$4) AND occurred_at >= $5 ORDER BY occurred_at DESC LIMIT 1000`, [e.company_id, e.id_local, e.id_remote, e.employee_code, Date.now() - 48 * 3600000])).rows;
    const entry = marks.find((m) => m.event_type === 'CLOCK_IN');
    if (!entry)
        return null;
    return ensure(db, e, Number(entry.occurred_at));
}
router.get('/companies/:companyId/journeys', async (req, res) => {
    if (!access(req, res))
        return;
    const db = await client_1.default.connect();
    try {
        const employees = (await db.query('SELECT id_remote,id_local,company_id,employee_code,full_name FROM employees WHERE company_id=$1 AND is_active ORDER BY full_name', [req.params.companyId])).rows;
        const result = [];
        for (const e of employees) {
            await db.query('BEGIN');
            try {
                await db.query('SELECT id_remote FROM employees WHERE id_remote=$1 FOR UPDATE', [e.id_remote]);
                const s = await current(db, e);
                if (s)
                    result.push(await refreshJourney(db, s, e));
                await db.query('COMMIT');
            }
            catch (error) {
                await db.query('ROLLBACK');
                throw error;
            }
        }
        const debts = (await db.query(`SELECT j.id,j.work_date::text,j.shortfall_ms,e.employee_code,e.full_name FROM employee_journeys j JOIN employees e ON e.id_remote=j.employee_id WHERE j.company_id=$1 AND j.shortfall_ms>0 AND j.closed_at IS NOT NULL AND j.resolved_at IS NULL ORDER BY j.work_date,e.full_name`, [req.params.companyId])).rows;
        res.json({ journeys: result, debts });
    }
    catch (e) {
        console.error(e);
        res.status(500).json({ error: 'No se pudieron consultar las jornadas' });
    }
    finally {
        db.release();
    }
});
router.post('/companies/:companyId/employees/:employeeCode/journey/:action', async (req, res) => {
    if (!access(req, res))
        return;
    const action = req.params.action;
    if (!['pause', 'resume'].includes(action)) {
        res.status(400).json({ error: 'Acción inválida' });
        return;
    }
    const db = await client_1.default.connect();
    try {
        await db.query('BEGIN');
        const e = (await db.query('SELECT id_remote,id_local,company_id,employee_code,full_name FROM employees WHERE company_id=$1 AND employee_code=$2 AND is_active FOR UPDATE', [req.params.companyId, req.params.employeeCode])).rows[0];
        if (!e)
            throw Error('Trabajador no encontrado');
        const s = await current(db, e);
        if (!s)
            throw Error('Se requiere entrada registrada y un horario con categoría.');
        await db.query('SELECT id FROM employee_journeys WHERE id=$1 FOR UPDATE', [s.id]);
        const state = await refreshJourney(db, s, e);
        if (state.closed)
            throw Error('La jornada ya tiene salida registrada.');
        const automatic = await db.query('SELECT 1 FROM automatic_shift_closures WHERE company_id=$1 AND employee_id=$2 AND work_date=$3', [e.company_id, e.id_remote, s.work_date]);
        if (automatic.rowCount)
            throw Error('La jornada ya se cerró por falta de salida; revisa su incidencia.');
        if (action === 'pause') {
            if (state.paused)
                throw Error('La jornada ya está pausada.');
            await db.query('INSERT INTO employee_journey_pauses(journey_id,started_at,paused_by) VALUES($1,$2,$3)', [s.id, Date.now(), req.user.id]);
        }
        else {
            const changed = await db.query('UPDATE employee_journey_pauses SET ended_at=$2,resumed_by=$3 WHERE journey_id=$1 AND ended_at IS NULL RETURNING id', [s.id, Date.now(), req.user.id]);
            if (!changed.rowCount)
                throw Error('La jornada no está pausada.');
        }
        const fresh = await refreshJourney(db, s, e);
        await db.query('COMMIT');
        res.json(fresh);
    }
    catch (e) {
        await db.query('ROLLBACK');
        res.status(400).json({ error: e instanceof Error ? e.message : 'No se pudo cambiar la jornada' });
    }
    finally {
        db.release();
    }
});
router.post('/companies/:companyId/journeys/:journeyId/resolve', async (req, res) => { if (!access(req, res))
    return; const note = String(req.body?.note || '').trim(); if (note.length < 5 || note.length > 1000) {
    res.status(400).json({ error: 'Indica cómo se repuso o justificó el tiempo pendiente.' });
    return;
} try {
    const r = await client_1.default.query('UPDATE employee_journeys SET resolved_at=NOW(),resolved_by=$3,resolution_note=$4 WHERE id=$1 AND company_id=$2 AND closed_at IS NOT NULL AND shortfall_ms>0 AND resolved_at IS NULL RETURNING id', [req.params.journeyId, req.params.companyId, req.user.id, note]);
    if (!r.rowCount) {
        res.status(404).json({ error: 'Pendiente no encontrado' });
        return;
    }
    res.json({ saved: true });
}
catch (e) {
    res.status(500).json({ error: 'No se pudo guardar la revisión' });
} });
exports.journeyDeviceRouter.get('/journey-deadlines', auth_1.authMiddleware, async (req, res) => {
    try {
        const d = (await client_1.default.query('SELECT company_id,employee_id,personal_enrollment,auth_token FROM devices WHERE id_remote=$1', [req.deviceId])).rows[0];
        if (!d?.company_id || d.personal_enrollment && d.auth_token !== req.headers.authorization?.split(/\s+/)[1]) {
            res.status(403).json({ error: 'Dispositivo no vinculado' });
            return;
        }
        const rows = (await client_1.default.query(`SELECT e.id_local AS employee_id_local,j.work_date::text,j.expected_exit_at,EXISTS(SELECT 1 FROM employee_journey_pauses p WHERE p.journey_id=j.id AND p.ended_at IS NULL) AND j.closed_at IS NULL AS paused,j.closed_at
 FROM employee_journeys j JOIN employees e ON e.id_remote=j.employee_id WHERE j.company_id=$1 AND j.entry_at >= $2 AND ($3::uuid IS NULL OR j.employee_id=$3)`, [d.company_id, Date.now() - 48 * 3600000, d.personal_enrollment ? d.employee_id : null])).rows;
        res.json({ journeys: rows.map(r => ({ ...r, expected_exit_at: r.expected_exit_at == null ? null : Number(r.expected_exit_at), closed_at: r.closed_at == null ? null : Number(r.closed_at) })) });
    }
    catch (e) {
        res.status(500).json({ error: 'No se pudo consultar el horario actualizado' });
    }
});
let busy = false;
async function processJourneys() { if (busy)
    return; busy = true; let db; try {
    db = await client_1.default.connect();
    const list = (await db.query(`SELECT e.id_remote,e.id_local,e.company_id,e.employee_code,e.full_name FROM employees e WHERE e.is_active AND EXISTS(SELECT 1 FROM attendance_records a WHERE a.company_id=e.company_id AND a.employee_id IN(e.id_local,e.id_remote::text,e.employee_code) AND a.event_type='CLOCK_IN' AND a.occurred_at >= $1)`, [Date.now() - 48 * 3600000])).rows;
    for (const e of list) {
        await db.query('BEGIN');
        try {
            await db.query('SELECT id_remote FROM employees WHERE id_remote=$1 FOR UPDATE', [e.id_remote]);
            const entries = (await db.query("SELECT DISTINCT occurred_at FROM attendance_records WHERE company_id=$1 AND employee_id IN($2,$3,$4) AND event_type='CLOCK_IN' AND occurred_at >= $5 ORDER BY occurred_at", [e.company_id, e.id_local, e.id_remote, e.employee_code, Date.now() - 48 * 3600000])).rows;
            for (const a of entries) {
                const s = await ensure(db, e, Number(a.occurred_at));
                if (s)
                    await refreshJourney(db, s, e);
            }
            await db.query('COMMIT');
        }
        catch (error) {
            await db.query('ROLLBACK');
            throw error;
        }
    }
}
finally {
    db?.release();
    busy = false;
} }
function startJourneyJob() { void processJourneys().catch(console.error); const timer = setInterval(() => { void processJourneys().catch(console.error); }, 60000); timer.unref(); }
exports.default = router;
