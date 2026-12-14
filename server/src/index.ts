import journeysRouter, {journeyDeviceRouter,startJourneyJob} from './routes/journeys';
import workerEnrollmentRouter, { workerDeviceRouter } from './routes/worker-enrollment';
import administrativeAttendanceRouter from './routes/administrative-attendance';
import { startMissingExitJob } from './services/missing-exits';
import configurationSecurityRouter from './routes/configuration-security';
import nexoraRouter, { devicePositionsRouter } from './routes/nexora';
import 'dotenv/config';
import express from 'express';
import path from 'path';

import { initDb } from './db/migrate';
import devicesRouter from './routes/devices';
import employeesRouter from './routes/employees';
import attendanceRouter from './routes/attendance';
import adminRouter, { startAutomaticAbsenceJob } from './routes/admin';
import sharedCheckerEmployeesRouter from './routes/shared-checker-employees';
import sharedCheckerRouter from './routes/shared-checker';

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

/* =========================
   SEGURIDAD
========================= */

if (
  process.env.NODE_ENV === 'production' &&
  !process.env.JWT_SECRET
) {
  throw new Error('JWT_SECRET es obligatorio en producción');
}

/* =========================
   MIDDLEWARE
========================= */

app.disable('x-powered-by');

app.use(
  express.json({
    limit: '10mb',
  }),
);

/* =========================
   ARCHIVOS PÚBLICOS
========================= */

const publicDir = path.resolve(
  process.env.PUBLIC_DIR ?? path.join(process.cwd(), 'public'),
);

console.log('Sirviendo archivos públicos desde:', publicDir);

app.use(express.static(publicDir));

app.use(
  '/img',
  express.static(path.join(publicDir, 'img')),
);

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

app.use('/api/devices', workerDeviceRouter);
app.use('/api/devices', devicesRouter);
app.use('/api/employees',journeyDeviceRouter);
app.use('/api/employees', employeesRouter);
app.use('/api/attendance', attendanceRouter);
app.use('/api/positions', devicePositionsRouter);
app.use('/api/admin/superadmin/administrative',administrativeAttendanceRouter);
  app.use('/api/admin', configurationSecurityRouter);
  app.use('/api/admin', nexoraRouter);
app.use('/api/admin', workerEnrollmentRouter);
app.use('/api/admin',journeysRouter);
app.use('/api/admin', adminRouter);

// Alta y asignación de trabajadores a tablets
app.use('/api/admin', sharedCheckerEmployeesRouter);

// Checador web
app.use('/api/shared-checker', sharedCheckerRouter);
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

async function start(): Promise<void> {
  try {
    await initDb();
    startAutomaticAbsenceJob();
    startJourneyJob();
    startMissingExitJob();

    /*
     * No se especifica host de forma manual.
     * Esto mantiene compatibilidad con el healthcheck actual:
     * http://localhost:3000/api/health
     */
    app.listen(PORT, () => {
      console.log(`NEXORA API corriendo en puerto ${PORT}`);
      console.log(`Public dir: ${publicDir}`);
    });
  } catch (err) {
    console.error('Error al inicializar la base de datos:', err);
    process.exit(1);
  }
}

void start();
