import {
  SlidersHorizontal,
  Coffee,
  BarChart3,
  Bed,
  BedDouble,
  Boxes,
  Calculator,
  BadgeCheck,
  Briefcase,
  Building2,
  ConciergeBell,
  MonitorPlay,
  Tags,
  CalendarPlus,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Copy,
  Droplet,
  FlaskConical,
  Gavel,
  Hash,
  HeartHandshake,
  ClipboardPlus,
  Droplets,
  HeartPulse,
  Home,
  Scissors,
  Wrench,
  SprayCan,
  NotebookText,
  Gauge,
  Sparkles,
  Utensils,
  Salad,
  Brush,
  ListChecks,
  Snowflake,
  FileText,
  Ambulance,
  CalendarCheck,
  TriangleAlert,
  BookOpen,
  Scale,
  ShieldPlus,
  FileCheck2,
  PhoneCall,
  Megaphone,
  MessageSquareWarning,
  Handshake,
  TrendingUp,
  Layers,
  LayoutGrid,
  ListOrdered,
  PackageCheck,
  PackageOpen,
  Percent,
  Pill,
  Receipt,
  ReceiptText,
  ScanLine,
  CalendarX,
  ShieldAlert,
  ScrollText,
  ShieldCheck,
  ShoppingCart,
  Siren,
  Stethoscope,
  Truck,
  Undo2,
  UserPlus,
  UserCog,
  Users,
  UsersRound,
  Wallet,
  Warehouse,
  type LucideIcon,
  CalendarDays,
  CalendarOff,
  Fingerprint,
  IdCard,
  Star,
  DatabaseBackup,
  Server,
  Phone,
  MessageSquare,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  // One line on the home page saying what staff do there.
  description: string;
  // Shown only to roles with this permission. Omit for everyone.
  permission?: string;
  // Shown to roles with any of these instead (when more than one permission opens the page).
  anyPermission?: string[];
  // A nested heading inside a big group (Pharmacy: Selling, Stock, Buying). Links with the same
  // section sit together under it, folded until opened; links without one sit above the sections.
  section?: string;
}

export interface NavGroup {
  // Heading above the links; omit for the top group (Home).
  label?: string;
  items: NavItem[];
}

