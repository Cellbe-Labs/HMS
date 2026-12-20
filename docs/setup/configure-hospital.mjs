// Configures a multispeciality hospital through the HMS API, as the Admin.
// Usage: node configure.mjs <apiBase> <adminEmail> <adminPassword> <staffTempPassword>
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const [, , BASE, EMAIL, PASSWORD, STAFF_PW] = process.argv;
let token;
const log = { ok: {}, failed: [] };
const note = (k, n = 1) => (log.ok[k] = (log.ok[k] ?? 0) + n);

async function api(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (method === 'POST') headers['Idempotency-Key'] = randomUUID();
  const res = await fetch(`${BASE}/api/v1${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${json.code}: ${json.message} ${json.details ? JSON.stringify(json.details).slice(0, 300) : ''}`);
  return json.data;
}
async function make(kind, method, path, body) {
  try {
    const d = await api(method, path, body);
    note(kind);
    return d;
  } catch (e) {
    log.failed.push(`${kind}: ${e.message}`);
    return null;
  }
}
const rs = (r) => Math.round(r * 100); // rupees -> paise

// ---------------------------------------------------------------- login
token = (await api('POST', '/auth/login', { email: EMAIL, password: PASSWORD })).accessToken;

// ---------------------------------------------------------------- hospital profile
const h = await api('GET', '/settings/hospital');
await make('hospital profile', 'PUT', '/settings/hospital', {
  name: 'Sanjeevani Multispeciality Hospital',
  legalName: 'Sanjeevani Healthcare Private Limited',
  addressLine1: 'Plot 14, Sector 21, Pratap Nagar',
  addressLine2: 'Near Sanganer Flyover, Tonk Road',
  city: 'Jaipur',
  state: 'Rajasthan',
  postalCode: '302033',
  country: 'IN',
  phone: '01414567800',
  email: 'info@sanjeevanihospital.in',
  website: 'https://sanjeevanihospital.in',
  taxNumber: '08AAKCS4821M1Z6',
  registrationNumber: 'RJ/CEA/JPR/2026/01452',
  hfrId: null,
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  sessionIdleMinutes: 15,
  version: h.version,
});

// ---------------------------------------------------------------- taxes (GST)
const tax = {};
for (const [k, name, bp] of [
  ['EXEMPT', 'GST exempt (healthcare)', 0],
  ['G5', 'GST 5%', 500],
  ['G12', 'GST 12%', 1200],
  ['G18', 'GST 18%', 1800],
]) tax[k] = (await make('taxes', 'POST', '/settings/taxes', { name, rateBasisPoints: bp }))?.id;

// ---------------------------------------------------------------- departments
const DEPTS = [
  // code, name, kind, floor, wing, opd timings, phone
  ['GMED', 'General Medicine', 'CLINICAL', 'Ground floor', 'OPD block A', 'Mon-Sat 09:00-17:00', '01414567811'],
  ['GSUR', 'General Surgery', 'CLINICAL', 'Ground floor', 'OPD block A', 'Mon-Sat 09:00-17:00', '01414567812'],
  ['CARD', 'Cardiology', 'CLINICAL', 'First floor', 'Heart centre', 'Mon-Sat 09:00-17:00', '01414567813'],
  ['CTVS', 'Cardiothoracic and Vascular Surgery', 'CLINICAL', 'First floor', 'Heart centre', 'Mon, Wed, Fri 10:00-14:00', null],
  ['NEUR', 'Neurology', 'CLINICAL', 'Second floor', 'Neuro centre', 'Mon-Sat 10:00-16:00', '01414567814'],
  ['NSUR', 'Neurosurgery', 'CLINICAL', 'Second floor', 'Neuro centre', 'Tue, Thu, Sat 10:00-14:00', null],
  ['ORTH', 'Orthopaedics', 'CLINICAL', 'Ground floor', 'OPD block B', 'Mon-Sat 09:00-17:00', '01414567815'],
  ['OBGY', 'Obstetrics and Gynaecology', 'CLINICAL', 'Third floor', 'Mother and child', 'Mon-Sat 09:00-17:00', '01414567816'],
  ['PAED', 'Paediatrics', 'CLINICAL', 'Third floor', 'Mother and child', 'Mon-Sat 09:00-17:00', '01414567817'],
  ['NEON', 'Neonatology', 'CLINICAL', 'Third floor', 'Mother and child', 'Mon-Sat 10:00-13:00', null],
  ['NEPH', 'Nephrology', 'CLINICAL', 'Second floor', 'Kidney centre', 'Mon-Sat 10:00-16:00', null],
  ['UROL', 'Urology', 'CLINICAL', 'Second floor', 'Kidney centre', 'Mon-Sat 10:00-16:00', null],
  ['GAST', 'Gastroenterology', 'CLINICAL', 'First floor', 'OPD block B', 'Mon-Sat 10:00-16:00', null],
  ['PULM', 'Pulmonology', 'CLINICAL', 'First floor', 'OPD block B', 'Mon-Sat 10:00-16:00', null],
  ['ENT', 'ENT (Otorhinolaryngology)', 'CLINICAL', 'Ground floor', 'OPD block B', 'Mon-Sat 09:00-15:00', null],
  ['OPTH', 'Ophthalmology', 'CLINICAL', 'Ground floor', 'OPD block B', 'Mon-Sat 09:00-15:00', null],
  ['DERM', 'Dermatology', 'CLINICAL', 'Ground floor', 'OPD block A', 'Mon-Sat 10:00-16:00', null],
  ['PSYC', 'Psychiatry', 'CLINICAL', 'First floor', 'OPD block A', 'Mon, Wed, Fri 10:00-15:00', null],
  ['ONCO', 'Medical Oncology', 'CLINICAL', 'Fourth floor', 'Cancer centre', 'Mon-Sat 10:00-16:00', null],
  ['ENDO', 'Endocrinology', 'CLINICAL', 'First floor', 'OPD block A', 'Tue, Thu, Sat 10:00-15:00', null],
  ['ANES', 'Anaesthesiology', 'CLINICAL', 'Fifth floor', 'OT complex', null, null],
  ['EMER', 'Emergency Medicine', 'CLINICAL', 'Ground floor', 'Emergency', '24 hours', '01414567999'],
  ['CRIT', 'Critical Care', 'CLINICAL', 'Fifth floor', 'ICU block', '24 hours', null],
  ['PHYS', 'Physiotherapy and Rehabilitation', 'CLINICAL', 'Basement', 'Rehab centre', 'Mon-Sat 08:00-18:00', null],
  ['DENT', 'Dental Surgery', 'CLINICAL', 'Ground floor', 'OPD block B', 'Mon-Sat 10:00-17:00', null],
  ['PATH', 'Pathology and Laboratory Medicine', 'DIAGNOSTIC', 'Basement', 'Diagnostics', '24 hours', '01414567820'],
  ['RADI', 'Radiology and Imaging', 'DIAGNOSTIC', 'Basement', 'Diagnostics', '24 hours', '01414567821'],
  ['PHAR', 'Pharmacy', 'SUPPORT', 'Ground floor', 'Main lobby', '24 hours', '01414567822'],
  ['BBNK', 'Blood Bank', 'SUPPORT', 'Basement', 'Diagnostics', '24 hours', null],
  ['CSSD', 'Central Sterile Services', 'SUPPORT', 'Fifth floor', 'OT complex', null, null],
  ['DIET', 'Dietetics and Kitchen', 'SUPPORT', 'Basement', 'Service block', null, null],
  ['HSKP', 'Housekeeping', 'SUPPORT', 'Basement', 'Service block', null, null],
  ['BIOM', 'Biomedical Engineering', 'SUPPORT', 'Basement', 'Service block', null, null],
  ['ADMN', 'Administration', 'ADMINISTRATIVE', 'Sixth floor', 'Admin block', null, '01414567800'],
  ['BILL', 'Billing and Accounts', 'ADMINISTRATIVE', 'Ground floor', 'Main lobby', '24 hours', '01414567830'],
  ['FRNT', 'Front Office and Reception', 'ADMINISTRATIVE', 'Ground floor', 'Main lobby', '24 hours', '01414567801'],
  ['TPA', 'Insurance and TPA Desk', 'ADMINISTRATIVE', 'Ground floor', 'Main lobby', 'Mon-Sat 09:00-19:00', '01414567831'],
  ['MRD', 'Medical Records', 'ADMINISTRATIVE', 'Basement', 'Admin block', null, null],
  ['HR', 'Human Resources', 'ADMINISTRATIVE', 'Sixth floor', 'Admin block', null, null],
  ['QUAL', 'Quality and Patient Safety', 'ADMINISTRATIVE', 'Sixth floor', 'Admin block', null, null],
];
const dept = {};
for (const [code, name, kind, floor, wing, opdTimings, phone] of DEPTS)
  dept[code] = (await make('departments', 'POST', '/settings/departments', { code, name, kind, floor, wing, opdTimings, phone }))?.id;

