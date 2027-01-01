import { randomUUID } from 'node:crypto';
import { auditService } from '../../audit/index.ts';
import { businessRule, conflict, notFound } from '../../common/errors.ts';
import { detectFileType, fileStorage, safeFileName } from '../../common/file-storage.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma } from '../../database/client.ts';
import { usersService } from '../auth/index.ts';
import { radiologyRepository as repo } from './radiology.repository.ts';

export interface UploadedFile {
  buffer: Buffer;
  size: number;
  originalname: string;
}

const stamp = (ctx: AuthedContext) => ({ createdBy: ctx.user.id, updatedBy: ctx.user.id });
const scope = (ctx: AuthedContext) => ({ hospitalId: ctx.user.hospitalId, branchId: ctx.user.branchId });

async function orderOrThrow(ctx: AuthedContext, id: string) {
  const order = await repo.find(ctx.user.branchId, id);
  if (!order) throw notFound('Imaging order');
  return order;
}

async function listFor(ctx: AuthedContext, orderId: string) {
  const rows = await repo.listFiles(ctx.user.branchId, orderId);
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

// Images and films kept beside an imaging order (a scan exported as PDF, JPEG or PNG). The order's
// report is separate; nothing here changes it.
export const radiologyFilesService = {
  async listFiles(ctx: AuthedContext, id: string) {
    const order = await orderOrThrow(ctx, id);
    return listFor(ctx, order.id);
  },

  async uploadFile(ctx: AuthedContext, id: string, file: UploadedFile | undefined) {
    if (!file || file.size === 0) throw businessRule('FILE_REQUIRED', 'Choose the image or film to upload.');
    const type = detectFileType(file.buffer);
    if (!type) throw businessRule('UNSUPPORTED_FILE_TYPE', 'Upload a PDF, JPEG or PNG file.');
    const order = await orderOrThrow(ctx, id);
    if (order.status === 'CANCELLED') throw conflict('This order is cancelled.');

    // The file is written first; a failed save leaves an unreferenced file, never a record pointing at nothing.
    const fileKey = `radiology/${order.id}/files/${randomUUID()}.${type.extension}`;
    await fileStorage.put(fileKey, file.buffer, type.mimeType);
    const fileName = safeFileName(file.originalname, type.extension, 'imaging-file');
    await prisma.$transaction(async (tx) => {
      await repo.createFile({ ...scope(ctx), ...stamp(ctx), orderId: order.id, fileKey, fileName, mimeType: type.mimeType, sizeBytes: file.size }, tx);
      await auditService.record(
        ctx,
        { action: 'update', entity: 'radiology_order', entityId: order.id, patientId: order.patientId, summary: `Attached the file ${fileName} to imaging order ${order.accessionNumber}` },
        tx,
      );
    });
    return listFor(ctx, order.id);
  },

  // Opening an image is a read of the patient record, so it is audited.
  async openFile(ctx: AuthedContext, id: string, fileId: string) {
    const order = await orderOrThrow(ctx, id);
    const row = await repo.findFile(ctx.user.branchId, order.id, fileId);
    if (!row) throw notFound('Imaging file');
    const stream = await fileStorage.read(row.fileKey);
    if (!stream) throw businessRule('FILE_MISSING', 'The file cannot be found. Ask IT to restore it from backup.');
    await auditService.record(ctx, {
      action: 'read',
      entity: 'radiology_order',
      entityId: order.id,
      patientId: order.patientId,
      summary: `Opened the file ${row.fileName} on imaging order ${order.accessionNumber}`,
    });
    return { stream, mimeType: row.mimeType, fileName: row.fileName, sizeBytes: row.sizeBytes };
  },
};
