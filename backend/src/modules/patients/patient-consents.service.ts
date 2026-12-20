import { randomUUID } from 'node:crypto';
import { auditService } from '../../audit/index.ts';
import { businessRule, notFound } from '../../common/errors.ts';
import { detectFileType, fileStorage } from '../../common/file-storage.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { assertVersion } from '../../common/optimistic-lock.ts';
import { prisma } from '../../database/client.ts';
import type { PatientConsent } from '../../database/generated/client.ts';
import { usersService } from '../auth/index.ts';
import { idProofColumns } from './id-proof.ts';
import { ageInMonths } from './vitals-flags.ts';
import { patientsRepository as repo } from './patients.repository.ts';
import type { RecordConsentInput, WithdrawConsentInput } from './patients.schemas.ts';

export const CONSENT_LABELS: Record<PatientConsent['type'], string> = {
  GENERAL_TREATMENT: 'general treatment',
  PROCEDURE: 'a procedure',
  ANAESTHESIA: 'anaesthesia',
  BLOOD_TRANSFUSION: 'blood transfusion',
  HIGH_RISK: 'a high-risk treatment',
  ICU_ADMISSION: 'ICU admission',
  HIV_TEST: 'an HIV test',
  LAMA: 'leaving against medical advice',
  REFUSAL_OF_TREATMENT: 'refusing treatment',
  MTP: 'termination of pregnancy (Form C)',
  PCPNDT: 'ultrasound in pregnancy (Form F)',
  PHOTO_VIDEO: 'photos or video',
  RESEARCH: 'research',
  DATA_SHARING: 'sharing records',
  OTHER: 'other',
};

async function patientOrThrow(ctx: AuthedContext, patientId: string) {
  const patient = await repo.findPatient(ctx.user.hospitalId, patientId);
  if (!patient) throw notFound('Patient');
  return patient;
}

function toConsent(c: PatientConsent, names: Map<string, string>, documents: Map<string, string>) {
  const who = (id: string | null) => (id ? { id, name: names.get(id) ?? null } : null);
  return {
    id: c.id,
    type: c.type,
    details: c.details,
    nature: c.nature,
    risks: c.risks,
    alternatives: c.alternatives,
    benefits: c.benefits,
    givenBy: c.givenBy,
    signerName: c.signerName,
    signerRelation: c.signerRelation,
    // Never the number itself.
    guardianIdProof: c.guardianIdType ? { type: c.guardianIdType, last4: c.guardianIdLast4 ?? '' } : null,
    signedWith: c.signedWith,
    witnessName: c.witnessName,
    witnessRelation: c.witnessRelation,
    doctorName: c.doctorName,
    doctorRegistrationNumber: c.doctorRegistrationNumber,
    language: c.language,
    interpreterName: c.interpreterName,
    place: c.place,
    // The signature itself is fetched separately, and only by those who open it (audited).
    hasSignature: c.signatureKey !== null,
    document: c.documentId ? { id: c.documentId, title: documents.get(c.documentId) ?? 'Scanned form' } : null,
    status: c.status,
    givenAt: c.givenAt,
    recordedBy: who(c.createdBy),
    withdrawnAt: c.withdrawnAt,
    withdrawnReason: c.withdrawnReason,
    withdrawnBy: who(c.withdrawnBy),
    version: c.version,
  };
}

async function present(ctx: AuthedContext, patientId: string, rows: PatientConsent[]) {
  const [names, documents] = await Promise.all([
    usersService.names(ctx, rows.flatMap((r) => [r.createdBy, r.withdrawnBy])),
    repo.documentTitles(patientId, rows.flatMap((r) => (r.documentId ? [r.documentId] : []))),
  ]);
  return rows.map((r) => toConsent(r, names, documents));
}

// A drawn signature: a real PNG, not empty, and not too large to be a signature.
export function signatureBytes(base64: string) {
  const data = Buffer.from(base64, 'base64');
  if (data.length < 100 || detectFileType(data)?.mimeType !== 'image/png') {
    throw businessRule('INVALID_SIGNATURE', 'The signature could not be read. Ask the patient to sign again.');
  }
  return data;
}