// ---------------------------------------------------------------- services (charge master)
// code, name, category, dept, rupees, tax, hsn/sac
// Health care services by a clinical establishment are GST exempt (SAC 9993); room rent above
// Rs 5000/day (non-ICU) carries 5% GST.
const SERVICES = [
  ['REG', 'Patient registration', 'REGISTRATION', 'FRNT', 100, 'EXEMPT', '999312'],
  ['CONS-GEN', 'Consultation (general)', 'CONSULTATION', 'GMED', 600, 'EXEMPT', '999312'],
  ['CONS-SPL', 'Consultation (specialist)', 'CONSULTATION', null, 900, 'EXEMPT', '999312'],
  ['CONS-SSP', 'Consultation (super specialist)', 'CONSULTATION', null, 1200, 'EXEMPT', '999312'],
  ['CONS-ER', 'Emergency consultation', 'CONSULTATION', 'EMER', 1000, 'EXEMPT', '999312'],
  ['VISIT-IPD', 'Doctor visit (inpatient)', 'DOCTOR_VISIT', null, 800, 'EXEMPT', '999312'],
  ['VISIT-ICU', 'Doctor visit (ICU)', 'DOCTOR_VISIT', 'CRIT', 1200, 'EXEMPT', '999312'],
  ['ROOM-GEN', 'General ward bed (per day)', 'ROOM', null, 1800, 'EXEMPT', '999311'],
  ['ROOM-SEMI', 'Semi-private room (per day)', 'ROOM', null, 3500, 'EXEMPT', '999311'],
  ['ROOM-PVT', 'Private room (per day)', 'ROOM', null, 6000, 'G5', '999311'],
  ['ROOM-DLX', 'Deluxe suite (per day)', 'ROOM', null, 9000, 'G5', '999311'],
  ['ICU-BED', 'ICU bed (per day)', 'ICU', 'CRIT', 12000, 'EXEMPT', '999311'],
  ['NICU-BED', 'NICU bed (per day)', 'ICU', 'NEON', 9000, 'EXEMPT', '999311'],
  ['VENT', 'Ventilator charges (per day)', 'EQUIPMENT', 'CRIT', 5000, 'EXEMPT', '999312'],
  ['MONITOR', 'Cardiac monitor (per day)', 'EQUIPMENT', null, 1000, 'EXEMPT', '999312'],
  ['NURS-GEN', 'Nursing care (per day)', 'NURSING', null, 800, 'EXEMPT', '999312'],
  ['NURS-ICU', 'ICU nursing care (per day)', 'NURSING', 'CRIT', 2000, 'EXEMPT', '999312'],
  ['INJ-IM', 'Injection administration (IM/IV)', 'INJECTION_IV', null, 150, 'EXEMPT', '999312'],
  ['IV-SET', 'IV cannulation and infusion set-up', 'INJECTION_IV', null, 400, 'EXEMPT', '999312'],
  ['DRESS-S', 'Dressing (small)', 'PROCEDURE', 'GSUR', 300, 'EXEMPT', '999312'],
  ['DRESS-L', 'Dressing (large)', 'PROCEDURE', 'GSUR', 700, 'EXEMPT', '999312'],
  ['SUTURE', 'Suturing (minor)', 'PROCEDURE', 'EMER', 1000, 'EXEMPT', '999312'],
  ['NEBUL', 'Nebulisation', 'PROCEDURE', null, 250, 'EXEMPT', '999312'],
  ['CATH-UR', 'Urinary catheterisation', 'PROCEDURE', null, 500, 'EXEMPT', '999312'],
  ['ECG', 'ECG (12 lead)', 'PROCEDURE', 'CARD', 300, 'EXEMPT', '999316'],
  ['ECHO', '2D Echocardiography', 'IMAGING', 'CARD', 2500, 'EXEMPT', '999316'],
  ['TMT', 'Treadmill test (TMT)', 'PROCEDURE', 'CARD', 2000, 'EXEMPT', '999316'],
  ['HOLTER', 'Holter monitoring (24 h)', 'PROCEDURE', 'CARD', 3000, 'EXEMPT', '999316'],
  ['CAG', 'Coronary angiography', 'PROCEDURE', 'CARD', 15000, 'EXEMPT', '999312'],
  ['EEG', 'EEG', 'PROCEDURE', 'NEUR', 2000, 'EXEMPT', '999316'],
  ['NCV', 'Nerve conduction study', 'PROCEDURE', 'NEUR', 3000, 'EXEMPT', '999316'],
  ['PFT', 'Pulmonary function test', 'PROCEDURE', 'PULM', 1200, 'EXEMPT', '999316'],
  ['ENDO-UGI', 'Upper GI endoscopy', 'PROCEDURE', 'GAST', 3500, 'EXEMPT', '999312'],
  ['COLONO', 'Colonoscopy', 'PROCEDURE', 'GAST', 6000, 'EXEMPT', '999312'],
  ['DIALYSIS', 'Haemodialysis session', 'PROCEDURE', 'NEPH', 2500, 'EXEMPT', '999312'],
  ['AUDIO', 'Pure tone audiometry', 'PROCEDURE', 'ENT', 500, 'EXEMPT', '999316'],
  ['REFRACT', 'Refraction and eye examination', 'PROCEDURE', 'OPTH', 300, 'EXEMPT', '999312'],
  ['XR-CHEST', 'X-ray chest PA view', 'IMAGING', 'RADI', 450, 'EXEMPT', '999316'],
  ['XR-LIMB', 'X-ray limb (2 views)', 'IMAGING', 'RADI', 600, 'EXEMPT', '999316'],
  ['XR-SPINE', 'X-ray spine (2 views)', 'IMAGING', 'RADI', 800, 'EXEMPT', '999316'],
  ['USG-ABD', 'Ultrasound whole abdomen', 'IMAGING', 'RADI', 1500, 'EXEMPT', '999316'],
  ['USG-OBS', 'Ultrasound obstetric', 'IMAGING', 'RADI', 1500, 'EXEMPT', '999316'],
  ['USG-DOP', 'Colour Doppler (one region)', 'IMAGING', 'RADI', 2500, 'EXEMPT', '999316'],
  ['CT-BRAIN', 'CT brain (plain)', 'IMAGING', 'RADI', 2800, 'EXEMPT', '999316'],
  ['CT-ABD', 'CT abdomen (contrast)', 'IMAGING', 'RADI', 6500, 'EXEMPT', '999316'],
  ['CT-CHEST', 'HRCT chest', 'IMAGING', 'RADI', 4500, 'EXEMPT', '999316'],
  ['MRI-BRAIN', 'MRI brain', 'IMAGING', 'RADI', 7500, 'EXEMPT', '999316'],
  ['MRI-SPINE', 'MRI spine (one region)', 'IMAGING', 'RADI', 7500, 'EXEMPT', '999316'],
  ['MRI-KNEE', 'MRI knee', 'IMAGING', 'RADI', 7000, 'EXEMPT', '999316'],
  ['MAMMO', 'Mammography (bilateral)', 'IMAGING', 'RADI', 2500, 'EXEMPT', '999316'],
  ['OT-MINOR', 'OT charges (minor, per hour)', 'OT', 'ANES', 5000, 'EXEMPT', '999312'],
  ['OT-MAJOR', 'OT charges (major, per hour)', 'OT', 'ANES', 12000, 'EXEMPT', '999312'],
  ['SURG-MINOR', 'Surgeon fee (minor surgery)', 'SURGEON_FEE', 'GSUR', 10000, 'EXEMPT', '999312'],
  ['SURG-MAJOR', 'Surgeon fee (major surgery)', 'SURGEON_FEE', 'GSUR', 35000, 'EXEMPT', '999312'],
  ['ANES-LA', 'Anaesthesia (local / monitored care)', 'ANAESTHESIA', 'ANES', 3000, 'EXEMPT', '999312'],
  ['ANES-SA', 'Anaesthesia (spinal / regional)', 'ANAESTHESIA', 'ANES', 8000, 'EXEMPT', '999312'],
  ['ANES-GA', 'Anaesthesia (general)', 'ANAESTHESIA', 'ANES', 12000, 'EXEMPT', '999312'],
  ['BLOOD-PRBC', 'Packed red cells (per unit)', 'BLOOD', 'BBNK', 1550, 'EXEMPT', '999312'],
  ['BLOOD-FFP', 'Fresh frozen plasma (per unit)', 'BLOOD', 'BBNK', 400, 'EXEMPT', '999312'],
  ['BLOOD-PLT', 'Platelet concentrate (per unit)', 'BLOOD', 'BBNK', 400, 'EXEMPT', '999312'],
  ['XMATCH', 'Blood grouping and cross-match', 'BLOOD', 'BBNK', 500, 'EXEMPT', '999312'],
  ['DIET-GEN', 'Patient diet (per day)', 'DIET', 'DIET', 400, 'EXEMPT', '999312'],
  ['DIET-THER', 'Therapeutic diet (per day)', 'DIET', 'DIET', 600, 'EXEMPT', '999312'],
  ['PHYSIO', 'Physiotherapy session', 'PHYSIOTHERAPY', 'PHYS', 500, 'EXEMPT', '999312'],
  ['AMB-BLS', 'Ambulance BLS (within city)', 'AMBULANCE', 'EMER', 1500, 'EXEMPT', '999312'],
  ['AMB-ALS', 'Ambulance ALS with paramedic (within city)', 'AMBULANCE', 'EMER', 3500, 'EXEMPT', '999312'],
  ['MED-CERT', 'Medical certificate', 'MISC', 'MRD', 200, 'G18', '998599'],
  ['MRD-COPY', 'Medical records copy', 'MISC', 'MRD', 300, 'G18', '998599'],
  ['ATT-PASS', 'Attendant pass (replacement)', 'OTHER', 'FRNT', 100, 'G18', '998599'],
];
const svc = {};
for (const [code, name, category, d, rupees, t, hsnSac] of SERVICES)
  svc[code] = (await make('services', 'POST', '/settings/services', { code, name, category, departmentId: d ? dept[d] : null, priceMinor: rs(rupees), taxId: tax[t] ?? null, hsnSac }))?.id;

