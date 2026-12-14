"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.workerDeviceRouter = void 0;
exports.nextWorkerNumber = nextWorkerNumber;
exports.mapsCoordinates = mapsCoordinates;
const employee_photo_1 = require("../services/employee-photo");
const maps_address_1 = require("../services/maps-address");
const express_1 = require("express");
const crypto_1 = __importDefault(require("crypto"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const client_1 = __importDefault(require("../db/client"));
const user_auth_1 = require("../middleware/user-auth");
const auth_1 = require("../middleware/auth");
const admin = (0, express_1.Router)();
exports.workerDeviceRouter = (0, express_1.Router)();
const secret = () => { if (!process.env.JWT_SECRET)
    throw new Error('JWT_SECRET requerido'); return process.env.JWT_SECRET; };
const hash = (s) => crypto_1.default.createHash('sha256').update(s).digest('hex');
const encrypt = (s) => { const iv = crypto_1.default.randomBytes(12), c = crypto_1.default.createCipheriv('aes-256-gcm', Buffer.from(hash(secret()), 'hex'), iv); return Buffer.concat([iv, c.update(s), c.final(), c.getAuthTag()]).toString('base64'); };
const decrypt = (s) => { const b = Buffer.from(s, 'base64'), c = crypto_1.default.createDecipheriv('aes-256-gcm', Buffer.from(hash(secret()), 'hex'), b.subarray(0, 12)); c.setAuthTag(b.subarray(-16)); return Buffer.concat([c.update(b.subarray(12, -16)), c.final()]).toString(); };
const text = (s, max = 120) => typeof s === 'string' ? s.trim().slice(0, max) : '';
function nextWorkerNumber(rows, prefix) {
    const base = prefix.toUpperCase() + '-';
    let last = 0;
    for (const row of rows) {
        const code = String(row.employee_code || '').toUpperCase();
        if (!code.startsWith(base))
            continue;
        const suffix = code.slice(base.length);
        if (!/^\d+$/.test(suffix))
            continue;
        const n = Number(suffix);
        if (Number.isSafeInteger(n))
            last = Math.max(last, n);
    }
    if (last >= Number.MAX_SAFE_INTEGER)
        throw Error('Se alcanzó el límite de números de trabajador');
    return last + 1;
}
const access = (req, res) => { const ok = req.user?.role === 'superadmin' || req.user?.role === 'admin' && req.user.companyIds?.includes(req.params.companyId); if (!ok)
    res.status(403).json({ error: 'Sin acceso a esta empresa' }); return ok; };
admin.use(['/companies/:companyId/home-office-workers', '/companies/:companyId/employees/:employeeId/photo', '/companies/:companyId/worker-enrollment-codes', '/companies/:companyId/employees/:employeeId/renew-enrollment', '/companies/:companyId/worker-import', '/companies/:companyId/maps-location'], user_auth_1.userAuthMiddleware, user_auth_1.requirePasswordChangeComplete, (0, user_auth_1.requireRole)('admin', 'superadmin'));
// Load the roster directly for the selected company/date, including people with no GPS yet.
admin.get('/companies/:companyId/home-office-workers', async (req, res) => {
    if (!access(req, res))
        return;
    const date = String(req.query.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) !== date) {
        res.status(400).json({ error: 'Selecciona una fecha válida para el recorrido' });
        return;
    }
    try {
        const result = await client_1.default.query(`SELECT e.employee_code,e.full_name FROM employees e WHERE e.company_id=$1 AND (
 (e.is_active AND EXISTS(SELECT 1 FROM employee_work_sites ew WHERE ew.employee_id=e.id_remote AND ew.work_mode='FOREIGN'))
 OR EXISTS(SELECT 1 FROM employee_location_points lp WHERE lp.company_id=e.company_id AND lp.employee_id=e.id_remote AND lp.work_date=$2::date)
 ) ORDER BY lower(e.full_name),e.employee_code`, [req.params.companyId, date]);
        res.set('Cache-Control', 'no-store');
        res.json(result.rows);
    }
    catch (e) {
        res.status(500).json({ error: 'No se pudieron cargar los trabajadores Home office' });
    }
});
// Encrypted, recoverable codes are only returned to authorized company administrators.
admin.get('/companies/:companyId/worker-enrollment-codes', async (req, res) => {
    if (!access(req, res))
        return;
    const c = await client_1.default.connect();
    try {
        await c.query('BEGIN');
        const rows = await c.query(`SELECT e.id_remote,e.employee_code,e.full_name,e.department,EXISTS(SELECT 1 FROM devices d WHERE d.employee_id=e.id_remote AND d.company_id=e.company_id AND d.auth_token IS NOT NULL) AS device_linked FROM employees e WHERE e.company_id=$1 AND e.is_active ORDER BY e.full_name FOR UPDATE OF e`, [req.params.companyId]);
        const out = [];
        for (const e of rows.rows) {
            let row = (await c.query('SELECT encrypted_code FROM employee_enrollment_credentials WHERE employee_id=$1', [e.id_remote])).rows[0];
            if (!row) {
                const code = 'NX-' + crypto_1.default.randomBytes(16).toString('hex').toUpperCase();
                row = (await c.query('INSERT INTO employee_enrollment_credentials(employee_id,code_hash,encrypted_code) VALUES($1,$2,$3) RETURNING encrypted_code', [e.id_remote, hash(code), encrypt(code)])).rows[0];
            }
            out.push({ ...e, enrollment_code: decrypt(row.encrypted_code) });
        }
        await c.query('COMMIT');
        res.set('Cache-Control', 'no-store');
        res.json(out);
    }
    catch (e) {
        await c.query('ROLLBACK');
        console.error('Códigos personales:', e);
        res.status(500).json({ error: 'No se pudieron cargar los códigos' });
    }
    finally {
        c.release();
    }
});
admin.post('/companies/:companyId/employees/:employeeId/renew-enrollment', async (req, res) => {
    if (!access(req, res))
        return;
    if (req.body?.confirm !== true) {
        res.status(400).json({ error: 'Confirma el cambio de dispositivo' });
        return;
    }
    const c = await client_1.default.connect();
    try {
        await c.query('BEGIN');
        const e = (await c.query('SELECT id_remote FROM employees WHERE id_remote=$1 AND company_id=$2 FOR UPDATE', [req.params.employeeId, req.params.companyId])).rows[0];
        if (!e) {
            await c.query('ROLLBACK');
            res.status(404).json({ error: 'Trabajador no encontrado' });
            return;
        }
        // Keep attendance-linked device rows for traceability; detach only the personal binding.
        await c.query('UPDATE devices SET employee_id=NULL,auth_token=NULL,personal_enrollment=TRUE WHERE employee_id=$1', [e.id_remote]);
        const code = 'NX-' + crypto_1.default.randomBytes(16).toString('hex').toUpperCase();
        await c.query('INSERT INTO employee_enrollment_credentials(employee_id,code_hash,encrypted_code) VALUES($1,$2,$3) ON CONFLICT(employee_id) DO UPDATE SET code_hash=EXCLUDED.code_hash,encrypted_code=EXCLUDED.encrypted_code,created_at=NOW()', [e.id_remote, hash(code), encrypt(code)]);
        await c.query('COMMIT');
        res.set('Cache-Control', 'no-store');
        res.json({ enrollment_code: code });
    }
    catch (e) {
        await c.query('ROLLBACK');
        res.status(500).json({ error: 'No se pudo renovar el código' });
    }
    finally {
        c.release();
    }
});
const attempts = new Map();
exports.workerDeviceRouter.post('/enroll', async (req, res, next) => {
    const code = text(req.body?.enrollment_code, 100).toUpperCase();
    if (!code.startsWith('NX-')) {
        next();
        return;
    }
    const ip = req.ip || 'unknown', now = Date.now();
    for (const [k, v] of attempts)
        if (v.until < now)
            attempts.delete(k);
    const a = attempts.get(ip) || { count: 0, until: now + 15 * 60000 };
    a.count++;
    attempts.set(ip, a);
    if (a.count > 300) {
        res.status(429).json({ error: 'Espera unos minutos antes de intentar otra vez' });
        return;
    }
    const local = text(req.body?.local_id, 80), fingerprint = text(req.body?.device_fingerprint, 200);
    if (!local || !fingerprint) {
        res.status(400).json({ error: 'Datos del dispositivo incompletos' });
        return;
    }
    const c = await client_1.default.connect();
    try {
        await c.query('BEGIN');
        const e = (await c.query(`SELECT e.*,p.id AS position_id FROM employees e JOIN employee_enrollment_credentials ec ON ec.employee_id=e.id_remote JOIN companies co ON co.id=e.company_id AND co.is_active LEFT JOIN company_positions p ON p.company_id=e.company_id AND lower(p.name)=lower(e.department) AND p.is_active WHERE ec.code_hash=$1 AND e.is_active FOR UPDATE OF e`, [hash(code)])).rows[0];
        if (!e) {
            await c.query('ROLLBACK');
            res.status(401).json({ error: 'Código de enrolamiento no válido' });
            return;
        }
        const bound = (await c.query('SELECT id_remote,id_local FROM devices WHERE employee_id=$1 ORDER BY personal_enrollment DESC LIMIT 1 FOR UPDATE', [e.id_remote])).rows[0];
        if (bound && bound.id_local !== local) {
            await c.query('ROLLBACK');
            res.status(409).json({ error: 'Este trabajador ya tiene un celular vinculado. Pide al administrador renovar su código para cambiarlo.' });
            return;
        }
        const previous = (await c.query('SELECT id_remote,employee_id,company_id FROM devices WHERE id_local=$1 FOR UPDATE', [local])).rows[0];
        if (previous && (previous.employee_id && previous.employee_id !== e.id_remote || previous.company_id && previous.company_id !== e.company_id)) {
            await c.query('ROLLBACK');
            res.status(409).json({ error: 'Este celular ya está vinculado a otra persona o empresa' });
            return;
        }
        const deviceName = 'Teléfono ' + (e.first_name || e.full_name);
        const id = previous?.id_remote || crypto_1.default.randomUUID(), token = jsonwebtoken_1.default.sign({ deviceId: id }, secret(), { expiresIn: '365d' });
        await c.query(`INSERT INTO devices(id_remote,id_local,device_name,fingerprint,company_id,site_id,employee_id,position_id,auth_token,personal_enrollment) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE) ON CONFLICT(id_local) DO UPDATE SET device_name=EXCLUDED.device_name,fingerprint=EXCLUDED.fingerprint,company_id=EXCLUDED.company_id,site_id=EXCLUDED.site_id,employee_id=EXCLUDED.employee_id,position_id=EXCLUDED.position_id,auth_token=EXCLUDED.auth_token,personal_enrollment=TRUE`, [id, local, deviceName, fingerprint, e.company_id, e.site_id, e.id_remote, e.position_id, token]);
        await c.query('COMMIT');
        attempts.delete(ip);
        res.set('Cache-Control', 'no-store');
        res.json({ device_id: id, id_remote: id, device_name: deviceName, auth_token: token, site_id: e.site_id, company_id: e.company_id });
    }
    catch (e) {
        await c.query('ROLLBACK');
        console.error('Enrolamiento personal:', e);
        res.status(500).json({ error: 'No se pudo vincular el celular' });
    }
    finally {
        c.release();
    }
});
exports.workerDeviceRouter.get('/employee-profile', auth_1.authMiddleware, async (req, res) => {
    try {
        const e = (await client_1.default.query(`SELECT e.id_remote,e.id_local,e.employee_code,e.first_name,e.last_name_paternal,e.last_name_maternal,e.full_name,e.rfc,e.curp,e.nss,e.phone,e.department,e.mobile_profile_completed FROM devices d JOIN employees e ON e.id_remote=d.employee_id AND e.company_id=d.company_id WHERE d.id_remote=$1 AND d.personal_enrollment AND d.auth_token=$2 AND e.is_active`, [req.deviceId, req.headers.authorization?.split(/\s+/)[1]])).rows[0];
        if (!e) {
            res.status(404).json({ error: 'No hay trabajador vinculado al código' });
            return;
        }
        res.set('Cache-Control', 'no-store');
        res.json(e);
    }
    catch (e) {
        res.status(500).json({ error: 'No se pudo cargar el perfil' });
    }
});
exports.workerDeviceRouter.post('/employee-profile', auth_1.authMiddleware, async (req, res) => {
    const b = req.body || {}, first = text(b.first_name), paternal = text(b.last_name_paternal), maternal = text(b.last_name_maternal), rfc = text(b.rfc, 13).toUpperCase(), curp = text(b.curp, 18).toUpperCase(), nss = text(b.nss, 11), phone = text(b.phone, 30), department = text(b.department);
    if (!first || !paternal || rfc && !/^[A-ZÑ&0-9]{12,13}$/.test(rfc) || curp && !/^[A-Z0-9]{18}$/.test(curp) || nss && !/^\d{11}$/.test(nss)) {
        res.status(400).json({ error: 'Revisa nombre, RFC, CURP y NSS; los datos opcionales pueden quedar vacíos' });
        return;
    }
    let photo;
    try {
        photo = (0, employee_photo_1.decodeEmployeePhoto)(b.photo_base64);
    }
    catch (e) {
        res.status(400).json({ error: e instanceof Error ? e.message : 'Foto inválida' });
        return;
    }
    const c = await client_1.default.connect();
    try {
        await c.query('BEGIN');
        const bound = (await c.query(`SELECT e.id_remote,e.company_id FROM devices d JOIN employees e ON e.id_remote=d.employee_id AND e.company_id=d.company_id WHERE d.id_remote=$1 AND d.personal_enrollment AND d.auth_token=$2 AND e.is_active FOR UPDATE OF e,d`, [req.deviceId, req.headers.authorization?.split(/\s+/)[1]])).rows[0];
        if (!bound) {
            await c.query('ROLLBACK');
            res.status(403).json({ error: 'El celular ya no está vinculado; pide un código nuevo a tu empresa' });
            return;
        }
        if (department) {
            const allowed = await c.query('SELECT id FROM company_positions WHERE company_id=$1 AND is_active AND lower(name)=lower($2)', [bound.company_id, department]);
            if (!allowed.rowCount) {
                await c.query('ROLLBACK');
                res.status(400).json({ error: 'Selecciona un cargo activo de tu empresa' });
                return;
            }
        }
        const result = await c.query(`UPDATE employees SET first_name=$2,last_name_paternal=$3,last_name_maternal=$4,full_name=$5,rfc=NULLIF($6,''),curp=NULLIF($7,''),nss=NULLIF($8,''),phone=CASE WHEN $12::boolean THEN NULLIF($9::text,'') ELSE phone END,department=COALESCE(NULLIF($10,''),department),mobile_photo=COALESCE($11::bytea,mobile_photo),mobile_profile_completed=TRUE,updated_at=NOW() WHERE id_remote=$1 RETURNING employee_code,department`, [bound.id_remote, first, paternal, maternal, [first, paternal, maternal].filter(Boolean).join(' '), rfc, curp, nss, phone, department, photo, Object.prototype.hasOwnProperty.call(b, 'phone')]);
        await c.query(`UPDATE devices SET device_name=$2,position_id=(SELECT id FROM company_positions WHERE company_id=$3 AND lower(name)=lower($4) AND is_active LIMIT 1) WHERE id_remote=$1`, [req.deviceId, 'Teléfono ' + first, bound.company_id, result.rows[0].department]);
        await c.query('COMMIT');
        res.json({ saved: true, employee_code: result.rows[0].employee_code });
    }
    catch (e) {
        await c.query('ROLLBACK');
        console.error('No se pudo guardar el perfil móvil:', e instanceof Error ? e.name : 'error');
        res.status(409).json({ error: 'No se pudo guardar el perfil; revisa si RFC o CURP ya están registrados e intenta otra vez' });
    }
    finally {
        c.release();
    }
});
admin.get('/companies/:companyId/employees/:employeeId/photo', async (req, res) => {
    if (!access(req, res))
        return;
    try {
        const e = (await client_1.default.query('SELECT mobile_photo FROM employees WHERE company_id=$1 AND id_remote=$2', [req.params.companyId, req.params.employeeId])).rows[0];
        if (!e?.mobile_photo) {
            res.status(404).json({ error: 'Este trabajador todavía no tiene foto guardada' });
            return;
        }
        res.set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff').type('image/jpeg').send(e.mobile_photo);
    }
    catch (e) {
        res.status(500).json({ error: 'No se pudo cargar la foto' });
    }
});
admin.post('/companies/:companyId/worker-import', async (req, res) => {
    if (!access(req, res))
        return;
    const rows = req.body?.workers;
    if (!Array.isArray(rows) || !rows.length || rows.length > 100) {
        res.status(400).json({ error: 'Selecciona entre 1 y 100 trabajadores' });
        return;
    }
    const c = await client_1.default.connect();
    try {
        await c.query('BEGIN');
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [req.params.companyId]);
        const company = (await c.query('SELECT slug FROM companies WHERE id=$1 AND is_active', [req.params.companyId])).rows[0];
        if (!company)
            throw Error('Empresa no encontrada');
        let n = nextWorkerNumber((await c.query('SELECT employee_code FROM employees WHERE company_id=$1', [req.params.companyId])).rows, company.slug) - 1;
        const saved = [];
        for (let i = 0; i < rows.length; i++) {
            const w = rows[i], first = text(w.first_name), pat = text(w.last_name_paternal), mat = text(w.last_name_maternal), rfc = text(w.rfc, 13).toUpperCase(), curp = text(w.curp, 18).toUpperCase(), nss = text(w.nss, 11), hire = text(w.hire_date, 10), salary = w.daily_salary === '' || w.daily_salary == null ? null : Number(w.daily_salary);
            if (!first && !pat && !mat && !rfc && !curp && !nss)
                throw Error('Trabajador ' + (i + 1) + ': la fila está vacía; quítala o agrega sus datos.');
            if (rfc && !/^[A-ZÑ&0-9]{12,13}$/.test(rfc) || curp && !/^[A-Z0-9]{18}$/.test(curp) || nss && !/^\d{11}$/.test(nss))
                throw Error('Trabajador ' + (i + 1) + ': revisa RFC, CURP y NSS');
            if (hire && (!/^\d{4}-\d{2}-\d{2}$/.test(hire) || !Number.isFinite(Date.parse(hire))) || salary !== null && (!Number.isFinite(salary) || salary < 0))
                throw Error('Trabajador ' + (i + 1) + ': fecha o sueldo inválido');
            const position = (await c.query('SELECT name FROM company_positions WHERE company_id=$1 AND lower(name)=lower($2) AND is_active', [req.params.companyId, text(w.department)])).rows[0];
            if (text(w.department) && !position) {
                await c.query('INSERT INTO company_positions(company_id,name,is_active) VALUES($1,$2,TRUE) ON CONFLICT DO NOTHING', [req.params.companyId, text(w.department)]);
            }
            if (rfc || curp) {
                const dup = await c.query(`SELECT id_remote FROM employees WHERE company_id=$1 AND (($2<>'' AND upper(rfc)=$2) OR ($3<>'' AND upper(curp)=$3)) LIMIT 1`, [req.params.companyId, rfc, curp]);
                if (dup.rowCount)
                    throw Error('Trabajador ' + (i + 1) + ': ya existe ese RFC o CURP en la empresa');
            }
            if (w.shift_type && !['Matutina', 'Diurna', 'Nocturna', 'Mixta'].includes(w.shift_type))
                throw Error('Tipo de jornada inválido');
            const cat = w.category_number ? (await c.query('SELECT id FROM categories WHERE company_id=$1 AND category_number=$2', [req.params.companyId, Number(w.category_number)])).rows[0] : null;
            if (w.category_number && !cat)
                throw Error('Categoría no encontrada');
            let site = null;
            if (w.site_id && w.home_office !== true) {
                site = (await c.query('SELECT id FROM sites WHERE id=$1 AND company_id=$2', [w.site_id, req.params.companyId])).rows[0];
                if (!site)
                    throw Error('Centro de trabajo no válido');
            }
            const id = crypto_1.default.randomUUID(), code = company.slug.toUpperCase() + '-' + String(++n).padStart(4, '0'), full = [first, pat, mat].filter(Boolean).join(' ');
            await c.query(`INSERT INTO employees(id_remote,id_local,company_id,employee_code,first_name,last_name_paternal,last_name_maternal,full_name,rfc,curp,nss,phone,department,hire_date,daily_salary,category_id,site_id,shift_type,is_active) VALUES($1,$2,$3,$4,$5,$6,$7,$8,NULLIF($9,''),NULLIF($10,''),NULLIF($11,''),NULLIF($12,''),$13,NULLIF($14,'')::date,$15,$16,$17,$18,TRUE)`, [id, crypto_1.default.randomUUID(), req.params.companyId, code, first, pat, mat, full, rfc, curp, nss, text(w.phone, 30), position?.name || text(w.department) || null, hire, salary, cat?.id || null, site?.id || null, w.shift_type || null]);
            const days = cat ? (await c.query('SELECT weekday FROM category_workdays WHERE category_id=$1', [cat.id])).rows.map(d => Number(d.weekday)) : [1, 2, 3, 4, 5, 6, 7];
            for (const day of days) {
                if (cat)
                    await c.query('INSERT INTO employee_day_categories(employee_id,weekday,category_id) VALUES($1,$2,$3)', [id, day, cat.id]);
                if (site || w.home_office === true)
                    await c.query('INSERT INTO employee_work_sites(employee_id,weekday,work_mode,site_id) VALUES($1,$2,$3,$4)', [id, day, w.home_office === true ? 'FOREIGN' : 'SITE', site?.id || null]);
            }
            const enroll = 'NX-' + crypto_1.default.randomBytes(16).toString('hex').toUpperCase();
            await c.query('INSERT INTO employee_enrollment_credentials(employee_id,code_hash,encrypted_code) VALUES($1,$2,$3)', [id, hash(enroll), encrypt(enroll)]);
            saved.push({ id_remote: id, employee_code: code, full_name: full, enrollment_code: enroll });
        }
        await c.query('COMMIT');
        res.set('Cache-Control', 'no-store');
        res.status(201).json({ workers: saved });
    }
    catch (e) {
        await c.query('ROLLBACK');
        res.status(400).json({ error: e instanceof Error ? e.message : 'No se pudo importar; no se guardó ningún trabajador' });
    }
    finally {
        c.release();
    }
});
const mapsHost = (u) => u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443') && ['maps.app.goo.gl', 'goo.gl', 'maps.google.com', 'www.google.com', 'google.com', 'www.google.com.mx', 'maps.google.com.mx'].includes(u.hostname);
function mapsCoordinates(value) { const t = decodeURIComponent(value); const m = t.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/) || t.match(/[?&](?:q|query|ll)=(-?[\d.]+),\s*(-?[\d.]+)/) || t.match(/@(-?[\d.]+),(-?[\d.]+)/); if (!m)
    return null; const lat = Number(m[1]), lng = Number(m[2]); return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { latitude: lat, longitude: lng } : null; }
