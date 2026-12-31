// The drug-master fields (step 3) as the API returns them. Lean: the long composition text only on detail.
type MasterRow = {
  manufacturer: string | null;
  brandName: string | null;
  composition: string | null;
  unitsPerPack: number | null;
  packLabel: string | null;
  barcode: string | null;
  rackLocation: string | null;
  storageCondition: string | null;
  drugClass: string | null;
  inFormulary: boolean;
  vedClass: string | null;
};

export const masterSummary = (m: MasterRow) => ({
  manufacturer: m.manufacturer,
  brandName: m.brandName,
  unitsPerPack: m.unitsPerPack,
  packLabel: m.packLabel,
  barcode: m.barcode,
  rackLocation: m.rackLocation,
  storageCondition: m.storageCondition,
  drugClass: m.drugClass,
  inFormulary: m.inFormulary,
  vedClass: m.vedClass,
});

export const masterDetail = (m: MasterRow) => ({ ...masterSummary(m), composition: m.composition });
