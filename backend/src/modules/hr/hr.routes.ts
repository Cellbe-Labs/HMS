import { uploadLimiter } from '../../common/rate-limit.ts';
import multer from 'multer';
import { env } from '../../config/env.ts';
import { createRouter } from '../../common/router.ts';
import { hrController as c } from './hr.controller.ts';

const r = createRouter();
const read = { permission: 'hr.read' } as const;
const roster = { permission: 'hr.roster.manage' } as const;
const attendance = { permission: 'hr.attendance.manage' } as const;
const self = { permission: 'hr.attendance.self' } as const;
const apply = { permission: 'hr.leave.apply' } as const;
const approve = { permission: 'hr.leave.approve' } as const;
const payRead = { permission: 'hr.payroll.read' } as const;
const payManage = { permission: 'hr.payroll.manage' } as const;

// Documents are held in memory only long enough to check their type and store them.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 1 } });

r.get('/hr/shifts', read, c.listShifts);
r.post('/hr/shifts', roster, c.createShift);
r.patch('/hr/shifts/:id', roster, c.updateShift);
r.get('/hr/roster', read, c.roster);
r.put('/hr/roster', roster, c.saveRoster);

r.post('/hr/attendance/check-in', attendance, c.checkIn);
r.post('/hr/attendance/check-out', attendance, c.checkOut);
r.get('/hr/attendance', read, c.monthAttendance);
r.post('/hr/me/attendance/check-in', self, c.selfCheckIn);
r.post('/hr/me/attendance/check-out', self, c.selfCheckOut);
r.get('/hr/me/attendance/today', self, c.selfToday);
r.get('/hr/me/attendance', self, c.selfMonthAttendance);

// On-duty / missed-punch requests: staff ask for a day to be filled in; HR approves (never their own).
r.get('/hr/me/attendance/corrections', self, c.listOwnCorrections);
r.post('/hr/me/attendance/corrections', self, c.requestCorrection);
r.post('/hr/attendance/corrections/:id/cancel', self, c.cancelCorrection);
r.get('/hr/attendance/corrections', read, c.listCorrections);
r.post('/hr/attendance/corrections/:id/approve', attendance, c.approveCorrection);
r.post('/hr/attendance/corrections/:id/reject', attendance, c.rejectCorrection);

// Staff applying for leave need the types too.
r.get('/hr/leave-types', { anyPermission: ['hr.read', 'hr.leave.apply'] }, c.listLeaveTypes);
r.post('/hr/leave-types', approve, c.createLeaveType);
r.patch('/hr/leave-types/:id', approve, c.updateLeaveType);
r.get('/hr/leave', read, c.listLeave);
r.post('/hr/leave', apply, c.applyLeave);
r.get('/hr/leave/balance', read, c.balance);
r.post('/hr/leave/:id/approve', approve, c.approveLeave);
r.post('/hr/leave/:id/reject', approve, c.rejectLeave);
r.post('/hr/leave/:id/cancel', apply, c.cancelLeave);
r.get('/hr/me/leave', apply, c.listOwnLeave);
r.get('/hr/me/leave/balance', apply, c.ownBalance);

r.get('/hr/credentials', read, c.listCredentials);
r.post('/hr/credentials', attendance, c.createCredential);
r.patch('/hr/credentials/:id', attendance, c.updateCredential);
r.put('/hr/credentials/:id/document', attendance, uploadLimiter, upload.single('file'), c.uploadCredentialDocument);
r.get('/hr/credentials/:id/document', read, c.openCredentialDocument);

r.get('/hr/salary-structures', payRead, c.listStructures);
r.get('/hr/salary-structures/:staffId', payRead, c.getStructure);
r.put('/hr/salary-structures/:staffId', payManage, c.saveStructure);
r.get('/hr/payroll-runs', payRead, c.listRuns);
r.post('/hr/payroll-runs', payManage, c.createRun);
r.get('/hr/payroll-runs/:id', payRead, c.getRun);
r.post('/hr/payroll-runs/:id/recompute', payManage, c.recomputeRun);
r.post('/hr/payroll-runs/:id/finalise', payManage, c.finaliseRun);
r.get('/hr/payslips/:id', payRead, c.getPayslip);

export const hrRoutes = r.router;