// ---------------------------------------------------------------- lab tests (each is a LAB_TEST service + test)
const P = (name, unit, lo, hi, dec = 1, clo = null, chi = null, ranges = []) => ({ name, unit, decimalPlaces: dec, defaultNormalLow: lo, defaultNormalHigh: hi, defaultCriticalLow: clo, defaultCriticalHigh: chi, ranges });
const LAB = [
  ['LAB-CBC', 'Complete blood count (CBC)', 350, 'BLOOD', 4, [
    P('Haemoglobin', 'g/dL', 12, 17, 1, 7, 20, [
      { gender: 'MALE', minAgeMonths: 216, maxAgeMonths: 2400, normalLow: 13, normalHigh: 17, criticalLow: 7, criticalHigh: 20 },
      { gender: 'FEMALE', minAgeMonths: 216, maxAgeMonths: 2400, normalLow: 12, normalHigh: 15.5, criticalLow: 7, criticalHigh: 20 },
    ]),
    P('Total leucocyte count', '/cumm', 4000, 11000, 0, 2000, 30000),
    P('Neutrophils', '%', 40, 75, 0), P('Lymphocytes', '%', 20, 45, 0),
    P('Platelet count', 'lakh/cumm', 1.5, 4.5, 2, 0.2, 10),
    P('RBC count', 'million/cumm', 4.0, 5.9, 2), P('Haematocrit (PCV)', '%', 36, 50, 1),
  ]],
  ['LAB-ESR', 'ESR', 150, 'BLOOD', 2, [P('ESR', 'mm/1st hr', 0, 20, 0)]],
  ['LAB-FBS', 'Blood sugar fasting', 100, 'PLASMA', 2, [P('Glucose fasting', 'mg/dL', 70, 100, 0, 40, 400)]],
  ['LAB-PPBS', 'Blood sugar post-prandial', 100, 'PLASMA', 2, [P('Glucose PP', 'mg/dL', 70, 140, 0, 40, 400)]],
  ['LAB-RBS', 'Blood sugar random', 100, 'PLASMA', 1, [P('Glucose random', 'mg/dL', 70, 140, 0, 40, 450)]],
  ['LAB-HBA1C', 'HbA1c', 550, 'BLOOD', 6, [P('HbA1c', '%', 4, 5.6, 1)]],
  ['LAB-LFT', 'Liver function test (LFT)', 700, 'SERUM', 6, [
    P('Bilirubin total', 'mg/dL', 0.2, 1.2, 2, null, 15), P('Bilirubin direct', 'mg/dL', 0, 0.3, 2),
    P('SGOT (AST)', 'U/L', 5, 40, 0), P('SGPT (ALT)', 'U/L', 7, 56, 0), P('Alkaline phosphatase', 'U/L', 44, 147, 0),
    P('Total protein', 'g/dL', 6, 8.3, 1), P('Albumin', 'g/dL', 3.5, 5, 1),
  ]],
  ['LAB-KFT', 'Kidney function test (KFT)', 650, 'SERUM', 6, [
    P('Blood urea', 'mg/dL', 15, 40, 0, null, 200), P('Serum creatinine', 'mg/dL', 0.6, 1.3, 2, null, 7),
    P('Uric acid', 'mg/dL', 3.5, 7.2, 1), P('Sodium', 'mmol/L', 135, 145, 0, 120, 160), P('Potassium', 'mmol/L', 3.5, 5.1, 1, 2.8, 6.2),
  ]],
  ['LAB-LIPID', 'Lipid profile', 600, 'SERUM', 6, [
    P('Total cholesterol', 'mg/dL', 0, 200, 0), P('Triglycerides', 'mg/dL', 0, 150, 0), P('HDL cholesterol', 'mg/dL', 40, 60, 0),
    P('LDL cholesterol', 'mg/dL', 0, 100, 0), P('VLDL cholesterol', 'mg/dL', 5, 40, 0),
  ]],
  ['LAB-TFT', 'Thyroid profile (T3, T4, TSH)', 650, 'SERUM', 12, [
    P('T3', 'ng/mL', 0.8, 2.0, 2), P('T4', 'µg/dL', 5.1, 14.1, 1), P('TSH', 'µIU/mL', 0.4, 4.5, 2),
  ]],
  ['LAB-ELEC', 'Serum electrolytes', 450, 'SERUM', 3, [
    P('Sodium', 'mmol/L', 135, 145, 0, 120, 160), P('Potassium', 'mmol/L', 3.5, 5.1, 1, 2.8, 6.2), P('Chloride', 'mmol/L', 98, 107, 0),
  ]],
  ['LAB-CRP', 'C-reactive protein (CRP)', 500, 'SERUM', 4, [P('CRP', 'mg/L', 0, 6, 1)]],
  ['LAB-URINE', 'Urine routine and microscopy', 200, 'URINE', 2, [
    P('pH', null, 4.5, 8, 1), P('Specific gravity', null, 1.005, 1.03, 3), P('Pus cells', '/hpf', 0, 5, 0), P('RBCs', '/hpf', 0, 2, 0),
  ]],
  ['LAB-PTINR', 'Prothrombin time with INR', 400, 'PLASMA', 3, [P('Prothrombin time', 'seconds', 11, 13.5, 1), P('INR', null, 0.8, 1.2, 2, null, 5)]],
  ['LAB-DENGUE', 'Dengue NS1 antigen', 700, 'SERUM', 4, []],
  ['LAB-WIDAL', 'Widal test', 250, 'SERUM', 4, []],
  ['LAB-BGRP', 'Blood group and Rh type', 150, 'BLOOD', 1, []],
  ['LAB-CULT', 'Urine culture and sensitivity', 900, 'URINE', 72, []],
  ['LAB-TROP', 'Troponin I', 1200, 'SERUM', 1, [P('Troponin I', 'ng/mL', 0, 0.04, 3, null, 0.4)]],
  ['LAB-VITD', 'Vitamin D (25-OH)', 1400, 'SERUM', 24, [P('25-OH Vitamin D', 'ng/mL', 30, 100, 1)]],
  ['LAB-B12', 'Vitamin B12', 1000, 'SERUM', 24, [P('Vitamin B12', 'pg/mL', 200, 900, 0)]],
];
const lab = {};
for (const [code, name, rupees, sampleType, tat, parameters] of LAB) {
  const s = await make('lab services', 'POST', '/settings/services', { code, name, category: 'LAB_TEST', departmentId: dept.PATH, priceMinor: rs(rupees), taxId: tax.EXEMPT, hsnSac: '999316' });
  if (!s) continue;
  svc[code] = s.id;
  lab[code] = (await make('lab tests', 'POST', '/lab/tests', { serviceId: s.id, sampleType, turnaroundHours: tat, parameters: parameters.map((p, i) => ({ ...p, position: i })) }))?.id;
}
for (const [code, name, rupees, tests, description] of [
  ['PKG-MHC', 'Master health check-up', 3500, ['LAB-CBC', 'LAB-FBS', 'LAB-HBA1C', 'LAB-LFT', 'LAB-KFT', 'LAB-LIPID', 'LAB-TFT', 'LAB-URINE', 'LAB-VITD', 'LAB-B12'], 'Full body screening, 12 hours fasting'],
  ['PKG-DIAB', 'Diabetes care panel', 1200, ['LAB-FBS', 'LAB-PPBS', 'LAB-HBA1C', 'LAB-KFT', 'LAB-URINE'], 'For known diabetics, every 3 months'],
  ['PKG-CARD', 'Cardiac risk panel', 1500, ['LAB-LIPID', 'LAB-CRP', 'LAB-FBS', 'LAB-KFT'], 'Cardiac risk screening'],
  ['PKG-FEVER', 'Fever panel', 1100, ['LAB-CBC', 'LAB-DENGUE', 'LAB-WIDAL', 'LAB-URINE', 'LAB-CRP'], 'Acute fever work-up'],
  ['PKG-PREOP', 'Pre-operative panel', 1300, ['LAB-CBC', 'LAB-RBS', 'LAB-KFT', 'LAB-PTINR', 'LAB-BGRP', 'LAB-ELEC'], 'Before planned surgery'],
]) {
  const s = await make('lab package services', 'POST', '/settings/services', { code, name, category: 'LAB_TEST', departmentId: dept.PATH, priceMinor: rs(rupees), taxId: tax.EXEMPT, hsnSac: '999316' });
  if (!s) continue;
  svc[code] = s.id;
  await make('lab packages', 'POST', '/lab/packages', { serviceId: s.id, description, testIds: tests.map((t) => lab[t]).filter(Boolean) });
}

// ---------------------------------------------------------------- wards, rooms, beds, bed tariffs
const WARDS = [
  // code, name, floor, gender, description, rooms: [code, name, roomType, bedType, beds]
  ['GWM', 'General Ward (Male)', 'Second floor', 'MALE', 'Medical and surgical male patients', [['GWM-A', 'Bay A', 'Open ward', 'GENERAL', 8], ['GWM-B', 'Bay B', 'Open ward', 'GENERAL', 8]]],
  ['GWF', 'General Ward (Female)', 'Second floor', 'FEMALE', 'Medical and surgical female patients', [['GWF-A', 'Bay A', 'Open ward', 'GENERAL', 8], ['GWF-B', 'Bay B', 'Open ward', 'GENERAL', 8]]],
  ['SPW', 'Semi-Private Ward', 'Third floor', null, 'Twin-sharing rooms', [['SP301', 'Room 301', 'Twin sharing', 'SEMI_PRIVATE', 2], ['SP302', 'Room 302', 'Twin sharing', 'SEMI_PRIVATE', 2], ['SP303', 'Room 303', 'Twin sharing', 'SEMI_PRIVATE', 2], ['SP304', 'Room 304', 'Twin sharing', 'SEMI_PRIVATE', 2]]],
  ['PVT', 'Private Ward', 'Fourth floor', null, 'Single rooms with attendant couch', [['P401', 'Room 401', 'Single', 'PRIVATE', 1], ['P402', 'Room 402', 'Single', 'PRIVATE', 1], ['P403', 'Room 403', 'Single', 'PRIVATE', 1], ['P404', 'Room 404', 'Single', 'PRIVATE', 1], ['P405', 'Room 405', 'Deluxe suite', 'PRIVATE', 1], ['P406', 'Room 406', 'Deluxe suite', 'PRIVATE', 1]]],
  ['MAT', 'Maternity Ward', 'Third floor', 'FEMALE', 'Antenatal and postnatal mothers', [['MAT-A', 'Bay A', 'Open ward', 'GENERAL', 6], ['MAT-P1', 'Room 310', 'Single', 'PRIVATE', 1], ['MAT-P2', 'Room 311', 'Single', 'PRIVATE', 1]]],
  ['PAEDW', 'Paediatric Ward', 'Third floor', null, 'Children up to 14 years', [['PAED-A', 'Bay A', 'Open ward', 'GENERAL', 6]]],
  ['MICU', 'Medical ICU', 'Fifth floor', null, 'Medical intensive care', [['MICU-1', 'MICU', 'ICU', 'ICU', 8]]],
  ['SICU', 'Surgical ICU', 'Fifth floor', null, 'Post-operative intensive care', [['SICU-1', 'SICU', 'ICU', 'ICU', 6]]],
  ['CCU', 'Cardiac Care Unit', 'First floor', null, 'Coronary and cardiac intensive care', [['CCU-1', 'CCU', 'ICU', 'ICU', 6]]],
  ['NICU', 'Neonatal ICU', 'Third floor', null, 'Newborn intensive care (warmers and incubators)', [['NICU-1', 'NICU', 'ICU', 'ICU', 8]]],
  ['ERW', 'Emergency Observation', 'Ground floor', null, 'Short-stay observation beds', [['ER-OBS', 'Observation bay', 'Open ward', 'GENERAL', 8]]],
  ['DAYC', 'Day Care and Dialysis', 'Second floor', null, 'Day care procedures and dialysis', [['DC-A', 'Day care bay', 'Day care', 'GENERAL', 6], ['DIAL', 'Dialysis unit', 'Dialysis', 'GENERAL', 6]]],
];
let bedCount = 0;
for (const [code, name, floor, gender, description, rooms] of WARDS) {
  const w = await make('wards', 'POST', '/beds/wards', { code, name, floor, gender, description });
  if (!w) continue;
  for (const [rcode, rname, roomType, bedType, n] of rooms) {
    const r = await make('rooms', 'POST', '/beds/rooms', { wardId: w.id, code: rcode, name: rname, roomType });
    if (!r) continue;
    for (let i = 1; i <= n; i++) {
      const b = await make('beds', 'POST', '/beds/beds', { roomId: r.id, code: n === 1 ? rcode : `${rcode}-${String(i).padStart(2, '0')}`, bedType, notes: null });
      if (b) bedCount++;
    }
  }
}
for (const [bedType, rupees, taxPercent] of [['GENERAL', 1800, 0], ['SEMI_PRIVATE', 3500, 0], ['PRIVATE', 6000, 5], ['ICU', 12000, 0]])
  await make('bed tariffs', 'POST', '/beds/tariffs', { bedType, dailyRateMinor: rs(rupees), taxPercent, effectiveFrom: '2026-12-01' });

