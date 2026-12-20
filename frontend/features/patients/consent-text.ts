import { CONSENT_RELATION_LABELS, type ConsentRelation, type ConsentType } from "./types";

// The wording on the consent screen and the printed form.

export const CONSENT_DECLARATION =
  "I have been explained the above in a language I understand, I have had my questions answered, and I give this consent of my own free will.";

// Older consents hold free text in signerRelation; newer ones a ConsentRelation.
export const relationLabel = (relation: string) => CONSENT_RELATION_LABELS[relation as ConsentRelation] ?? relation;

// The body of the printed form, by type. "{what}" is the procedure or details written on the consent.
export const CONSENT_BODY: Record<ConsentType, string> = {
  GENERAL_TREATMENT:
    "I consent to examination, investigations and routine treatment at this hospital by its doctors, nurses and staff, as they judge necessary. I understand that no guarantee has been given about the result.",
  PROCEDURE: "I consent to the procedure / surgery named below, to be performed by the treating doctor and their team, and to any additional procedure found necessary during it to save life or limb.",
  ANAESTHESIA: "I consent to the anaesthesia named below. The type of anaesthesia, its risks and the alternatives have been explained to me.",
  BLOOD_TRANSFUSION:
    "I consent to the transfusion of blood or blood components as needed. I understand that, despite screening, a transfusion carries a small risk of reactions and of infection.",
  HIGH_RISK: "I understand that the patient's condition is serious and that the treatment named below carries a high risk, including risk to life. Knowing this, I consent to it.",
  ICU_ADMISSION: "I consent to the patient's admission to the intensive care unit and to the monitoring, procedures and life support the ICU team find necessary.",
  HIV_TEST: "I consent to a test for HIV. Pre-test counselling was given, and I understand the result will be kept confidential and shared with me in post-test counselling.",
  LAMA: "I am taking the patient away from the hospital against the advice of the treating doctors. The risks of leaving, including risk to life, have been explained to me, and I take full responsibility. The hospital and its staff are not responsible for what follows.",
  REFUSAL_OF_TREATMENT: "I refuse the treatment named below, against medical advice. The likely results of refusing it have been explained to me, and I take responsibility for this decision.",
  MTP: "I consent to the termination of my pregnancy under the Medical Termination of Pregnancy Act, 1971 (Form C). The procedure, its risks and the alternatives have been explained to me.",
  PCPNDT:
    "I declare that I do not want to know the sex of my foetus, and I consent to an ultrasound in pregnancy under the PCPNDT Act, 1994 (Form F). Sex determination is prohibited by law and is not done here.",
  PHOTO_VIDEO: "I consent to photographs or video of the patient for the medical record and treatment. They will not be published or shared outside the treating team without separate consent.",
  RESEARCH: "I consent to take part in the research study named below. Its purpose, procedures, risks and benefits have been explained, and I can withdraw at any time without affecting my treatment.",
  DATA_SHARING: "I consent to the hospital sharing the records named below with the party stated, for the purpose stated, under the Digital Personal Data Protection Act, 2023.",
  OTHER: "I consent to the following.",
};