// Sidebar groups in the order a patient moves through the hospital: Home, front desk, patients,
// emergency (with ambulance and mortuary), in-patient care, wards and beds (with housekeeping and
// the kitchen), diagnostics (lab, imaging, blood bank), pharmacy, store, billing (with insurance),
// accounts, patient relations, reports, quality, equipment, and last the people and admin groups
// (staff and access, HR, hospital setup, system).
// Within a group: daily work first, setup and master lists last. An action the page already
// offers as a button (New bill, Order lab tests, Order imaging, Steriliser cycles, Medicine
// batches) is not repeated here. Labels stay within one line of the 208px sidebar (about 17
// characters).
// The home page's "Go to" list uses the same groups and descriptions.
export const NAVIGATION: NavGroup[] = [
  {
    items: [
      { href: "/dashboard", label: "Home", icon: Home, description: "Today at a glance" },
    ],
  },
  {
    label: "Front desk",
    items: [
      { href: "/frontdesk", label: "Desk home", icon: Home, description: "Today's counts and the jobs reception does most", permission: "frontdesk.enquiry.read" },
      { href: "/frontdesk/enquiry", label: "Information desk", icon: ConciergeBell, description: "Free beds, doctors on duty and where an admitted patient is", permission: "frontdesk.enquiry.read" },
      { href: "/crm", label: "Enquiries", icon: PhoneCall, description: "Log walk-in and phone enquiries, and the call-backs due", permission: "crm.enquiries.manage" },
      { href: "/frontdesk/visitors", label: "Visitor passes", icon: BadgeCheck, description: "Passes for visitors and attendants of admitted patients", permission: "frontdesk.visitors.manage" },
      { href: "/frontdesk/shift-cash", label: "Shift cash", icon: Wallet, description: "End-of-shift handover: what you collected, to count against the cash drawer", permission: "billing.payments.record" },
      { href: "/frontdesk/directory", label: "Directory", icon: Building2, description: "Where each department is, its OPD timings and desk phone", permission: "frontdesk.enquiry.read" },
      { href: "/messages", label: "Patient messages", icon: MessageSquare, description: "Texts and WhatsApp sent to patients, and whether they arrived", permission: "notifications.outbound.read" },
      { href: "/queue-display", label: "Token screen", icon: MonitorPlay, description: "Token numbers for the TV in the waiting area", permission: "appointments.queue.display" },
    ],
  },
  {
    label: "Patients",
    items: [
      { href: "/patients", label: "Patients", icon: UsersRound, description: "Find a patient, see history, vitals and documents", permission: "patients.read" },
      { href: "/emr", label: "Clinical summary", icon: NotebookText, description: "A patient's allergies, problems, visits, results and vitals", permission: "emr.read" },
      { href: "/patients/new", label: "Register patient", icon: UserPlus, description: "Give a new patient an MRN and card", permission: "patients.create" },
      { href: "/appointments/new", label: "Book a visit", icon: CalendarPlus, description: "A time with a doctor, or a walk-in for today", permission: "appointments.book" },
      { href: "/appointments/quick", label: "Quick booking", icon: Phone, description: "Phone bookings without a record; register them on arrival", permission: "appointments.book" },
      { href: "/appointments/my-opd", label: "My OPD", icon: Stethoscope, description: "Start, pause or end your OPD for today", permission: "appointments.session.run" },
      { href: "/appointments", label: "Today's queue", icon: ListOrdered, description: "Appointments and walk-ins in token order, check in and call in", permission: "appointments.read" },
      { href: "/opd", label: "OPD visits", icon: ClipboardCheck, description: "Consultations, prescriptions, orders and bills", permission: "opd.visits.list" },
      { href: "/portal/family-links", label: "Family links", icon: Users, description: "Approve portal users seeing a family member's records", permission: "portal.links.approve" },
      { href: "/patients/duplicates", label: "Duplicate records", icon: Copy, description: "Records that may be the same person, and merging them", permission: "patients.merge" },
    ],
  },
  {
    // Casualty, with the ambulance desk that brings patients in and the mortuary (MLC deaths).
    label: "Emergency",
    items: [
      { href: "/emergency", label: "Emergency board", icon: Siren, description: "Who is waiting, by triage level, and who is past target", permission: "emergency.read" },
      { href: "/emergency/new", label: "ER registration", icon: UserPlus, description: "Register an emergency arrival in seconds, even unconscious", permission: "emergency.register" },
      { href: "/emergency/mlc", label: "MLC register", icon: Gavel, description: "Medico-legal cases and police intimations", permission: "emergency.mlc.read" },
      { href: "/ambulance", label: "Ambulance board", icon: Ambulance, description: "Active trips, dispatch and which ambulances are free", permission: "ambulance.read" },
      { href: "/ambulance/trips", label: "Ambulance trips", icon: ClipboardList, description: "Every trip booked, with its timeline and charge", permission: "ambulance.read" },
      { href: "/ambulance/fleet", label: "Ambulance fleet", icon: Truck, description: "Vehicles, fitness and insurance expiry, drivers and crew", permission: "ambulance.read" },
      { href: "/mortuary", label: "Mortuary board", icon: Snowflake, description: "Cold chambers, who is in each and for how many days", permission: "mortuary.read" },
      { href: "/mortuary/cases", label: "Body register", icon: FileText, description: "Bodies admitted and released, handover and death certificate details", permission: "mortuary.read" },
    ],
  },
  {
    label: "In-patient care",
    items: [
      { href: "/nursing/tasks", label: "Nurse tasks", icon: ClipboardList, description: "Doses and vitals due this shift, by ward", permission: "nursing.tasks.read" },
      { href: "/ipd", label: "Admitted patients", icon: Building2, description: "Active admissions, ward rounds, MAR chart and discharge", anyPermission: ["ipd.read", "ipd.list.read"] },
      { href: "/ipd/estimate", label: "Cost estimate", icon: Calculator, description: "Printable cost estimate: room tariff x days, package, deposit", anyPermission: ["ipd.read", "ipd.list.read"] },
      { href: "/nursing/handover", label: "Shift handover", icon: ClipboardPlus, description: "SBAR handover per patient, by ward, and acknowledgement", permission: "nursing.read" },
      { href: "/nursing/intake-output", label: "Intake and output", icon: Droplets, description: "Fluid intake, output and 24-hour balance per patient", permission: "nursing.read" },
      { href: "/icu", label: "ICU charts", icon: HeartPulse, description: "Hourly vitals, ventilator settings and urine output", permission: "icu.read" },
    ],
  },
  {
    label: "Theatre and clinics",
    items: [
      { href: "/ot", label: "Theatre schedule", icon: Scissors, description: "Surgery bookings, safety checklist and operation notes", permission: "ot.read" },
      { href: "/specialty", label: "Specialty clinics", icon: Stethoscope, description: "Antenatal care, dialysis sessions and physiotherapy plans", permission: "specialty.read" },
      { href: "/cssd", label: "Instrument sets", icon: SprayCan, description: "Sterile sets on the shelf, issued, returned and in cycle", permission: "cssd.read" },
    ],
  },
  {
    // Beds and the services that keep them running: cleaning, meals and pantry.
    label: "Wards and beds",
    items: [
      { href: "/beds", label: "Bed board", icon: Bed, description: "Live bed occupancy, ward capacities and cleaning status", permission: "beds.read" },
      { href: "/beds/reservations", label: "Bed reservations", icon: BedDouble, description: "Hold a bed for a planned admission, release it", permission: "beds.read" },
      { href: "/housekeeping", label: "Housekeeping", icon: Brush, description: "Cleaning requests by area, assign, finish and verify", permission: "housekeeping.read" },
      { href: "/housekeeping/checklists", label: "Cleaning checks", icon: ListChecks, description: "Items to tick for each type of cleaning", permission: "housekeeping.read" },
      { href: "/diet/kitchen", label: "Kitchen meals", icon: Utensils, description: "Today's meals by ward with counts per diet, and mark served", permission: "diet.read" },
      { href: "/diet/pantry", label: "Pantry orders", icon: Coffee, description: "Tea, snacks and items ordered to a bed: prepare, deliver and charge", permission: "diet.pantry.order" },
    ],
  },
  {
    // Lab tests, imaging (X-ray, CT, MRI, ultrasound) and the blood bank: each takes an order and returns a result.
    label: "Diagnostics",
    items: [
      { href: "/lab", label: "Lab worklist", icon: FlaskConical, description: "Specimens, orders, results and verified reports", anyPermission: ["lab.read", "lab.orders.status.read"] },
      { href: "/radiology", label: "Imaging worklist", icon: ScanLine, description: "X-ray, CT, MRI and ultrasound from order to released report", anyPermission: ["radiology.read", "radiology.orders.status.read"] },
      { href: "/bloodbank", label: "Blood stock", icon: Droplet, description: "Bags in stock by group and component, and what is near expiry", permission: "bloodbank.read" },
      { href: "/bloodbank/requests", label: "Blood requests", icon: ClipboardList, description: "Blood asked for patients: cross-match and issue", permission: "bloodbank.read" },
      { href: "/bloodbank/donors", label: "Blood donors", icon: HeartHandshake, description: "Register donors, check who may give, record donations", permission: "bloodbank.read" },
      { href: "/lab/packages", label: "Lab packages", icon: Boxes, description: "Panels such as a full body checkup, billed at one price", permission: "lab.read" },
    ],
  },
  {
    // One Pharmacy group with nested sections, so the sidebar shows one heading instead of three.
    label: "Pharmacy",
    items: [
      { href: "/pharmacy", label: "Pharmacy", icon: LayoutGrid, description: "Today's sales, what to order and what is expiring", permission: "pharmacy.read" },
      { href: "/pharmacy/reports", label: "Pharmacy reports", icon: BarChart3, description: "Stock, sales, GST, scheduled drugs and day-end, with print and CSV", permission: "pharmacy.reports.read" },
      { href: "/pharmacy/dispense", label: "Dispense", icon: Pill, description: "Medicines for prescriptions from OPD visits", section: "Selling", permission: "pharmacy.dispense" },
      { href: "/pharmacy/sales", label: "Counter sales", icon: ShoppingCart, description: "Medicine sales with their GST invoices", section: "Selling", permission: "pharmacy.read" },
      { href: "/pharmacy/returns", label: "Medicine returns", icon: Undo2, description: "Medicines brought back against a sale, and the refund", section: "Selling", permission: "pharmacy.returns.create" },
      { href: "/pharmacy/indents", label: "Ward indents", icon: ClipboardList, description: "Medicines the wards ask for admitted patients", section: "Selling", permission: "pharmacy.indents.read" },
      { href: "/pharmacy/external-prescriptions", label: "Outside Rx", icon: FileText, description: "Prescriptions from other doctors, with the image and refills, kept two years", section: "Selling", permission: "pharmacy.read" },
      { href: "/pharmacy/register", label: "Controlled drugs", icon: ShieldAlert, description: "Schedule H, H1, X and NDPS register, with a print view", section: "Selling", permission: "pharmacy.register.read" },
      { href: "/pharmacy/interactions", label: "Drug safety", icon: ShieldCheck, description: "Interactions and dose limits checked at every sale and dispense", section: "Selling", permission: "pharmacy.read" },
      { href: "/pharmacy/medicines", label: "Medicines", icon: Boxes, description: "The medicine list, prices and GST", section: "Stock", permission: "pharmacy.read" },
      { href: "/pharmacy/expiry", label: "Expiry report", icon: CalendarX, description: "Stock expiring in 30, 60 or 90 days, valued at cost", section: "Stock", permission: "pharmacy.read" },
      { href: "/pharmacy/near-expiry", label: "Near expiry", icon: CalendarClock, description: "Stock close to expiry, markdowns and write-off of expired stock", section: "Stock", permission: "pharmacy.read" },
      { href: "/pharmacy/recalls", label: "Batch recalls", icon: TriangleAlert, description: "Hold or recall a batch, trace where it went, print the notices", section: "Stock", permission: "pharmacy.recall.manage" },
      { href: "/pharmacy/stock-counts", label: "Stock counts", icon: ClipboardCheck, description: "Physical count sheets, variance and approval", section: "Stock", permission: "pharmacy.stock.count" },
      { href: "/pharmacy/transfers", label: "Stock transfers", icon: PackageOpen, description: "Move stock between the main store, counters and ward stores", section: "Stock", permission: "pharmacy.transfers.manage" },
      { href: "/pharmacy/stores", label: "Pharmacy stores", icon: Warehouse, description: "Main store, OPD counters and ward stores", section: "Stock", permission: "pharmacy.read" },
      { href: "/pharmacy/reorder", label: "Reorder", icon: ShoppingCart, description: "Medicines running low, to turn into a purchase order", section: "Stock", permission: "pharmacy.read" },
      { href: "/pharmacy/price-lists", label: "Price lists", icon: Tags, description: "Staff, insurance and company rates, chosen on the sale screen", section: "Stock", permission: "pharmacy.read" },
      { href: "/pharmacy/schemes", label: "Schemes", icon: Percent, description: "Buy some, get some free, between two dates", section: "Stock", permission: "pharmacy.read" },
      { href: "/pharmacy/settings", label: "Counter settings", icon: SlidersHorizontal, description: "The discount limit and the terms printed on invoices", section: "Stock", permission: "pharmacy.settings.manage" },
      { href: "/pharmacy/purchase-orders", label: "Purchase orders", icon: FileText, description: "Orders to suppliers: draft, approve, send and receive", section: "Buying", permission: "pharmacy.read" },
      { href: "/pharmacy/purchases", label: "Purchases", icon: PackageCheck, description: "Medicines received from suppliers", section: "Buying", permission: "pharmacy.read" },
      { href: "/pharmacy/supplier-returns", label: "Supplier returns", icon: Truck, description: "Expired and near-expiry stock sent back, and the credit", section: "Buying", permission: "pharmacy.read" },
      { href: "/pharmacy/suppliers", label: "Suppliers", icon: Building2, description: "Licence, GSTIN, credit terms and what each supplier has sent", section: "Buying", permission: "pharmacy.read" },
      { href: "/pharmacy/payables", label: "Supplier payments", icon: Wallet, description: "What is owed to suppliers by age, and payments made", section: "Buying", permission: "pharmacy.read" },
    ],
  },
  {
    label: "Patient relations",
    items: [
      { href: "/crm/campaigns", label: "Campaigns", icon: Megaphone, description: "Camps and campaigns, and messages to their leads", permission: "crm.read" },
      { href: "/crm/complaints", label: "Complaints", icon: MessageSquareWarning, description: "Complaints desk and patient feedback", permission: "crm.read" },
      { href: "/crm/referrals", label: "Referral sources", icon: Handshake, description: "Referring doctors and agents, with referrals per month", permission: "crm.read" },
      { href: "/portal/feedback", label: "Portal feedback", icon: Star, description: "Ratings and complaints patients sent from the portal", permission: "portal.feedback.read" },
    ],
  },
  {
    label: "Store",
    items: [
      { href: "/inventory", label: "Store overview", icon: LayoutGrid, description: "Stock value, what to order and what is expiring", permission: "inventory.read" },
      { href: "/inventory/items", label: "Items", icon: Boxes, description: "Store items, stock levels and low-stock warnings", permission: "inventory.read" },
      { href: "/inventory/batches", label: "Batches", icon: CalendarClock, description: "Every batch in stock, by expiry and location", permission: "inventory.items.manage" },
      { href: "/inventory/indents", label: "Indents", icon: ClipboardList, description: "Department requests, and issuing from the store", permission: "inventory.read" },
      { href: "/inventory/purchases", label: "Goods received", icon: PackageCheck, description: "Deliveries taken into stock", permission: "inventory.items.manage" },
      { href: "/inventory/purchase-orders", label: "Purchase orders", icon: FileText, description: "Orders to suppliers and their approval", permission: "inventory.read" },
      { href: "/inventory/vendor-returns", label: "Vendor returns", icon: Undo2, description: "Stock sent back to suppliers", permission: "inventory.items.manage" },
      { href: "/inventory/suppliers", label: "Suppliers", icon: Truck, description: "Who the store buys from", permission: "inventory.items.manage" },
      { href: "/inventory/locations", label: "Locations", icon: Warehouse, description: "Rooms, racks and shelves where stock is kept", permission: "inventory.items.manage" },
    ],
  },
  {
    label: "Equipment",
    items: [
      { href: "/assets", label: "Asset register", icon: Wrench, description: "Equipment and assets, warranty, AMC and book value", permission: "assets.read" },
      { href: "/assets/maintenance", label: "Maintenance due", icon: CalendarCheck, description: "Preventive maintenance due and overdue", permission: "assets.read" },
      { href: "/assets/breakdowns", label: "Breakdowns", icon: TriangleAlert, description: "Report a faulty asset and follow the repair", permission: "assets.report" },
    ],
  },
  {
    label: "Quality",
    items: [
      { href: "/quality", label: "Quality overview", icon: ShieldCheck, description: "Open incidents by severity, overdue actions, indicators off target", permission: "quality.read" },
      { href: "/quality/incidents/new", label: "Report incident", icon: TriangleAlert, description: "Report a fall, medication error, needle-stick or near miss", permission: "quality.incidents.report" },
      { href: "/quality/incidents", label: "Incidents", icon: TriangleAlert, description: "Review incidents: RCA and corrective actions", permission: "quality.read" },
      { href: "/quality/indicators", label: "Indicators", icon: TrendingUp, description: "NABH indicators: monthly values and trend", permission: "quality.read" },
      { href: "/quality/audits", label: "Audits", icon: ListChecks, description: "Checklists and audits with compliance", permission: "quality.read" },
    ],
  },
  {
    // Insurance (pre-auths, claims, TPAs) sits with billing: the same desk settles both.
    label: "Billing",
    items: [
      { href: "/billing", label: "Bills", icon: Receipt, description: "Patient bills, what is paid and what is due", permission: "billing.read" },
      { href: "/billing/payments", label: "Receipts", icon: Wallet, description: "Payments, deposits, refunds and the day's collection", permission: "billing.read" },
      { href: "/insurance/preauths", label: "Pre-auths", icon: FileCheck2, description: "TPA pre-authorisations for admissions, queries and enhancements", permission: "insurance.read", section: "Insurance" },
      { href: "/insurance/claims", label: "Claims", icon: FileText, description: "Claims on final bills, their age and settlement", permission: "insurance.read", section: "Insurance" },
      { href: "/insurance/policies", label: "Patient policies", icon: ShieldPlus, description: "A patient's insurance policies", permission: "insurance.read", section: "Insurance" },
      { href: "/insurance", label: "Insurers and TPAs", icon: Building2, description: "Insurers, TPAs, corporate and scheme payers", permission: "insurance.read", section: "Insurance" },
      { href: "/settings/services", label: "Price list", icon: ReceiptText, description: "What the hospital charges for, and how much (read-only)", permission: "settings.read", section: "Prices and setup" },
      { href: "/billing/tariffs", label: "Tariffs", icon: Tags, description: "Rate lists for cash, corporate, insurance and scheme patients", permission: "billing.read", section: "Prices and setup" },
      { href: "/billing/corporates", label: "Corporate clients", icon: Briefcase, description: "Companies that pay for their staff, and their credit terms", permission: "billing.read", section: "Prices and setup" },
      { href: "/billing/packages", label: "Packages", icon: PackageOpen, description: "Fixed-price surgeries and bundles, applied to draft bills", permission: "billing.read", section: "Prices and setup" },
      { href: "/billing/approvals", label: "Approvals", icon: ShieldCheck, description: "Refund requests and discounted bills waiting for an approver", anyPermission: ["billing.refunds.approve", "billing.discount.approve"] },
    ],
  },
  {
    label: "Accounts",
    items: [
      { href: "/accounts", label: "Chart of accounts", icon: BookOpen, description: "Account groups and ledgers", permission: "accounts.read" },
      { href: "/accounts/vouchers", label: "Vouchers", icon: FileText, description: "Receipts, payments, journals and contra entries", permission: "accounts.read" },
      { href: "/accounts/trial-balance", label: "Trial balance", icon: Scale, description: "Ledger balances as on a date, and the Tally export", permission: "accounts.read" },
      { href: "/accounts/pharmacy", label: "Pharmacy postings", icon: Pill, description: "Pharmacy documents posted to the books, and what is still pending", permission: "accounts.read" },
      { href: "/accounts/day-end", label: "Day-end posting", icon: CalendarCheck, description: "Post a day's billing to the books, and the day book", permission: "accounts.read" },
    ],
  },
  {
    label: "Reports",
    items: [
      { href: "/reports", label: "Reports", icon: BarChart3, description: "Daily summary, revenue, beds, pharmacy and dues, with Excel export", permission: "reports.read" },
      { href: "/mis", label: "MIS dashboard", icon: Gauge, description: "Hospital KPIs against the previous period, doctor performance, disease statistics", permission: "mis.read" },
    ],
  },
  {
    label: "Staff and access",
    items: [
      { href: "/staff", label: "Staff", icon: Stethoscope, description: "Doctors, nurses and everyone else: profile, login, roles, schedules, fees and leave", permission: "staff.read" },
      { href: "/settings/users", label: "Users", icon: UserCog, description: "Login accounts, their roles, and who is logged in", permission: "users.read" },
      { href: "/settings/roles", label: "Roles", icon: ShieldCheck, description: "What each role can see and do", permission: "roles.read" },
      { href: "/settings/audit-log", label: "Audit log", icon: ScrollText, description: "Who did what, and when", permission: "audit.read" },
    ],
  },
  {
    label: "HR",
    items: [
      { href: "/hr/me", label: "My attendance", icon: Fingerprint, description: "Check in and out, your month, apply for leave", permission: "hr.attendance.self" },
      { href: "/hr/roster", label: "Duty roster", icon: CalendarClock, description: "Shifts and the weekly roster by department", permission: "hr.read" },
      { href: "/hr/attendance", label: "Attendance", icon: CalendarDays, description: "Mark check-in and check-out, monthly view per staff", permission: "hr.read" },
      { href: "/hr/leave", label: "Leave", icon: CalendarOff, description: "Leave applications to approve, leave types", permission: "hr.read" },
      { href: "/hr/credentials", label: "Credentials", icon: IdCard, description: "Licences and registrations, and what expires soon", permission: "hr.read" },
      { href: "/hr/payroll", label: "Payroll", icon: Wallet, description: "Salary structures, monthly payroll runs and payslips", permission: "hr.payroll.read" },
    ],
  },
  {
    label: "Hospital setup",
    items: [
      { href: "/settings/hospital", label: "Hospital profile", icon: Building2, description: "Name, address, phone and registration details", permission: "settings.hospital.update" },
      { href: "/settings/departments", label: "Departments", icon: Layers, description: "Clinical and support departments", permission: "settings.read" },
      { href: "/settings/taxes", label: "Taxes", icon: Percent, description: "GST and other rates on bills", permission: "settings.read" },
      { href: "/settings/id-formats", label: "ID formats", icon: Hash, description: "How MRNs and bill numbers are made", permission: "settings.read" },
      { href: "/diet/types", label: "Diet types", icon: Salad, description: "Diets that can be ordered and their daily charge", permission: "diet.masters.manage" },
      { href: "/diet/pantry/menu", label: "Pantry menu", icon: Coffee, description: "Pantry items, prices and the diets they suit", permission: "diet.pantry.manage" },
      { href: "/lab/tests", label: "Test master", icon: ListOrdered, description: "Catalog of tests, specimens and normal ranges", permission: "lab.tests.manage" },
      { href: "/beds/setup", label: "Bed setup", icon: Layers, description: "Configure wards, rooms, bed units and tariffs", permission: "beds.manage" },
      { href: "/ot/theatres", label: "OT setup", icon: Wrench, description: "Operation theatres that can be booked", permission: "ot.theatres.manage" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/sysadmin", label: "System status", icon: Server, description: "Versions, database, migrations, service switches and backups", permission: "sysadmin.read" },
      { href: "/sysadmin/announcements", label: "Announcements", icon: Megaphone, description: "Banners and maintenance notices shown to staff", permission: "sysadmin.announcements.manage" },
      { href: "/sysadmin/backups", label: "Backups", icon: DatabaseBackup, description: "Backup runs and restore tests recorded by IT", permission: "sysadmin.read" },
      { href: "/ai", label: "AI usage", icon: Sparkles, description: "Uses of the AI helpers per day, tokens and failures", permission: "ai.usage.read" },
    ],
  },
];

// Each role's main work, as sidebar group labels in order. These groups come right after Home
// for that role (front desk sees Front desk first); roles not listed keep the usual order.
// After the role's own work come the groups it uses next, then everything else in the usual order.
export const ROLE_HOME_GROUPS: Record<string, string[]> = {
  front_desk: ["Front desk", "Patients", "Billing", "Patient relations"],
  doctor: ["Patients", "In-patient care", "Emergency", "Diagnostics", "Pharmacy"],
  nurse: ["In-patient care", "Emergency", "Wards and beds", "Diagnostics", "Pharmacy", "Patients"],
  ambulance_dispatch: ["Emergency"],
  crm: ["Patient relations", "Front desk", "Patients"],
  billing: ["Billing", "Patients", "Front desk", "Accounts"],
  accountant: ["Accounts", "Billing", "Pharmacy", "Store", "Reports"],
  insurance_desk: ["Billing", "Patients", "In-patient care"],
  pharmacist: ["Pharmacy", "Patients", "Store", "Billing", "In-patient care", "Reports"],
  lab: ["Diagnostics", "Patients", "Store"],
  lab_supervisor: ["Diagnostics", "Patients"],
  radiology: ["Diagnostics", "Patients"],
  pharmacy_manager: ["Pharmacy", "Store", "Reports"],
  billing_supervisor: ["Billing", "Patients", "Front desk", "Accounts"],
  cssd: ["In-patient care", "Equipment", "Store"],
  blood_bank: ["Diagnostics", "Patients", "Emergency"],
  dietitian: ["Wards and beds", "In-patient care", "Patients"],
  mortuary: ["Emergency", "Patients"],
  store: ["Store", "Pharmacy", "Equipment", "Accounts"],
  housekeeping: ["Wards and beds", "Equipment"],
  biomedical: ["Equipment", "Store", "Quality"],
  management: ["Reports", "Quality", "Accounts", "Billing", "Patients"],
  hr: ["HR", "Staff and access", "Reports"],
  quality_manager: ["Quality", "Reports", "Patients"],
  it_admin: ["System", "Staff and access", "Hospital setup"],
};

// Home first, then the user's main groups (across all their roles, in role order), then the rest
// in the usual order.
export function orderNavigation<G extends NavGroup>(groups: G[], roleKeys: readonly string[]): G[] {
  const main = [...new Set(roleKeys.flatMap((key) => ROLE_HOME_GROUPS[key] ?? []))];
  const rank = (group: G) => (group.label === undefined ? -1 : main.includes(group.label) ? main.indexOf(group.label) : main.length);
  return groups.map((group, index) => ({ group, index })).sort((a, b) => rank(a.group) - rank(b.group) || a.index - b.index).map((x) => x.group);
}

// Pages opened from one inpatient stay belong to "Admitted patients" in the sidebar, not to the
// module they live in, so the highlight and the open group stay put while staff work on a stay.
const STAY_PAGES = /^\/(nursing\/handover|nursing\/intake-output|icu|diet\/admissions)\/[^/]+/;

// The sidebar link a path belongs to when it is not the link's own page (undefined otherwise).
export function navOwnerHref(pathname: string): string | undefined {
  return STAY_PAGES.test(pathname) ? "/ipd" : undefined;
}

// Permissions nearly every role holds. A group whose only open links need these (Quality with
// "Report incident", HR with "My attendance", Staff and access with the staff list) would show
// for everyone, so it stays hidden; those links live in the account menu instead.
export const UNIVERSAL_PERMISSIONS: ReadonlySet<string> = new Set(["settings.read", "staff.read", "quality.incidents.report", "hr.attendance.self", "hr.leave.apply"]);

// Whether these permissions open a menu item: its one permission, any of its alternatives, or none needed.
export function canOpen(item: Pick<NavItem, "permission" | "anyPermission">, permissions: ReadonlySet<string>): boolean {
  if (item.anyPermission) return item.anyPermission.some((p) => permissions.has(p));
  return !item.permission || permissions.has(item.permission);
}

// The groups (with only the links the user may open) in sidebar order. A group is kept only when
// at least one open link needs a permission that is not universal, or the user searches for it.
export function visibleNavigation<G extends NavGroup>(groups: G[], permissions: ReadonlySet<string>, keepSelfService = false): G[] {
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => canOpen(item, permissions)) }))
    .filter((group) => group.items.length > 0 && (keepSelfService || group.label === undefined || group.items.some((i) => i.anyPermission || !i.permission || !UNIVERSAL_PERMISSIONS.has(i.permission))));
}