// ---------------------------------------------------------------- roles
const roles = Object.fromEntries((await api('GET', '/roles')).map((r) => [r.key, r.id]));

// ---------------------------------------------------------------- staff, fees, OPD schedules, accounts
// name, type, code, designation, dept, specialty, qualifications, reg no, phone, email, fees [new, follow-up], schedule, account role
const MON_SAT = [1, 2, 3, 4, 5, 6];
const sched = (days, start, end, slot, room) => days.map((d) => ({ dayOfWeek: d, startTime: start, endTime: end, slotMinutes: slot, room }));
const STAFF = [
  ['Dr. Rajesh Sharma', 'DOCTOR', 'DOC001', 'Senior Consultant', 'GMED', 'Internal Medicine', 'MBBS, MD (Medicine)', 'RMC-24587', '9829011001', 'rajesh.sharma@sanjeevanihospital.in', [800, 400], sched(MON_SAT, '09:00', '14:00', 15, 'OPD-101'), 'doctor'],
  ['Dr. Anita Mehta', 'DOCTOR', 'DOC002', 'Consultant', 'GMED', 'Internal Medicine', 'MBBS, DNB (Medicine)', 'RMC-31244', '9829011002', 'anita.mehta@sanjeevanihospital.in', [700, 350], sched(MON_SAT, '14:00', '19:00', 15, 'OPD-102'), null],
  ['Dr. Vikram Singh Rathore', 'DOCTOR', 'DOC003', 'Senior Consultant', 'CARD', 'Interventional Cardiology', 'MBBS, MD, DM (Cardiology)', 'RMC-18920', '9829011003', 'vikram.rathore@sanjeevanihospital.in', [1200, 600], sched(MON_SAT, '10:00', '14:00', 15, 'HC-201'), null],
  ['Dr. Sunil Agarwal', 'DOCTOR', 'DOC004', 'Consultant', 'CTVS', 'Cardiothoracic Surgery', 'MBBS, MS, MCh (CTVS)', 'RMC-20311', '9829011004', 'sunil.agarwal@sanjeevanihospital.in', [1500, 750], sched([1, 3, 5], '10:00', '14:00', 20, 'HC-202'), null],
  ['Dr. Pooja Jain', 'DOCTOR', 'DOC005', 'Consultant', 'NEUR', 'Neurology', 'MBBS, MD, DM (Neurology)', 'RMC-27765', '9829011005', 'pooja.jain@sanjeevanihospital.in', [1200, 600], sched(MON_SAT, '10:00', '16:00', 20, 'NC-301'), null],
  ['Dr. Arvind Choudhary', 'DOCTOR', 'DOC006', 'Consultant', 'NSUR', 'Neurosurgery', 'MBBS, MS, MCh (Neurosurgery)', 'RMC-22190', '9829011006', 'arvind.choudhary@sanjeevanihospital.in', [1500, 750], sched([2, 4, 6], '10:00', '14:00', 20, 'NC-302'), null],
  ['Dr. Manish Gupta', 'DOCTOR', 'DOC007', 'Senior Consultant', 'ORTH', 'Joint Replacement and Trauma', 'MBBS, MS (Ortho)', 'RMC-19876', '9829011007', 'manish.gupta@sanjeevanihospital.in', [1000, 500], sched(MON_SAT, '09:00', '15:00', 15, 'OPD-110'), null],
  ['Dr. Kavita Saxena', 'DOCTOR', 'DOC008', 'Senior Consultant', 'OBGY', 'Obstetrics and Gynaecology', 'MBBS, MS (OBG)', 'RMC-21543', '9829011008', 'kavita.saxena@sanjeevanihospital.in', [1000, 500], sched(MON_SAT, '09:00', '14:00', 15, 'MC-301'), null],
  ['Dr. Neha Bansal', 'DOCTOR', 'DOC009', 'Consultant', 'PAED', 'Paediatrics', 'MBBS, MD (Paediatrics)', 'RMC-29871', '9829011009', 'neha.bansal@sanjeevanihospital.in', [800, 400], sched(MON_SAT, '10:00', '16:00', 15, 'MC-305'), null],
  ['Dr. Rohit Khandelwal', 'DOCTOR', 'DOC010', 'Consultant', 'NEPH', 'Nephrology', 'MBBS, MD, DM (Nephrology)', 'RMC-25512', '9829011010', 'rohit.khandelwal@sanjeevanihospital.in', [1200, 600], sched(MON_SAT, '11:00', '15:00', 20, 'KC-210'), null],
  ['Dr. Sameer Verma', 'DOCTOR', 'DOC011', 'Consultant', 'UROL', 'Urology', 'MBBS, MS, MCh (Urology)', 'RMC-26034', '9829011011', 'sameer.verma@sanjeevanihospital.in', [1200, 600], sched(MON_SAT, '10:00', '14:00', 20, 'KC-211'), null],
  ['Dr. Deepak Mathur', 'DOCTOR', 'DOC012', 'Consultant', 'GAST', 'Gastroenterology', 'MBBS, MD, DM (Gastro)', 'RMC-23987', '9829011012', 'deepak.mathur@sanjeevanihospital.in', [1200, 600], sched(MON_SAT, '10:00', '14:00', 20, 'OPD-120'), null],
  ['Dr. Ritu Malhotra', 'DOCTOR', 'DOC013', 'Consultant', 'PULM', 'Pulmonology', 'MBBS, MD (Respiratory Medicine)', 'RMC-28456', '9829011013', 'ritu.malhotra@sanjeevanihospital.in', [1000, 500], sched(MON_SAT, '10:00', '15:00', 15, 'OPD-121'), null],
  ['Dr. Amit Joshi', 'DOCTOR', 'DOC014', 'Consultant', 'GSUR', 'General and Laparoscopic Surgery', 'MBBS, MS (Surgery), FMAS', 'RMC-24009', '9829011014', 'amit.joshi@sanjeevanihospital.in', [900, 450], sched(MON_SAT, '09:00', '14:00', 15, 'OPD-105'), null],
  ['Dr. Sneha Kapoor', 'DOCTOR', 'DOC015', 'Consultant', 'ENT', 'ENT', 'MBBS, MS (ENT)', 'RMC-30122', '9829011015', 'sneha.kapoor@sanjeevanihospital.in', [800, 400], sched(MON_SAT, '09:00', '14:00', 15, 'OPD-130'), null],
  ['Dr. Harish Purohit', 'DOCTOR', 'DOC016', 'Consultant', 'OPTH', 'Ophthalmology', 'MBBS, MS (Ophthalmology)', 'RMC-27201', '9829011016', 'harish.purohit@sanjeevanihospital.in', [700, 350], sched(MON_SAT, '09:00', '14:00', 10, 'OPD-131'), null],
  ['Dr. Priya Sethi', 'DOCTOR', 'DOC017', 'Consultant', 'DERM', 'Dermatology', 'MBBS, MD (Dermatology)', 'RMC-31876', '9829011017', 'priya.sethi@sanjeevanihospital.in', [800, 400], sched(MON_SAT, '11:00', '16:00', 15, 'OPD-108'), null],
  ['Dr. Alok Tiwari', 'DOCTOR', 'DOC018', 'Consultant', 'ONCO', 'Medical Oncology', 'MBBS, MD, DM (Oncology)', 'RMC-22678', '9829011018', 'alok.tiwari@sanjeevanihospital.in', [1500, 750], sched(MON_SAT, '10:00', '15:00', 20, 'CC-401'), null],
  ['Dr. Meenakshi Rao', 'DOCTOR', 'DOC019', 'Consultant', 'ENDO', 'Endocrinology', 'MBBS, MD, DM (Endocrinology)', 'RMC-29034', '9829011019', 'meenakshi.rao@sanjeevanihospital.in', [1200, 600], sched([2, 4, 6], '10:00', '15:00', 20, 'OPD-115'), null],
  ['Dr. Kunal Bhatt', 'DOCTOR', 'DOC020', 'Consultant', 'PSYC', 'Psychiatry', 'MBBS, MD (Psychiatry)', 'RMC-30567', '9829011020', 'kunal.bhatt@sanjeevanihospital.in', [1000, 600], sched([1, 3, 5], '10:00', '15:00', 30, 'OPD-116'), null],
  ['Dr. Sanjay Yadav', 'DOCTOR', 'DOC021', 'Head of Department', 'ANES', 'Anaesthesiology', 'MBBS, MD (Anaesthesia)', 'RMC-20987', '9829011021', 'sanjay.yadav@sanjeevanihospital.in', null, null, null],
  ['Dr. Farhan Qureshi', 'DOCTOR', 'DOC022', 'Consultant', 'CRIT', 'Critical Care', 'MBBS, MD, IDCCM', 'RMC-28812', '9829011022', 'farhan.qureshi@sanjeevanihospital.in', null, null, null],
  ['Dr. Lokesh Meena', 'DOCTOR', 'DOC023', 'Emergency Physician', 'EMER', 'Emergency Medicine', 'MBBS, MEM', 'RMC-32145', '9829011023', 'lokesh.meena@sanjeevanihospital.in', [1000, 500], null, null],
  ['Dr. Shalini Arora', 'DOCTOR', 'DOC024', 'Consultant', 'RADI', 'Radiology', 'MBBS, MD (Radiodiagnosis)', 'RMC-26655', '9829011024', 'shalini.arora@sanjeevanihospital.in', null, null, null],
  ['Dr. Naveen Kumar', 'DOCTOR', 'DOC025', 'Consultant', 'PATH', 'Pathology', 'MBBS, MD (Pathology)', 'RMC-25890', '9829011025', 'naveen.kumar@sanjeevanihospital.in', null, null, null],
  ['Dr. Gaurav Sharma', 'DOCTOR', 'DOC026', 'Consultant', 'DENT', 'Oral and Maxillofacial Surgery', 'BDS, MDS', 'RDC-A-4521', '9829011026', 'gaurav.sharma@sanjeevanihospital.in', [500, 300], sched(MON_SAT, '10:00', '17:00', 20, 'OPD-140'), null],
  ['Sister Mary Joseph', 'NURSE', 'NUR001', 'Nursing Superintendent', 'ADMN', null, 'MSc Nursing', 'RNC-112233', '9829012001', 'mary.joseph@sanjeevanihospital.in', null, null, 'nurse'],
  ['Sunita Kumari', 'NURSE', 'NUR002', 'Ward In-charge', 'GMED', null, 'BSc Nursing', 'RNC-114455', '9829012002', 'sunita.kumari@sanjeevanihospital.in', null, null, null],
  ['Reena Thomas', 'NURSE', 'NUR003', 'ICU Staff Nurse', 'CRIT', null, 'BSc Nursing', 'RNC-115566', '9829012003', 'reena.thomas@sanjeevanihospital.in', null, null, null],
  ['Pinky Saini', 'NURSE', 'NUR004', 'Staff Nurse', 'OBGY', null, 'GNM', 'RNC-116677', '9829012004', 'pinky.saini@sanjeevanihospital.in', null, null, null],
  ['Rakesh Bairwa', 'NURSE', 'NUR005', 'OT Nurse', 'ANES', null, 'BSc Nursing', 'RNC-117788', '9829012005', 'rakesh.bairwa@sanjeevanihospital.in', null, null, null],
  ['Mohit Saxena', 'PHARMACIST', 'PHA001', 'Chief Pharmacist', 'PHAR', null, 'B.Pharm', 'RPC-55231', '9829013001', 'mohit.saxena@sanjeevanihospital.in', null, null, 'pharmacist'],
  ['Ankit Soni', 'TECHNICIAN', 'TEC001', 'Senior Lab Technician', 'PATH', null, 'DMLT', null, '9829014001', 'ankit.soni@sanjeevanihospital.in', null, null, 'lab'],
  ['Ravi Prajapat', 'TECHNICIAN', 'TEC002', 'Radiographer', 'RADI', null, 'B.Sc Radiology', null, '9829014002', 'ravi.prajapat@sanjeevanihospital.in', null, null, null],
  ['Pankaj Kumawat', 'TECHNICIAN', 'TEC003', 'Dialysis Technician', 'NEPH', null, 'Diploma in Dialysis Technology', null, '9829014003', 'pankaj.kumawat@sanjeevanihospital.in', null, null, null],
  ['Priyanka Sharma', 'ADMINISTRATIVE', 'ADM001', 'Front Office Executive', 'FRNT', null, 'BBA', null, '9829015001', 'priyanka.sharma@sanjeevanihospital.in', null, null, 'front_desk'],
  ['Rahul Agarwal', 'ADMINISTRATIVE', 'ADM002', 'Billing Executive', 'BILL', null, 'B.Com', null, '9829015002', 'rahul.agarwal@sanjeevanihospital.in', null, null, 'billing'],
  ['Kamal Jain', 'ADMINISTRATIVE', 'ADM003', 'Accounts Manager', 'BILL', null, 'CA Inter, M.Com', null, '9829015003', 'kamal.jain@sanjeevanihospital.in', null, null, 'accountant'],
  ['Shweta Goyal', 'ADMINISTRATIVE', 'ADM004', 'TPA Coordinator', 'TPA', null, 'MBA (Hospital Administration)', null, '9829015004', 'shweta.goyal@sanjeevanihospital.in', null, null, 'insurance_desk'],
  ['Nitin Bhardwaj', 'ADMINISTRATIVE', 'ADM005', 'Medical Superintendent', 'ADMN', null, 'MBBS, MHA', null, '9829015005', 'nitin.bhardwaj@sanjeevanihospital.in', null, null, 'hospital_admin'],
  ['Divya Rathi', 'ADMINISTRATIVE', 'ADM006', 'HR Manager', 'HR', null, 'MBA (HR)', null, '9829015006', 'divya.rathi@sanjeevanihospital.in', null, null, 'hr'],
  ['Komal Mittal', 'OTHER', 'OTH001', 'Chief Dietitian', 'DIET', null, 'MSc Food and Nutrition', null, '9829016001', 'komal.mittal@sanjeevanihospital.in', null, null, 'dietitian'],
  ['Ramesh Gurjar', 'OTHER', 'OTH002', 'Store In-charge', 'ADMN', null, 'B.Com', null, '9829016002', 'ramesh.gurjar@sanjeevanihospital.in', null, null, 'store'],
  ['Suresh Kumar', 'OTHER', 'OTH003', 'Ambulance Driver', 'EMER', null, null, null, '9829016003', null, null, null, null],
  ['Mahesh Meena', 'OTHER', 'OTH004', 'Ambulance Driver', 'EMER', null, null, null, '9829016004', null, null, null, null],
  ['Vijay Paramedic Singh', 'OTHER', 'OTH005', 'Paramedic (EMT)', 'EMER', null, 'Diploma EMT', null, '9829016005', null, null, null, null],
];
const staff = {};
const accounts = [];
for (const [fullName, staffType, staffCode, designation, d, specialty, qualifications, registrationNumber, phone, email, fees, schedule, role] of STAFF) {
  const s = await make('staff', 'POST', '/staff', { fullName, staffType, staffCode, designation, departmentId: dept[d] ?? null, specialty, qualifications, registrationNumber, phone, email, joinedOn: '2026-12-01' });
  if (!s) continue;
  staff[staffCode] = s.id;
  if (fees) {
    const cur = await api('GET', `/staff/${s.id}`);
    await make('doctor fees', 'PUT', `/staff/${s.id}/fees`, { fees: [{ visitType: 'NEW', feeMinor: rs(fees[0]) }, { visitType: 'FOLLOW_UP', feeMinor: rs(fees[1]) }], version: cur.version });
  }
  if (schedule) {
    const cur = await api('GET', `/staff/${s.id}`);
    await make('OPD schedules', 'PUT', `/staff/${s.id}/schedule`, { sessions: schedule, version: cur.version });
  }
  if (role && email && roles[role]) {
    const a = await make('login accounts', 'POST', `/staff/${s.id}/account`, { email, roleIds: [roles[role]], temporaryPassword: STAFF_PW });
    if (a) accounts.push({ name: fullName, email, role });
  }
}