admin.post('/companies/:companyId/maps-location', async (req, res) => {
    if (!access(req, res))
        return;
    try {
        let u = new URL(String(req.body?.url || ''));
        if (!mapsHost(u))
            throw Error('Usa un enlace HTTPS de Google Maps');
        let coords = mapsCoordinates(u.href);
        for (let i = 0; !coords && i < 5; i++) {
            if (!mapsHost(u))
                throw Error('El enlace redirige fuera de Google Maps');
            const r = await fetch(u.href, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(8000) });
            const next = r.headers.get('location');
            if (!next)
                break;
            u = new URL(next, u);
            if (!mapsHost(u))
                throw Error('Redirección no permitida');
            coords = mapsCoordinates(u.href);
        }
        if (!coords) {
            res.status(422).json({ error: 'Este enlace no contiene coordenadas. En Maps selecciona el punto y copia el enlace completo con las coordenadas.' });
            return;
        }
        const name = (0, maps_address_1.mapsPlaceName)(u.pathname.match(/\/place\/([^/]+)/)?.[1] || '');
        let address = null, lookup_error = '';
        try {
            address = await (0, maps_address_1.reverseMapAddress)(coords.latitude, coords.longitude);
        }
        catch (e) {
            lookup_error = e instanceof Error ? e.message : 'No se pudo obtener el domicilio';
        }
        res.json({ ...coords, name: name || address?.place_name || '', address, lookup_error, attribution: 'Datos del domicilio: © OpenStreetMap contributors', warning: 'Revisa el punto y el domicilio antes de guardar.' });
    }
    catch (e) {
        res.status(400).json({ error: e instanceof Error ? e.message : 'No se pudo leer el enlace de Maps' });
    }
});
exports.default = admin;
