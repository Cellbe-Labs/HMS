import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map([['user-1', 'Tech']])) } }));
vi.mock('./radiology.repository.ts');
vi.mock('../../common/file-storage.ts', async () => {
  const actual = await vi.importActual<typeof import('../../common/file-storage.ts')>('../../common/file-storage.ts');
  return { detectFileType: actual.detectFileType, safeFileName: actual.safeFileName, fileStorage: { put: vi.fn(), read: vi.fn() } };
});

import { auditService } from '../../audit/index.ts';
import { fileStorage } from '../../common/file-storage.ts';
import { radiologyRepository as repo } from './radiology.repository.ts';
import { radiologyFilesService } from './radiology-files.service.ts';

const ctx = makeCtx(['radiology.read', 'radiology.orders.create']);
const order = { id: 'ord-1', patientId: 'pat-1', accessionNumber: 'RAD-1', status: 'SCHEDULED' };
// A minimal PNG: the signature, a header chunk, and the end chunk.
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24), Buffer.from('IEND\xaeB`\x82', 'latin1')]);
const file = (buffer: Buffer, name = 'chest.png') => ({ buffer, size: buffer.length, originalname: name });

describe('radiologyFilesService.uploadFile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(repo.find).mockResolvedValue(order as never);
    vi.mocked(repo.listFiles).mockResolvedValue([]);
  });

  it('refuses a missing file and a file that is not a PDF, JPEG or PNG', async () => {
    await expect(radiologyFilesService.uploadFile(ctx, 'ord-1', undefined)).rejects.toMatchObject({ code: 'FILE_REQUIRED' });
    await expect(radiologyFilesService.uploadFile(ctx, 'ord-1', file(Buffer.from('MZ not an image'), 'x.png'))).rejects.toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE' });
    expect(fileStorage.put).not.toHaveBeenCalled();
  });

  it('refuses a file for a cancelled order', async () => {
    vi.mocked(repo.find).mockResolvedValue({ ...order, status: 'CANCELLED' } as never);
    await expect(radiologyFilesService.uploadFile(ctx, 'ord-1', file(png))).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('stores the file by key, records it and audits the attachment', async () => {
    await radiologyFilesService.uploadFile(ctx, 'ord-1', file(png));
    expect(fileStorage.put).toHaveBeenCalledWith(expect.stringMatching(/^radiology\/ord-1\/files\/.+\.png$/), png, 'image/png');
    expect(repo.createFile).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'ord-1', mimeType: 'image/png', sizeBytes: png.length }), expect.anything());
    expect(auditService.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ entity: 'radiology_order', patientId: 'pat-1' }), expect.anything());
  });
});

describe('radiologyFilesService.openFile', () => {
  it('audits the read of the patient record', async () => {
    vi.mocked(repo.find).mockResolvedValue(order as never);
    vi.mocked(repo.findFile).mockResolvedValue({ id: 'f-1', fileKey: 'radiology/ord-1/files/a.png', fileName: 'chest.png', mimeType: 'image/png', sizeBytes: 10 } as never);
    vi.mocked(fileStorage.read).mockResolvedValue({} as never);
    await radiologyFilesService.openFile(ctx, 'ord-1', 'f-1');
    expect(auditService.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'read', patientId: 'pat-1' }));
  });
});