// ---------------------------------------------------------------- billing: corporates, tariffs, packages
const corp = {};
for (const [code, name, contactName, phone, email, gstin, address, creditDays, limit] of [
  ['RSMML', 'Rajasthan State Mines and Minerals Ltd', 'HR Welfare Officer', '01412227001', 'welfare@rsmml.example.in', '08AAACR1234B1Z5', 'Udaipur, Rajasthan', 45, 2000000],
  ['JMRC', 'Jaipur Metro Rail Corporation', 'Medical Cell', '01412385001', 'medical@jmrc.example.in', '08AABCJ5678C1Z2', 'Jaipur, Rajasthan', 30, 1000000],
  ['INFYJ', 'Infosys Ltd (Jaipur DC)', 'Employee Benefits', '01414101001', 'benefits.jaipur@infosys.example.in', '08AAACI4798L1Z3', 'Mahindra World City, Jaipur', 30, 1500000],
]) corp[code] = (await make('corporates', 'POST', '/billing/corporates', { code, name, contactName, phone, email, gstin, address, creditDays, creditLimitMinor: rs(limit), isActive: true }))?.id;
for (const t of [
  { code: 'GEN', name: 'General (self-pay)', payerKind: 'SELF', categories: ['GENERAL', 'VIP'], payerShareBasisPoints: 0, note: 'Standard hospital rates' },
  { code: 'STAFF', name: 'Hospital staff', payerKind: 'SELF', categories: ['STAFF'], payerShareBasisPoints: 0, note: 'Staff and dependants' },
  { code: 'CGHS', name: 'CGHS rates', payerKind: 'SCHEME', categories: ['CGHS'], payerShareBasisPoints: 10000, note: 'Central Government Health Scheme, Jaipur city rates' },
  { code: 'ECHS', name: 'ECHS rates', payerKind: 'SCHEME', categories: ['ECHS'], payerShareBasisPoints: 10000, note: 'Ex-servicemen Contributory Health Scheme' },
  { code: 'PMJAY', name: 'PM-JAY / MAA Yojana', payerKind: 'SCHEME', categories: ['PMJAY'], payerShareBasisPoints: 10000, note: 'Ayushman Bharat - Mukhyamantri Ayushman Arogya Yojana packages' },
  { code: 'INS', name: 'Insurance / TPA', payerKind: 'INSURANCE', categories: [], payerShareBasisPoints: 10000, note: 'Cashless insurance patients' },
  ...Object.entries(corp).filter(([, id]) => id).map(([code, id]) => ({ code: `CORP-${code}`, name: `Corporate - ${code}`, payerKind: 'CORPORATE', categories: ['CORPORATE'], corporateId: id, payerShareBasisPoints: 10000, note: 'Company pays in full' })),
]) await make('tariffs', 'POST', '/billing/tariffs', { isActive: true, ...t });
const pkgSvc = (pairs) => pairs.filter(([c]) => svc[c]).map(([c, q]) => ({ serviceId: svc[c], quantity: q }));
for (const [code, name, rupees, days, exclusions, services] of [
  ['PKG-NVD', 'Normal delivery package', 35000, 30, 'NICU stay, blood products, high-risk complications', [['ROOM-SEMI', 2], ['NURS-GEN', 2], ['DIET-GEN', 2], ['LAB-CBC', 1], ['LAB-BGRP', 1]]],
  ['PKG-LSCS', 'Caesarean section (LSCS) package', 65000, 30, 'NICU stay, blood products, extra days beyond 4', [['ROOM-SEMI', 4], ['NURS-GEN', 4], ['OT-MAJOR', 1], ['ANES-SA', 1], ['SURG-MAJOR', 1], ['DIET-GEN', 4], ['PKG-PREOP', 1]]],
  ['PKG-CAT', 'Cataract surgery (phaco + IOL) package', 28000, 30, 'Premium lens upgrade', [['OT-MINOR', 1], ['ANES-LA', 1], ['SURG-MINOR', 1]]],
  ['PKG-LAPCH', 'Laparoscopic cholecystectomy package', 75000, 30, 'ICU stay, histopathology', [['ROOM-SEMI', 3], ['NURS-GEN', 3], ['OT-MAJOR', 2], ['ANES-GA', 1], ['SURG-MAJOR', 1], ['PKG-PREOP', 1]]],
  ['PKG-TKR', 'Total knee replacement (one knee) package', 220000, 30, 'Implant upgrade, ICU stay, physiotherapy after discharge', [['ROOM-PVT', 5], ['NURS-GEN', 5], ['OT-MAJOR', 3], ['ANES-SA', 1], ['SURG-MAJOR', 1], ['PHYSIO', 5], ['PKG-PREOP', 1]]],
  ['PKG-CAG', 'Coronary angiography day-care package', 18000, 30, 'Angioplasty, stents', [['CAG', 1], ['MONITOR', 1], ['LAB-KFT', 1], ['ECG', 1]]],
  ['PKG-APPX', 'Laparoscopic appendectomy package', 60000, 30, 'ICU stay', [['ROOM-SEMI', 2], ['NURS-GEN', 2], ['OT-MAJOR', 1], ['ANES-GA', 1], ['SURG-MAJOR', 1], ['PKG-PREOP', 1]]],
]) await make('billing packages', 'POST', '/billing/packages', { code, name, priceMinor: rs(rupees), taxName: null, taxRateBasisPoints: 0, validityDays: days, exclusions, isActive: true, services: pkgSvc(services) });

