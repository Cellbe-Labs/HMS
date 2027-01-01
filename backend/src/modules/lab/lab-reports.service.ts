import { randomUUID } from 'node:crypto';
import { businessRule, conflict, notFound } from '../../common/errors.ts';
import { detectFileType, fileStorage, safeFileName } from '../../common/file-storage.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma } from '../../database/client.ts';
import { auditService } from '../../audit/index.ts';
import { usersService } from '../auth/index.ts';
import { labRepository as repo } from './lab.repository.ts';
import { scope, stamp } from './lab-helpers.ts';
import type { UploadedFile } from './lab-outsourced.service.ts';

// The machine printout (PDF or photo) of an order, kept beside its results so anyone in the lab
// can open it later. Uploading never changes results; reading values off it is a separate, optional step.
async function listFor(ctx: AuthedContext, orderId: string) {
  const rows = await repo.listReports(ctx.user.branchId, orderId);
  const names = await usersService.names(ctx, rows.map((r) => r.createdBy).filter((id): id is string => Boolean(id)));
  return rows.map((r) => ({
    id: r.id,
    fileName: r.fileName,
    mimeType: r.mimeType,
    sizeBytes: r.sizeBytes,
    uploadedAt: r.createdAt.toISOString(),
    uploadedBy: r.createdBy ? { id: r.createdBy, name: names.get(r.createdBy) ?? 'Staff' } : null,
  }));
}

export const labReportsService = {
  async listOrderReports(ctx: AuthedContext, id: string) {
    const order = await repo.findOrderById(ctx.user.branchId, id);
    if (!order) throw notFound('Lab order');
    return listFor(ctx, order.id);
  },

  async uploadOrderReport(ctx: AuthedContext, id: string, file: UploadedFile | undefined) {
    if (!file || file.size === 0) throw businessRule('FILE_REQUIRED', 'Choose the report to upload.');
    const type = detectFileType(file.buffer);
    if (!type) throw businessRule('UNSUPPORTED_FILE_TYPE', 'Upload a PDF, JPEG or PNG file.');
    const order = await repo.findOrderById(ctx.user.branchId, id);
    if (!order) throw notFound('Lab order');
    if (order.status === 'CANCELLED') throw conflict('This order is cancelled.');

    // The file is written first; a failed save leaves an unreferenced file, never a record pointing at nothing.
    const fileKey = `lab/${order.id}/reports/${randomUUID()}.${type.extension}`;
    await fileStorage.put(fileKey, file.buffer, type.mimeType);
    const fileName = safeFileName(file.originalname, type.extension, 'lab-report');
    await prisma.$transaction(async (tx) => {
      await repo.createReport({ ...scope(ctx), ...stamp(ctx), orderId: order.id, fileKey, fileName, mimeType: type.mimeType, sizeBytes: file.size }, tx);
      await auditService.record(
        ctx,
        { action: 'update', entity: 'lab_order', entityId: order.id, patientId: order.patientId, summary: `Attached the lab report ${fileName} to lab order ${order.orderNumber}` },
        tx,
      );
    });
    return listFor(ctx, order.id);
  },

  // Opening the report is a read of the patient record, so it is audited.
  async openOrderReport(ctx: AuthedContext, id: string, reportId: string) {
    const order = await repo.findOrderById(ctx.user.branchId, id);
    if (!order) throw notFound('Lab order');
    const report = await repo.findReport(ctx.user.branchId, order.id, reportId);
    if (!report) throw notFound('Lab report');
    const stream = await fileStorage.read(report.fileKey);
    if (!stream) throw businessRule('FILE_MISSING', 'The file for this report cannot be found. Ask IT to restore it from backup.');
    await auditService.record(ctx, {
      action: 'read',
      entity: 'lab_order',
      entityId: order.id,
      patientId: order.patientId,
      summary: `Opened the lab report ${report.fileName} on lab order ${order.orderNumber}`,
    });
    return { stream, mimeType: report.mimeType, fileName: report.fileName, sizeBytes: report.sizeBytes };
  },
};