export const patientConsentsService = {
  async list(ctx: AuthedContext, patientId: string) {
    const patient = await patientOrThrow(ctx, patientId);
    const rows = await repo.listConsents(patientId);
    await auditService.record(ctx, { action: 'read', entity: 'patient_consent', entityId: patientId, patientId, summary: `Viewed consents of ${patient.fullName} (${patient.mrn})` });
    return { data: await present(ctx, patientId, rows) };
  },

  async record(ctx: AuthedContext, patientId: string, input: RecordConsentInput) {
    if (!input.signaturePng && !input.documentId) {
      throw businessRule('SIGNATURE_OR_FORM_REQUIRED', 'Have the patient sign on screen, or choose the scanned consent form.');
    }
    if (input.signedWith === 'THUMB_IMPRESSION' && !input.witnessName) {
      throw businessRule('WITNESS_REQUIRED', 'A thumb impression needs a witness. Enter the witness who saw it given.');
    }
    if (input.byInterpreter && !input.interpreterName) {
      throw businessRule('INTERPRETER_REQUIRED', 'Enter the name of the interpreter who explained it.');
    }
    const patient = await patientOrThrow(ctx, patientId);
    // Under 18 a patient cannot consent for themselves in India: a parent or guardian signs.
    if (input.givenBy === 'PATIENT' && ageInMonths(patient.dateOfBirth, new Date()) < 18 * 12) {
      throw businessRule('GUARDIAN_REQUIRED', 'This patient is under 18. A parent or legal guardian must sign the consent.');
    }
    const guardian = input.givenBy === 'GUARDIAN' ? idProofColumns(input.guardianIdProof) : idProofColumns(null);
    const signature = input.signaturePng ? signatureBytes(input.signaturePng) : null;
    if (input.documentId) {
      const document = await repo.findDocument(patientId, input.documentId);
      if (!document || document.kind !== 'CONSENT_FORM') {
        throw businessRule('INVALID_DOCUMENT', 'Choose a consent form uploaded to this patient\'s documents.');
      }
    }

    // As with documents, the file is written first: a failed save leaves only an unused file.
    const signatureKey = signature ? `patients/${patientId}/consents/${randomUUID()}.png` : null;
    if (signature && signatureKey) await fileStorage.put(signatureKey, signature, 'image/png');

    const consent = await prisma.$transaction(async (tx) => {
      const created = await repo.createConsent(
        {
          hospitalId: ctx.user.hospitalId,
          branchId: ctx.user.branchId,
          patientId,
          type: input.type,
          details: input.details,
          nature: input.nature,
          risks: input.risks,
          alternatives: input.alternatives,
          benefits: input.benefits,
          givenBy: input.givenBy,
          signerName: input.signerName,
          signerRelation: input.givenBy === 'GUARDIAN' ? input.signerRelation : null,
          guardianIdType: guardian.idProofType,
          guardianIdNumberEncrypted: guardian.idProofNumberEncrypted,
          guardianIdLast4: guardian.idProofLast4,
          signedWith: input.signedWith,
          witnessName: input.witnessName,
          witnessRelation: input.witnessRelation,
          doctorName: input.doctorName,
          doctorRegistrationNumber: input.doctorRegistrationNumber,
          language: input.language,
          interpreterName: input.byInterpreter ? input.interpreterName : null,
          place: input.place,
          signatureKey,
          documentId: input.documentId,
          createdBy: ctx.user.id,
          updatedBy: ctx.user.id,
        },
        tx,
      );
      await auditService.record(
        ctx,
        {
          action: 'create',
          entity: 'patient_consent',
          entityId: created.id,
          patientId,
          summary: `Recorded consent for ${CONSENT_LABELS[input.type]}${input.details ? ` (${input.details})` : ''} from ${patient.fullName} (${patient.mrn}), ${input.signedWith === 'THUMB_IMPRESSION' ? 'thumb impression of' : 'signed by'} ${input.signerName}`,
        },
        tx,
      );
      return created;
    });
    const [result] = await present(ctx, patientId, [consent]);
    return result!;
  },

  // The consent stays on the record, marked withdrawn, so it is clear what was agreed and when.
  async withdraw(ctx: AuthedContext, patientId: string, consentId: string, input: WithdrawConsentInput) {
    const patient = await patientOrThrow(ctx, patientId);
    const consent = await prisma.$transaction(async (tx) => {
      const before = await repo.findConsent(patientId, consentId, tx);
      if (!before) throw notFound('Consent');
      assertVersion('consent', before, input.version);
      if (before.status === 'WITHDRAWN') throw businessRule('CONSENT_WITHDRAWN', 'This consent is already withdrawn.');
      const after = await repo.updateConsent(
        consentId,
        { status: 'WITHDRAWN', withdrawnAt: new Date(), withdrawnBy: ctx.user.id, withdrawnReason: input.reason, updatedBy: ctx.user.id },
        tx,
        input.version,
      );
      await auditService.record(
        ctx,
        {
          action: 'update',
          entity: 'patient_consent',
          entityId: consentId,
          patientId,
          summary: `${patient.fullName} (${patient.mrn}) withdrew consent for ${CONSENT_LABELS[before.type]}: ${input.reason}`,
          changes: { status: { from: 'GIVEN', to: 'WITHDRAWN' } },
        },
        tx,
      );
      return after;
    });
    const [result] = await present(ctx, patientId, [consent]);
    return result!;
  },

  async openSignature(ctx: AuthedContext, patientId: string, consentId: string) {
    const patient = await patientOrThrow(ctx, patientId);
    const consent = await repo.findConsent(patientId, consentId);
    if (!consent?.signatureKey) throw notFound('Signature');
    const stream = await fileStorage.read(consent.signatureKey);
    if (!stream) throw businessRule('FILE_MISSING', 'The signature file cannot be found. Ask IT to restore it from backup.');
    await auditService.record(ctx, { action: 'read', entity: 'patient_consent', entityId: consentId, patientId, summary: `Opened the consent signature of ${patient.fullName} (${patient.mrn})` });
    return stream;
  },
};