// ---------------------------------------------------------------- pharmacy medicines
const MEDS = [
  // code, brand, generic, category, form, strength, unit, MRP per unit, GST %, HSN, reorder, schedule
  ['MED001', 'Dolo 650', 'Paracetamol', 'Analgesic', 'Tablet', '650 mg', 'tablet', 2.1, 12, '30049099', 200, null],
  ['MED002', 'Crocin Advance', 'Paracetamol', 'Analgesic', 'Tablet', '500 mg', 'tablet', 1.6, 12, '30049099', 200, null],
  ['MED003', 'Augmentin 625 Duo', 'Amoxicillin + Clavulanic acid', 'Antibiotic', 'Tablet', '625 mg', 'tablet', 22.3, 12, '30042019', 100, 'H'],
  ['MED004', 'Azithral 500', 'Azithromycin', 'Antibiotic', 'Tablet', '500 mg', 'tablet', 23.6, 12, '30042019', 100, 'H'],
  ['MED005', 'Taxim 1g', 'Cefotaxime', 'Antibiotic', 'Injection', '1 g', 'vial', 58, 12, '30042019', 50, 'H'],
  ['MED006', 'Monocef 1g', 'Ceftriaxone', 'Antibiotic', 'Injection', '1 g', 'vial', 62, 12, '30042019', 50, 'H'],
  ['MED007', 'Pan 40', 'Pantoprazole', 'Antacid', 'Tablet', '40 mg', 'tablet', 11.2, 12, '30049099', 200, 'H'],
  ['MED008', 'Pantocid IV', 'Pantoprazole', 'Antacid', 'Injection', '40 mg', 'vial', 55, 12, '30049099', 50, 'H'],
  ['MED009', 'Ondem 4', 'Ondansetron', 'Antiemetic', 'Tablet', '4 mg', 'tablet', 5.9, 12, '30049099', 100, 'H'],
  ['MED010', 'Glycomet 500', 'Metformin', 'Antidiabetic', 'Tablet', '500 mg', 'tablet', 1.9, 12, '30049099', 200, 'H'],
  ['MED011', 'Amaryl 1', 'Glimepiride', 'Antidiabetic', 'Tablet', '1 mg', 'tablet', 8.1, 12, '30049099', 100, 'H'],
  ['MED012', 'Human Actrapid', 'Insulin regular', 'Antidiabetic', 'Injection', '40 IU/mL 10 mL', 'vial', 160, 5, '30043100', 20, 'H'],
  ['MED013', 'Telma 40', 'Telmisartan', 'Antihypertensive', 'Tablet', '40 mg', 'tablet', 9.2, 12, '30049099', 200, 'H'],
  ['MED014', 'Amlong 5', 'Amlodipine', 'Antihypertensive', 'Tablet', '5 mg', 'tablet', 3.3, 12, '30049099', 200, 'H'],
  ['MED015', 'Ecosprin 75', 'Aspirin', 'Antiplatelet', 'Tablet', '75 mg', 'tablet', 0.5, 12, '30049099', 300, null],
  ['MED016', 'Clopilet 75', 'Clopidogrel', 'Antiplatelet', 'Tablet', '75 mg', 'tablet', 6.6, 12, '30049099', 200, 'H'],
  ['MED017', 'Atorva 10', 'Atorvastatin', 'Statin', 'Tablet', '10 mg', 'tablet', 7.4, 12, '30049099', 200, 'H'],
  ['MED018', 'Clexane 40', 'Enoxaparin', 'Anticoagulant', 'Injection', '40 mg', 'prefilled syringe', 380, 12, '30049099', 20, 'H'],
  ['MED019', 'Asthalin Inhaler', 'Salbutamol', 'Bronchodilator', 'Inhaler', '100 mcg', 'inhaler', 145, 12, '30049099', 20, null],
  ['MED020', 'Budecort Respules', 'Budesonide', 'Bronchodilator', 'Respule', '0.5 mg', 'respule', 23, 12, '30049099', 50, 'H'],
  ['MED021', 'Montair LC', 'Montelukast + Levocetirizine', 'Antiallergic', 'Tablet', '10 mg + 5 mg', 'tablet', 15, 12, '30049099', 100, 'H'],
  ['MED022', 'Voveran 50', 'Diclofenac', 'Analgesic', 'Tablet', '50 mg', 'tablet', 3.2, 12, '30049099', 200, 'H'],
  ['MED023', 'Tramazac 50', 'Tramadol', 'Analgesic', 'Capsule', '50 mg', 'capsule', 6.8, 12, '30049099', 50, 'H1'],
  ['MED024', 'Morphine 10', 'Morphine sulphate', 'Opioid analgesic', 'Injection', '10 mg/mL', 'ampoule', 30, 12, '30049099', 20, 'NDPS'],
  ['MED025', 'Alprax 0.25', 'Alprazolam', 'Anxiolytic', 'Tablet', '0.25 mg', 'tablet', 2.4, 12, '30049099', 50, 'H1'],
  ['MED026', 'NS 500 mL', 'Sodium chloride 0.9%', 'IV fluid', 'Infusion', '500 mL', 'bottle', 32, 12, '30049099', 200, null],
  ['MED027', 'RL 500 mL', 'Ringer lactate', 'IV fluid', 'Infusion', '500 mL', 'bottle', 35, 12, '30049099', 200, null],
  ['MED028', 'DNS 500 mL', 'Dextrose 5% + Sodium chloride 0.9%', 'IV fluid', 'Infusion', '500 mL', 'bottle', 34, 12, '30049099', 150, null],
  ['MED029', 'Shelcal 500', 'Calcium + Vitamin D3', 'Supplement', 'Tablet', '500 mg', 'tablet', 7.1, 12, '30045090', 200, null],
  ['MED030', 'Dexona', 'Dexamethasone', 'Corticosteroid', 'Injection', '4 mg/mL 2 mL', 'ampoule', 12, 12, '30043200', 50, 'H'],
  ['MED031', 'Lasix', 'Furosemide', 'Diuretic', 'Injection', '10 mg/mL 2 mL', 'ampoule', 11, 12, '30049099', 50, 'H'],
  ['MED032', 'Adrenaline', 'Epinephrine', 'Emergency', 'Injection', '1 mg/mL', 'ampoule', 18, 12, '30043900', 30, 'H'],
  ['MED033', 'Betadine 10%', 'Povidone iodine', 'Antiseptic', 'Solution', '10% 100 mL', 'bottle', 120, 12, '30049099', 30, null],
  ['MED034', 'ORS Electral', 'Oral rehydration salts', 'Rehydration', 'Powder', '21.8 g', 'sachet', 21, 12, '30049099', 100, null],
  ['MED035', 'Calpol Syrup', 'Paracetamol (paediatric)', 'Analgesic', 'Syrup', '120 mg/5 mL 60 mL', 'bottle', 38, 12, '30049099', 50, null],
];
for (const [code, name, genericName, category, form, strength, unit, mrp, taxPercent, hsnCode, reorderLevel, schedule] of MEDS)
  await make('medicines', 'POST', '/pharmacy/medicines', { code, name, genericName, category, form, strength, unit, priceMinor: rs(mrp), taxPercent, hsnCode, reorderLevel, schedule });

