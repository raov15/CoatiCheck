"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const journeys_1 = __importStar(require("./routes/journeys"));
const worker_enrollment_1 = __importStar(require("./routes/worker-enrollment"));
const administrative_attendance_1 = __importDefault(require("./routes/administrative-attendance"));
const missing_exits_1 = require("./services/missing-exits");
const configuration_security_1 = __importDefault(require("./routes/configuration-security"));
const nexora_1 = __importStar(require("./routes/nexora"));
require("dotenv/config");
const express_1 = __importDefault(require("express"));
const path_1 = __importDefault(require("path"));
const migrate_1 = require("./db/migrate");
const devices_1 = __importDefault(require("./routes/devices"));
const employees_1 = __importDefault(require("./routes/employees"));
const attendance_1 = __importDefault(require("./routes/attendance"));
const admin_1 = __importStar(require("./routes/admin"));
const shared_checker_employees_1 = __importDefault(require("./routes/shared-checker-employees"));
const shared_checker_1 = __importDefault(require("./routes/shared-checker"));
const app = (0, express_1.default)();
const PORT = Number(process.env.PORT ?? 3000);
/* =========================
   SEGURIDAD
========================= */
if (process.env.NODE_ENV === 'production' &&
    !process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET es obligatorio en producción');
}
/* =========================
   MIDDLEWARE
========================= */
app.disable('x-powered-by');
app.use(express_1.default.json({
    limit: '10mb',
}));
/* =========================
   ARCHIVOS PÚBLICOS
========================= */
const publicDir = path_1.default.resolve(process.env.PUBLIC_DIR ?? path_1.default.join(process.cwd(), 'public'));
console.log('Sirviendo archivos públicos desde:', publicDir);
app.use(express_1.default.static(publicDir));
app.use('/img', express_1.default.static(path_1.default.join(publicDir, 'img')));
/* =========================
   HEALTH CHECK
========================= */
app.get('/api/health', (_req, res) => {
    res.status(200).json({
        status: 'ok',
        timestamp: new Date().toISOString(),
    });
});
/* =========================
   RUTAS API
========================= */
app.use('/api/devices', worker_enrollment_1.workerDeviceRouter);
app.use('/api/devices', devices_1.default);
app.use('/api/employees', journeys_1.journeyDeviceRouter);
app.use('/api/employees', employees_1.default);
app.use('/api/attendance', attendance_1.default);
app.use('/api/positions', nexora_1.devicePositionsRouter);
app.use('/api/admin/superadmin/administrative', administrative_attendance_1.default);
app.use('/api/admin', configuration_security_1.default);
app.use('/api/admin', nexora_1.default);
app.use('/api/admin', worker_enrollment_1.default);
app.use('/api/admin', journeys_1.default);
app.use('/api/admin', admin_1.default);
// Alta y asignación de trabajadores a tablets
app.use('/api/admin', shared_checker_employees_1.default);
// Checador web
app.use('/api/shared-checker', shared_checker_1.default);
/* =========================
   MANEJO DE RUTAS API 404
========================= */
app.use('/api', (_req, res) => {
    res.status(404).json({
        error: 'Ruta API no encontrada',
    });
});
/* =========================
   ARRANQUE
========================= */
async function start() {
    try {
        await (0, migrate_1.initDb)();
        (0, admin_1.startAutomaticAbsenceJob)();
        (0, journeys_1.startJourneyJob)();
        (0, missing_exits_1.startMissingExitJob)();
        /*
         * No se especifica host de forma manual.
         * Esto mantiene compatibilidad con el healthcheck actual:
         * http://localhost:3000/api/health
         */
        app.listen(PORT, () => {
            console.log(`NEXORA API corriendo en puerto ${PORT}`);
            console.log(`Public dir: ${publicDir}`);
        });
    }
    catch (err) {
        console.error('Error al inicializar la base de datos:', err);
        process.exit(1);
    }
}
void start();
