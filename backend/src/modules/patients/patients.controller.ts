import { authed } from '../../common/request-context.ts';
import { setFileHeaders } from '../../common/file-storage.ts';
import { validate } from '../../common/validate.ts';
import { patientDocumentsService } from './patient-documents.service.ts';
import {
  documentParams,
  openFileQuery,
  listVitalsQuery,
  medicalHistoryBody,
  patientParams,
  recordVitalsBody,
  registerPatientBody,
  searchPatientsQuery,
  updatePatientBody,
  uploadDocumentBody,
  consentParams,
  recordConsentBody,
  withdrawConsentBody,
  vitalsParams,
} from './patients.schemas.ts';
import { patientConsentsService } from './patient-consents.service.ts';
import { patientPhotoService } from './patient-photo.service.ts';
import { patientsService } from './patients.service.ts';
import { duplicatesQuery, mergePatientsBody } from './patients.schemas.ts';

export const patientsController = {
  duplicates: validate({ query: duplicatesQuery }, async (req, res) => {
    res.json(await patientsService.duplicates(authed(req.ctx), req.valid.query));
  }),

  merge: validate({ body: mergePatientsBody }, async (req, res) => {
    res.json({ data: await patientsService.merge(authed(req.ctx), req.valid.body) });
  }),

  // multipart/form-data with the photo in "file".
  uploadPhoto: validate({ params: patientParams }, async (req, res) => {
    await patientPhotoService.upload(authed(req.ctx), req.valid.params.id, req.file);
    res.status(204).end();
  }),

  openPhoto: validate({ params: patientParams }, async (req, res) => {
    const photo = await patientPhotoService.open(authed(req.ctx), req.valid.params.id);
    setFileHeaders(res, { mimeType: photo.mimeType, fileName: 'photo' });
    photo.stream.pipe(res);
  }),

  search: validate({ query: searchPatientsQuery }, async (req, res) => {
    res.json(await patientsService.search(authed(req.ctx), req.valid.query));
  }),

  register: validate({ body: registerPatientBody }, async (req, res) => {
    res.status(201).json({ data: await patientsService.register(authed(req.ctx), req.valid.body) });
  }),

  get: validate({ params: patientParams }, async (req, res) => {
    res.json({ data: await patientsService.getProfile(authed(req.ctx), req.valid.params.id) });
  }),

  update: validate({ params: patientParams, body: updatePatientBody }, async (req, res) => {
    res.json({ data: await patientsService.update(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  updateMedicalHistory: validate({ params: patientParams, body: medicalHistoryBody }, async (req, res) => {
    res.json({ data: await patientsService.updateMedicalHistory(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  timeline: validate({ params: patientParams }, async (req, res) => {
    res.json(await patientsService.timeline(authed(req.ctx), req.valid.params.id));
  }),

  listVitals: validate({ params: patientParams, query: listVitalsQuery }, async (req, res) => {
    res.json(await patientsService.listVitals(authed(req.ctx), req.valid.params.id, req.valid.query));
  }),

  recordVitals: validate({ params: patientParams, body: recordVitalsBody }, async (req, res) => {
    res.status(201).json({ data: await patientsService.recordVitals(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  markVitalsEnteredInError: validate({ params: vitalsParams }, async (req, res) => {
    await patientsService.markVitalsEnteredInError(authed(req.ctx), req.valid.params.id, req.valid.params.vitalsId);
    res.status(204).end();
  }),

  listDocuments: validate({ params: patientParams }, async (req, res) => {
    res.json(await patientDocumentsService.list(authed(req.ctx), req.valid.params.id));
  }),

  // multipart/form-data: fields "kind" and "title", file "file" (parsed by multer in the route).
  uploadDocument: validate({ params: patientParams, body: uploadDocumentBody }, async (req, res) => {
    res.status(201).json({ data: await patientDocumentsService.upload(authed(req.ctx), req.valid.params.id, req.valid.body, req.file) });
  }),

  openDocument: validate({ params: documentParams, query: openFileQuery }, async (req, res) => {
    const file = await patientDocumentsService.open(authed(req.ctx), req.valid.params.id, req.valid.params.documentId);
    setFileHeaders(res, file, { download: req.valid.query.download === 'true' });
    file.stream.pipe(res);
  }),

  removeDocument: validate({ params: documentParams }, async (req, res) => {
    await patientDocumentsService.remove(authed(req.ctx), req.valid.params.id, req.valid.params.documentId);
    res.status(204).end();
  }),
  listConsents: validate({ params: patientParams }, async (req, res) => {
    res.json(await patientConsentsService.list(authed(req.ctx), req.valid.params.id));
  }),

  recordConsent: validate({ params: patientParams, body: recordConsentBody }, async (req, res) => {
    res.status(201).json({ data: await patientConsentsService.record(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  withdrawConsent: validate({ params: consentParams, body: withdrawConsentBody }, async (req, res) => {
    res.json({ data: await patientConsentsService.withdraw(authed(req.ctx), req.valid.params.id, req.valid.params.consentId, req.valid.body) });
  }),

  openConsentSignature: validate({ params: consentParams }, async (req, res) => {
    const stream = await patientConsentsService.openSignature(authed(req.ctx), req.valid.params.id, req.valid.params.consentId);
    setFileHeaders(res, { mimeType: 'image/png', fileName: 'signature' });
    stream.pipe(res);
  }),
};