// ---------------------------------------------------------------- inventory: locations, suppliers, items
const loc = {};
for (const [code, name, description] of [
  ['MAIN', 'Main store', 'Central store, basement'],
  ['OTST', 'OT sub-store', 'OT complex, fifth floor'],
  ['ICUST', 'ICU sub-store', 'ICU block, fifth floor'],
  ['WARDST', 'Ward sub-store', 'Nursing station, second floor'],
  ['LINEN', 'Linen store', 'Laundry, basement'],
]) loc[code] = (await make('inventory locations', 'POST', '/inventory/locations', { code, name, description }))?.id;
const sup = {};
for (const [k, s] of Object.entries({
  MEDI: { name: 'Shree Medisurge Distributors', contactPerson: 'Rakesh Agarwal', phone: '9414012345', email: 'orders@medisurge.example.in', gstin: '08ABCFS1234K1Z9', address: 'MI Road', city: 'Jaipur', state: 'Rajasthan', postalCode: '302001', paymentTermsDays: 30, leadTimeDays: 3, notes: 'Surgical consumables' },
  PHAR: { name: 'Rajasthan Pharma Agencies', contactPerson: 'Sanjay Khandelwal', phone: '9414023456', email: 'sales@rajpharma.example.in', gstin: '08AAGFR5678L1Z4', address: 'Chandpole Bazar', city: 'Jaipur', state: 'Rajasthan', postalCode: '302001', paymentTermsDays: 45, leadTimeDays: 2, notes: 'Medicines and IV fluids' },
  LIN: { name: 'Bhilwara Textiles Hospital Linen', contactPerson: 'Manoj Sharma', phone: '9414034567', email: 'linen@bhilwaratex.example.in', gstin: '08AAACB9012M1Z1', address: 'RIICO Industrial Area', city: 'Bhilwara', state: 'Rajasthan', postalCode: '311001', paymentTermsDays: 30, leadTimeDays: 10, notes: 'Linen and uniforms' },
  EQP: { name: 'Medequip Biomedical Services', contactPerson: 'Arjun Mehra', phone: '9414045678', email: 'service@medequip.example.in', gstin: '08AADCM3456N1Z7', address: 'Malviya Nagar Industrial Area', city: 'Jaipur', state: 'Rajasthan', postalCode: '302017', paymentTermsDays: 30, leadTimeDays: 7, notes: 'Equipment and spares' },
})) sup[k] = (await make('inventory suppliers', 'POST', '/inventory/suppliers', s))?.id;
for (const [code, name, category, unit, reorderLevel, reorderQuantity, l, s] of [
  ['GLV-EXM', 'Examination gloves (box of 100)', 'CONSUMABLE', 'box', 50, 200, 'MAIN', 'MEDI'],
  ['GLV-STR7', 'Sterile surgical gloves 7.0', 'CONSUMABLE', 'pair', 200, 1000, 'OTST', 'MEDI'],
  ['SYR-5', 'Syringe 5 mL', 'CONSUMABLE', 'piece', 500, 2000, 'MAIN', 'MEDI'],
  ['SYR-10', 'Syringe 10 mL', 'CONSUMABLE', 'piece', 300, 1500, 'MAIN', 'MEDI'],
  ['IVC-20', 'IV cannula 20G', 'CONSUMABLE', 'piece', 200, 1000, 'MAIN', 'MEDI'],
  ['IVSET', 'IV infusion set', 'CONSUMABLE', 'piece', 300, 1000, 'MAIN', 'MEDI'],
  ['FOLEY-16', 'Foley catheter 16 Fr', 'CONSUMABLE', 'piece', 50, 200, 'WARDST', 'MEDI'],
  ['MASK-3P', 'Surgical mask 3-ply (box of 50)', 'CONSUMABLE', 'box', 40, 200, 'MAIN', 'MEDI'],
  ['N95', 'N95 respirator', 'CONSUMABLE', 'piece', 100, 500, 'MAIN', 'MEDI'],
  ['GAUZE', 'Gauze swab 10x10 cm (pack)', 'CONSUMABLE', 'pack', 100, 500, 'MAIN', 'MEDI'],
  ['COTTON', 'Absorbent cotton roll 500 g', 'CONSUMABLE', 'roll', 30, 100, 'MAIN', 'MEDI'],
  ['SUT-VIC', 'Absorbable suture 2-0 (Vicryl)', 'CONSUMABLE', 'piece', 50, 200, 'OTST', 'MEDI'],
  ['ETT-7', 'Endotracheal tube 7.0', 'CONSUMABLE', 'piece', 20, 100, 'ICUST', 'MEDI'],
  ['ECG-ELEC', 'ECG electrodes (pack of 50)', 'CONSUMABLE', 'pack', 20, 100, 'ICUST', 'MEDI'],
  ['INST-MAJ', 'Major surgery instrument set', 'SURGICAL_INSTRUMENT', 'set', 2, 2, 'OTST', 'EQP'],
  ['INST-LAP', 'Laparoscopy instrument set', 'SURGICAL_INSTRUMENT', 'set', 1, 1, 'OTST', 'EQP'],
  ['BEDSHEET', 'Bedsheet (white)', 'LINEN', 'piece', 200, 500, 'LINEN', 'LIN'],
  ['PILLOWC', 'Pillow cover', 'LINEN', 'piece', 200, 500, 'LINEN', 'LIN'],
  ['PT-GOWN', 'Patient gown', 'LINEN', 'piece', 150, 400, 'LINEN', 'LIN'],
  ['OT-DRAPE', 'OT drape (reusable)', 'LINEN', 'piece', 50, 150, 'OTST', 'LIN'],
  ['PULSEOX', 'Finger pulse oximeter', 'EQUIPMENT', 'piece', 5, 10, 'MAIN', 'EQP'],
  ['BP-DIG', 'Digital BP monitor', 'EQUIPMENT', 'piece', 3, 10, 'MAIN', 'EQP'],
  ['WHEELCH', 'Wheelchair', 'EQUIPMENT', 'piece', 2, 5, 'MAIN', 'EQP'],
]) await make('inventory items', 'POST', '/inventory/items', { code, name, category, unit, reorderLevel, reorderQuantity, locationId: loc[l] ?? null, preferredSupplierId: sup[s] ?? null });

// ---------------------------------------------------------------- OT theatres, CSSD sets
for (const [code, name] of [['OT1', 'OT 1 - General Surgery'], ['OT2', 'OT 2 - Orthopaedics and Joint Replacement'], ['OT3', 'OT 3 - Obstetrics and Gynaecology'], ['OT4', 'OT 4 - Cardiac and Neuro (modular)'], ['MOT', 'Minor OT (Emergency)']])
  await make('OT theatres', 'POST', '/ot/theatres', { code, name, isActive: true });
for (const [code, name, d, sterileDays, contents] of [
  ['SET-MAJ', 'Major surgery set', 'GSUR', 7, [['Artery forceps', 10], ['Mayo scissors', 2], ['Metzenbaum scissors', 1], ['Needle holder', 2], ['BP handle no. 3', 1], ['BP handle no. 4', 1], ['Allis forceps', 4], ['Babcock forceps', 2], ['Towel clips', 6], ['Deaver retractor', 2]]],
  ['SET-MIN', 'Minor procedure set', 'EMER', 7, [['Artery forceps', 4], ['Scissors', 1], ['Needle holder', 1], ['Toothed forceps', 1], ['BP handle no. 3', 1]]],
  ['SET-LSCS', 'Caesarean section set', 'OBGY', 7, [['Green-Armytage forceps', 6], ['Doyen retractor', 1], ['Artery forceps', 8], ['Needle holder', 2], ['Mayo scissors', 1], ['Cord clamp', 2]]],
  ['SET-DEL', 'Delivery set', 'OBGY', 7, [['Episiotomy scissors', 1], ['Cord cutting scissors', 1], ['Artery forceps', 2], ['Needle holder', 1], ['Kidney tray', 1]]],
  ['SET-ORTHO', 'Orthopaedic basic set', 'ORTH', 7, [['Bone holding forceps', 2], ['Periosteal elevator', 2], ['Bone cutter', 1], ['Mallet', 1], ['Osteotome set', 1]]],
  ['SET-DRESS', 'Dressing set', 'GSUR', 7, [['Dressing forceps', 2], ['Scissors', 1], ['Bowl', 1], ['Kidney tray', 1]]],
  ['SET-CATH', 'Catheterisation set', null, 7, [['Sponge holder', 1], ['Bowl', 1], ['Kidney tray', 1]]],
]) await make('CSSD sets', 'POST', '/cssd/sets', { code, name, departmentId: d ? dept[d] : null, sterileDays, isActive: true, contents: contents.map(([n, q]) => ({ name: n, quantity: q })) });

// ---------------------------------------------------------------- diet types, pantry
for (const [name, description, rupees, code] of [
  ['Normal diet', 'Regular balanced vegetarian diet', 400, 'DIET-GEN'],
  ['Diabetic diet', 'Low glycaemic index, no added sugar, 1800 kcal', 600, 'DIET-THER'],
  ['Low salt (cardiac) diet', 'Under 2 g sodium per day, low fat', 600, 'DIET-THER'],
  ['Renal diet', 'Controlled protein, potassium and fluids', 600, 'DIET-THER'],
  ['Soft diet', 'Easily chewed, for post-operative and elderly patients', 400, 'DIET-GEN'],
  ['Clear liquid diet', 'Clear soups, juices, coconut water', 400, 'DIET-GEN'],
  ['Full liquid diet', 'Milk, dal water, porridge, buttermilk', 400, 'DIET-GEN'],
  ['High protein diet', 'For burns, surgery recovery and malnutrition', 600, 'DIET-THER'],
  ['Ryle tube feed', 'Blenderised feed through a nasogastric tube', 600, 'DIET-THER'],
  ['Jain diet', 'No root vegetables, onion or garlic', 400, 'DIET-GEN'],
]) await make('diet types', 'POST', '/diet/types', { name, description, dailyChargeMinor: rs(rupees), serviceId: svc[code] ?? null });
for (const [code, name, category, rupees, gst, isVeg] of [
  ['TEA', 'Tea', 'BEVERAGE', 20, 0, true], ['COFFEE', 'Coffee', 'BEVERAGE', 30, 0, true], ['WATER1L', 'Packaged water 1 L', 'BEVERAGE', 20, 0, true],
  ['COCONUT', 'Tender coconut water', 'BEVERAGE', 60, 0, true], ['SANDW', 'Veg sandwich', 'FOOD', 70, 5, true], ['POHA', 'Poha', 'FOOD', 50, 5, true],
  ['THALI', 'Attendant veg thali', 'ATTENDANT_MEAL', 150, 5, true], ['BFAST', 'Attendant breakfast', 'ATTENDANT_MEAL', 80, 5, true],
  ['SOAP', 'Bathing soap', 'TOILETRY', 40, 18, true], ['TOOTHK', 'Toothbrush and paste kit', 'TOILETRY', 60, 18, true],
]) await make('pantry items', 'POST', '/diet/pantry/items', { code, name, category, priceMinor: rs(rupees), taxName: gst ? `GST ${gst}%` : null, taxRateBasisPoints: gst * 100, serviceId: null, isVeg });

