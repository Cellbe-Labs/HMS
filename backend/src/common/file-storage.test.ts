import { describe, expect, it, vi } from 'vitest';
import { detectFileType, safeFileName, setFileHeaders } from './file-storage.ts';

const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_END = Buffer.from('0000000049454e44ae426082', 'hex');
const body = Buffer.alloc(100);

describe('detectFileType', () => {
  it('accepts a whole PDF, PNG and JPEG', () => {
    expect(detectFileType(Buffer.from('%PDF-1.7\n...\n%%EOF\n'))?.mimeType).toBe('application/pdf');
    expect(detectFileType(Buffer.concat([PNG_HEAD, body, PNG_END]))?.mimeType).toBe('image/png');
    expect(detectFileType(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), body, Buffer.from([0xff, 0xd9])]))?.mimeType).toBe('image/jpeg');
  });

  it('refuses a PDF with no %%EOF near the end', () => {
    expect(detectFileType(Buffer.from('%PDF-1.7 cut short'))).toBeNull();
    expect(detectFileType(Buffer.concat([Buffer.from('%PDF-1.7\n%%EOF\n'), Buffer.alloc(2048, 0x41)]))).toBeNull();
  });

  it('refuses a PNG without its IEND chunk and a JPEG without FFD9', () => {
    expect(detectFileType(Buffer.concat([PNG_HEAD, body]))).toBeNull();
    expect(detectFileType(Buffer.concat([PNG_HEAD, body, PNG_END, Buffer.from('<script>')]))).toBeNull();
    expect(detectFileType(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), body]))).toBeNull();
  });
});

describe('safeFileName', () => {
  it('drops path parts and header-breaking characters, falling back to a name', () => {
    expect(safeFileName('../../etc/"report".pdf', 'pdf')).toBe('etcreport.pdf');
    expect(safeFileName('???.png', 'png', 'credential')).toBe('credential.png');
  });
});

describe('setFileHeaders', () => {
  const headers = (file: Parameters<typeof setFileHeaders>[1], options?: Parameters<typeof setFileHeaders>[2]) => {
    const set = new Map<string, string>();
    setFileHeaders({ setHeader: vi.fn((k: string, v: string) => set.set(k, v)) } as never, file, options);
    return set;
  };

  it('serves a PDF inline in a sandbox, never sniffed or cached', () => {
    const h = headers({ mimeType: 'application/pdf', fileName: 'Lab "report".pdf', sizeBytes: 10 });
    expect(h.get('Content-Type')).toBe('application/pdf');
    expect(h.get('Content-Disposition')).toBe('inline; filename="Lab report.pdf"');
    expect(h.get('X-Content-Type-Options')).toBe('nosniff');
    expect(h.get('Content-Security-Policy')).toBe("sandbox; default-src 'none'");
    expect(h.get('Cache-Control')).toBe('private, no-store');
    expect(h.get('Content-Length')).toBe('10');
  });

  it('downloads on request, and an unknown type always as an octet stream', () => {
    expect(headers({ mimeType: 'image/png', fileName: 'x.png' }, { download: true }).get('Content-Disposition')).toBe('attachment; filename="x.png"');
    const odd = headers({ mimeType: 'text/html', fileName: 'x.html' });
    expect(odd.get('Content-Type')).toBe('application/octet-stream');
    expect(odd.get('Content-Disposition')).toMatch(/^attachment;/);
  });
});
