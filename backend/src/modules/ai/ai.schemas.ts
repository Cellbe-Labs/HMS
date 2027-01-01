import { z } from 'zod';
import { paginationQuery } from '../../common/pagination.ts';

export const AI_FEATURES = ['DISCHARGE_SUMMARY', 'CONSULT_NOTE', 'LAB_EXPLANATION', 'LAB_REPORT_READ'] as const;
export type AiFeature = (typeof AI_FEATURES)[number];
export const AI_LANGUAGES = ['en', 'hi'] as const;

const id = z.uuid();
const day = z.iso.date('Enter a date as YYYY-MM-DD');

export const dischargeSummaryDraftBody = z.object({ admissionId: id });

export const consultNoteDraftBody = z.object({
  text: z.string().trim().min(10, 'Write at least a line of the note').max(8000, 'Keep the note under 8000 characters'),
  // The patient the note is about: lets the draft use age and sex, and keeps the name out.
  patientId: id.nullish().default(null),
});

export const labExplanationDraftBody = z.object({
  labOrderId: id,
  language: z.enum(AI_LANGUAGES).default('en'),
});

// multipart/form-data: the report is the "file" part, the order is this field.
export const labResultsDraftBody = z.object({ labOrderId: id });

export const listRequestsQuery = paginationQuery.extend({
  feature: z.enum(AI_FEATURES).optional(),
  from: day.optional(),
  to: day.optional(),
});

export const usageQuery = z.object({ from: day.optional(), to: day.optional() });

export type LabResultsDraftInput = z.infer<typeof labResultsDraftBody>;
export type ConsultNoteDraftInput = z.infer<typeof consultNoteDraftBody>;
export type LabExplanationDraftInput = z.infer<typeof labExplanationDraftBody>;
export type ListRequestsQuery = z.infer<typeof listRequestsQuery>;
export type UsageQuery = z.infer<typeof usageQuery>;

// What each helper must answer with (JSON Schema for structured outputs, and Zod to check it).
export const dischargeDraftSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['finalDiagnosis', 'treatmentGiven', 'conditionAtDischarge', 'followUpAdvice', 'medicinesAdvice'],
  properties: {
    finalDiagnosis: { type: 'string' },
    treatmentGiven: { type: 'string' },
    conditionAtDischarge: { type: 'string' },
    followUpAdvice: { type: 'string' },
    medicinesAdvice: { type: 'string' },
  },
} as const;
// Capped at what the discharge summary and consult note accept, so a draft can always be saved.
const section = z.string().max(8000);
const note = z.string().max(4000);
export const dischargeDraft = z.object({
  finalDiagnosis: section,
  treatmentGiven: section,
  conditionAtDischarge: section,
  followUpAdvice: section,
  medicinesAdvice: section,
});

export const consultDraftSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['complaints', 'examination', 'diagnosis', 'advice'],
  properties: {
    complaints: { type: 'string' },
    examination: { type: 'string' },
    diagnosis: { type: 'string' },
    advice: { type: 'string' },
  },
} as const;
export const consultDraft = z.object({ complaints: note, examination: note, diagnosis: z.string().max(1000), advice: z.string().max(2000) });

export const labExplanationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['explanation'],
  properties: { explanation: { type: 'string' } },
} as const;
export const labExplanation = z.object({ explanation: z.string().max(8000) });

// Values read off an uploaded report: each answer names a parameter by the short key it was given.
export const labResultsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['results'],
  properties: {
    results: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['key', 'value'], properties: { key: { type: 'string' }, value: { type: 'string' } } },
    },
  },
} as const;
export const labResults = z.object({ results: z.array(z.object({ key: z.string(), value: z.string() })).max(400) });