// ---------------------------------------------------------------- insurance payers (insurers, TPAs, schemes)
for (const [kind, code, name, contactName, phone, email] of [
  ['INSURER', 'STAR', 'Star Health and Allied Insurance', 'Network desk', '18004252255', 'network@starhealth.example.in'],
  ['INSURER', 'HDFCERGO', 'HDFC ERGO General Insurance', 'Provider relations', '18002666400', 'providers@hdfcergo.example.in'],
  ['INSURER', 'ICICILOM', 'ICICI Lombard General Insurance', 'Hospital network', '18002666', 'network@icicilombard.example.in'],
  ['INSURER', 'NIACL', 'The New India Assurance Co. Ltd', 'Health claims', '18002091415', 'health@newindia.example.in'],
  ['INSURER', 'NIVABUPA', 'Niva Bupa Health Insurance', 'Provider network', '18003093333', 'network@nivabupa.example.in'],
  ['INSURER', 'CARE', 'Care Health Insurance', 'Provider network', '18001024488', 'network@careinsurance.example.in'],
  ['TPA', 'MDINDIA', 'MDIndia Health Insurance TPA', 'Cashless desk', '18002337666', 'cashless@mdindia.example.in'],
  ['TPA', 'MEDIASST', 'Medi Assist Insurance TPA', 'Cashless desk', '18004259449', 'cashless@mediassist.example.in'],
  ['TPA', 'PARAMNT', 'Paramount Health Services TPA', 'Cashless desk', '18002334477', 'cashless@paramount.example.in'],
  ['TPA', 'HEALTHIN', 'Health India Insurance TPA', 'Cashless desk', '18001024004', 'cashless@healthindia.example.in'],
  ['SCHEME', 'CGHS', 'Central Government Health Scheme', 'CGHS Jaipur wellness centre', '01412227575', null],
  ['SCHEME', 'ECHS', 'Ex-servicemen Contributory Health Scheme', 'ECHS polyclinic Jaipur', '01412225050', null],
  ['SCHEME', 'MAAY', 'Mukhyamantri Ayushman Arogya Yojana (PM-JAY)', 'Arogya Mitra desk', '18001806127', null],
  ['SCHEME', 'RGHS', 'Rajasthan Government Health Scheme', 'RGHS helpdesk', '01412948001', null],
]) await make('insurance payers', 'POST', '/insurance/payers', { kind, code, name, contactName, phone, email });

// ---------------------------------------------------------------- HR: shifts, leave types
for (const [name, startTime, endTime] of [['Morning', '08:00', '14:00'], ['Evening', '14:00', '20:00'], ['Night', '20:00', '08:00'], ['General', '09:00', '17:00'], ['Day (12 h)', '08:00', '20:00']])
  await make('HR shifts', 'POST', '/hr/shifts', { name, startTime, endTime });
for (const [code, name, yearlyQuota, isPaid] of [['CL', 'Casual leave', 12, true], ['SL', 'Sick leave', 12, true], ['EL', 'Earned leave', 15, true], ['ML', 'Maternity leave', 182, true], ['PL', 'Paternity leave', 15, true], ['CO', 'Compensatory off', 12, true], ['LWP', 'Leave without pay', 30, false]])
  await make('HR leave types', 'POST', '/hr/leave-types', { code, name, yearlyQuota, isPaid });

// ---------------------------------------------------------------- ambulance, mortuary
for (const [registrationNo, vehicleType, note] of [['RJ14PA1081', 'ALS', 'Advanced life support with ventilator and defibrillator'], ['RJ14PA1082', 'BLS', 'Basic life support'], ['RJ14PA1083', 'BLS', 'Basic life support'], ['RJ14PA1084', 'TRANSPORT', 'Patient transport (non-emergency)']])
  await make('ambulances', 'POST', '/ambulance/vehicles', { registrationNo, vehicleType, fitnessExpiresOn: '2027-11-30', insuranceExpiresOn: '2027-09-30', note });
for (const [code, role] of [['OTH003', 'DRIVER'], ['OTH004', 'DRIVER'], ['OTH005', 'PARAMEDIC']])
  if (staff[code]) await make('ambulance crew', 'POST', '/ambulance/crew', { staffId: staff[code], fullName: null, phone: STAFF.find((s) => s[2] === code)[8], role });
for (let i = 1; i <= 6; i++) await make('mortuary chambers', 'POST', '/mortuary/chambers', { code: `MC-${i}`, note: i <= 4 ? 'Cold chamber' : 'Cold chamber (reserve)' });

// ---------------------------------------------------------------- CRM referral sources
for (const [name, kind, phone, organisation] of [
  ['Dr. Om Prakash Sharma', 'DOCTOR', '9829100001', 'Sharma Clinic, Sanganer'],
  ['Dr. Rekha Gupta', 'DOCTOR', '9829100002', 'Gupta Nursing Home, Tonk'],
  ['Dr. Bhanwar Lal', 'DOCTOR', '9829100003', 'PHC Chaksu'],
  ['Shri Ram Health Camp', 'AGENT', '9829100004', 'Community outreach'],
  ['District Hospital Dausa', 'HOSPITAL', '01427224001', 'Government district hospital'],
  ['Walk-in / self', 'OTHER', null, null],
  ['Online (website and social media)', 'OTHER', null, null],
]) await make('referral sources', 'POST', '/crm/referral-sources', { name, kind, phone, organisation });

// ---------------------------------------------------------------- quality indicators (NABH KPIs)
for (const [code, name, num, den, multiplier, unit, target, direction] of [
  ['KPI-OPDWT', 'Average OPD waiting time', 'Sum of minutes from registration to consultation', 'Number of OPD patients', 1, 'minutes', 20, 'LOWER_BETTER'],
  ['KPI-BOR', 'Bed occupancy rate', 'Inpatient bed-days', 'Available bed-days', 100, '%', 80, 'HIGHER_BETTER'],
  ['KPI-ALOS', 'Average length of stay', 'Total inpatient days', 'Number of discharges', 1, 'days', 4, 'LOWER_BETTER'],
  ['KPI-HAI', 'Hospital-acquired infection rate', 'Number of hospital-acquired infections', 'Inpatient days', 1000, 'per 1000 patient-days', 2, 'LOWER_BETTER'],
  ['KPI-MORT', 'Inpatient mortality rate', 'Inpatient deaths', 'Number of discharges (including deaths)', 100, '%', 2, 'LOWER_BETTER'],
  ['KPI-MEDERR', 'Medication error rate', 'Number of medication errors', 'Number of prescriptions', 1000, 'per 1000 prescriptions', 1, 'LOWER_BETTER'],
  ['KPI-FALL', 'Patient fall rate', 'Number of patient falls', 'Inpatient days', 1000, 'per 1000 patient-days', 0.5, 'LOWER_BETTER'],
  ['KPI-HH', 'Hand hygiene compliance', 'Hand hygiene actions observed', 'Hand hygiene opportunities observed', 100, '%', 90, 'HIGHER_BETTER'],
  ['KPI-SSI', 'Surgical site infection rate', 'Surgical site infections', 'Surgeries performed', 100, '%', 1, 'LOWER_BETTER'],
  ['KPI-REOP', 'Unplanned return to OT', 'Unplanned returns to OT within 48 hours', 'Surgeries performed', 100, '%', 1, 'LOWER_BETTER'],
  ['KPI-DISCH', 'Discharge time', 'Sum of minutes from discharge advice to leaving', 'Number of discharges', 1, 'minutes', 180, 'LOWER_BETTER'],
  ['KPI-SAT', 'Patient satisfaction', 'Patients rating satisfied or very satisfied', 'Patients surveyed', 100, '%', 90, 'HIGHER_BETTER'],
]) await make('quality indicators', 'POST', '/quality/indicators', { code, name, numeratorDefinition: num, denominatorDefinition: den, multiplier, unit, target, direction });

// ---------------------------------------------------------------- accounts: extra groups and ledgers
const chart = await api('GET', '/accounts/chart');
const grp = Object.fromEntries(chart.groups.map((g) => [g.code, g.id]));
const existingLedgers = new Set(chart.groups.flatMap((g) => g.ledgers.map((l) => l.code)));
for (const [code, name, nature] of [['DEBTORS', 'Sundry debtors (payers)', 'ASSET']])
  if (!grp[code]) grp[code] = (await make('account groups', 'POST', '/accounts/groups', { code, name, nature }))?.id;
for (const [g, code, name, cashOrBank] of [
  ['CUR-ASSETS', 'SBI', 'State Bank of India - current account', true], ['CUR-ASSETS', 'HDFC', 'HDFC Bank - current account', true],
  ['DEBTORS', 'TPA-REC', 'Insurance and TPA receivables', false], ['DEBTORS', 'CORP-REC', 'Corporate receivables', false], ['DEBTORS', 'SCH-REC', 'Government scheme receivables', false],
  ['CUR-LIAB', 'SUP-GEN', 'General suppliers payable', false], ['DUTIES', 'TDS', 'TDS payable', false], ['CAPITAL', 'SHARECAP', 'Share capital', false],
  ['INCOME', 'RAD-INC', 'Radiology income', false], ['INCOME', 'OT-INC', 'OT and procedure income', false],
  ['EXPENSES', 'EXP-SAL', 'Salaries and wages', false], ['EXPENSES', 'EXP-ELEC', 'Electricity and water', false], ['EXPENSES', 'EXP-MAINT', 'Repairs and maintenance', false], ['EXPENSES', 'EXP-CONS', 'Consumables used', false], ['EXPENSES', 'EXP-RENT', 'Rent and lease', false],
]) if (grp[g] && !existingLedgers.has(code)) await make('account ledgers', 'POST', '/accounts/ledgers', { groupId: grp[g], code, name, cashOrBank, openingBalanceMinor: 0 });

// ---------------------------------------------------------------- done
writeFileSync(process.argv[6] ?? 'configure-result.json', JSON.stringify({ ...log, beds: bedCount, accounts }, null, 2));
console.log(JSON.stringify({ ...log, beds: bedCount, accounts }, null, 2));
