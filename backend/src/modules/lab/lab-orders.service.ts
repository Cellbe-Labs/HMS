import { businessRule, conflict, notFound } from '../../common/errors.ts';
import { toPage } from '../../common/pagination.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { prisma, type Db } from '../../database/client.ts';
import { auditService, diffChanges } from '../../audit/index.ts';
import { billingService } from '../billing/index.ts';
import { ipdService } from '../ipd/index.ts';
import { patientsService } from '../patients/index.ts';
import { settingsService } from '../settings/index.ts';
import { usersService } from '../auth/index.ts';
import { staffService } from '../staff/index.ts';
import { labRepository as repo } from './lab.repository.ts';
import { stamp, scope, canSeeUnverified, currentResults, orderForUpdate, outsourceSummary, outsourceDetail, isCritical } from './lab-helpers.ts';
import type { CancelLabOrderInput, CollectSampleInput, CreateLabOrderInput, ListLabOrdersQuery } from './lab.schemas.ts';

// An inpatient order goes on the admission's running bill, inside the ordering transaction, priced
// on the bill's tariff by billing. A final bill (or a stay without one) leaves the order uncharged
// with a note, so the tests are never held up by billing.
async function chargeRunningBill(ctx: AuthedContext, patientId: string, admissionId: string, serviceIds: string[], orderNumber: string, tx: Db) {
  const running = await ipdService.runningBillFor(ctx, patientId, tx);
  if (!running) return { billId: null, chargeNote: 'The admission has no running bill. Add the tests to the bill by hand.' };
  if ((await billingService.runningBill(ctx, running.billId, tx)).status !== 'DRAFT') {
    return { billId: null, chargeNote: 'The running bill is already final. Add the tests to a new bill.' };
  }
  for (const serviceId of serviceIds) {
    await billingService.addCharge(ctx, { patientId, admissionId, serviceId, quantity: 1, note: `Lab order ${orderNumber}`, source: 'LAB' }, tx);
  }
  return { billId: running.billId, chargeNote: null };
}

export const labOrdersService = {
  async listOrders(ctx: AuthedContext, query: ListLabOrdersQuery) {
    if (query.patientId) {
      await auditService.record(ctx, {
        action: 'read',
        entity: 'lab_order',
        entityId: query.patientId,
        patientId: query.patientId,
        summary: 'Viewed patient lab orders list',
      });
    }

    // A search also finds the patient by name or MRN, besides the order and sample numbers.
    const matches = query.search ? await patientsService.search(ctx, { search: query.search, page: 1, pageSize: 50, sort: undefined }) : null;
    const { rows, total } = await repo.listOrders(ctx.user.branchId, query, matches ? matches.data.map((p) => p.id) : undefined);
    const patientIds = rows.map((r) => r.patientId);
    const doctorIds = rows.map((r) => r.orderingDoctorId).filter((id): id is string => Boolean(id));

    const [patients, doctorNames] = await Promise.all([
      patientsService.briefs(ctx, patientIds),
      staffService.names(ctx, doctorIds),
    ]);

    // Order status only (front desk): no doctor, no result flags, no outside-lab detail.
    const statusOnly = !ctx.user.permissions.has('lab.read');
    const data = rows.map((row) => {
      const p = patients.get(row.patientId);
      const doctorName = row.orderingDoctorId && !statusOnly ? doctorNames.get(row.orderingDoctorId) ?? null : null;
      // Flags say something about the result, so they stay hidden outside the lab until verified.
      const visible = !statusOnly && (canSeeUnverified(ctx) || row.status === 'VERIFIED');
      const results = visible ? currentResults(row.results) : [];

      return {
        id: row.id,
        orderNumber: row.orderNumber,
        patientId: row.patientId,
        patientName: p?.fullName ?? 'Unknown patient',
        uhid: p?.mrn ?? '',
        orderingDoctorId: statusOnly ? null : row.orderingDoctorId,
        orderingDoctorName: doctorName,
        source: row.source,
        sourceId: statusOnly ? null : row.sourceId,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
        verifiedAt: row.verifiedAt?.toISOString() ?? null,
        billId: row.billId,
        itemCount: row.items.length,
        hasAbnormal: results.some((r) => r.flag && r.flag !== 'NORMAL'),
        hasCritical: results.some((r) => isCritical(r.flag)),
        ...(statusOnly ? { outsourcedCount: 0, outsourceOverdue: false } : outsourceSummary(row.items)),
      };
    });

    return toPage(data, total, query);
  },

  async getOrder(ctx: AuthedContext, id: string) {
    const order = await repo.findOrderById(ctx.user.branchId, id);
    if (!order) throw notFound('Lab order');

    await auditService.record(ctx, {
      action: 'read',
      entity: 'lab_order',
      entityId: order.id,
      patientId: order.patientId,
      summary: `Viewed lab order ${order.orderNumber}`,
    });

    // Results are not visible outside the lab until verified.
    const allowUnverified = canSeeUnverified(ctx) || order.status === 'VERIFIED';

    const [patient, doctorNames, userNames] = await Promise.all([
      patientsService.brief(ctx, order.patientId),
      order.orderingDoctorId ? staffService.names(ctx, [order.orderingDoctorId]) : new Map<string, string>(),
      usersService.names(ctx, [
        ...order.items.flatMap((i) => i.results.map((r) => r.enteredBy)),
        ...order.items.map((i) => i.sample?.collectedBy).filter((id): id is string => Boolean(id)),
        ...order.items.flatMap((i) => [i.outsourcedBy, i.outsourceReceivedBy, i.outsideReportUploadedBy]).filter((id): id is string => Boolean(id)),
      ]),
    ]);

    const sampleMap = new Map<string, { id: string; sampleNumber: string; sampleType: string; collectedAt: string; collectedBy?: { id: string; name: string } | null }>();
    for (const item of order.items) {
      if (item.sample && !sampleMap.has(item.sample.id)) {
        sampleMap.set(item.sample.id, {
          id: item.sample.id,
          sampleNumber: item.sample.sampleNumber,
          sampleType: item.sample.sampleType,
          collectedAt: item.sample.collectedAt.toISOString(),
          collectedBy: item.sample.collectedBy
            ? { id: item.sample.collectedBy, name: userNames.get(item.sample.collectedBy) ?? 'Staff' }
            : null,
        });
      }
    }

    // Sample types still to collect: a panel of blood and urine tests is collected in two steps.
    const waitingItems = order.items.filter((i) => i.status === 'ORDERED');
    const waitingTests = waitingItems.length ? await repo.findTestsByIds(ctx.user.branchId, [...new Set(waitingItems.map((i) => i.testId))]) : [];
    const pendingSampleTypes = [...new Set(waitingTests.map((t) => t.sampleType))];

    const visibleOrderResults = allowUnverified ? currentResults(order.results) : [];
    const valueById = new Map(order.results.map((r) => [r.id, r.value]));

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      patientId: order.patientId,
      patientName: patient?.fullName ?? 'Unknown patient',
      uhid: patient?.mrn ?? '',
      orderingDoctorId: order.orderingDoctorId,
      orderingDoctorName: order.orderingDoctorId ? doctorNames.get(order.orderingDoctorId) ?? null : null,
      source: order.source,
      sourceId: order.sourceId,
      status: order.status,
      createdAt: order.createdAt.toISOString(),
      verifiedAt: order.verifiedAt?.toISOString() ?? null,
      billId: order.billId,
      chargeNote: order.chargeNote ?? null,
      itemCount: order.items.length,
      hasAbnormal: visibleOrderResults.some((r) => r.flag && r.flag !== 'NORMAL'),
      hasCritical: visibleOrderResults.some((r) => isCritical(r.flag)),
      ...outsourceSummary(order.items),
      version: order.version,
      patient: {
        gender: patient.gender,
        dateOfBirth: patient.dateOfBirth,
        phone: patient.phone,
      },
      cancelReason: order.cancelReason,
      cancelledAt: order.cancelledAt?.toISOString() ?? null,
      samples: Array.from(sampleMap.values()),
      pendingSampleTypes,
      items: order.items.map((item) => {
        // Only the results in force; replaced ones stay in the table as history.
        const visibleResults = allowUnverified ? currentResults(item.results) : [];

        return {
          id: item.id,
          testId: item.testId,
          serviceId: item.serviceId,
          testName: item.testName,
          sampleId: item.sampleId,
          sampleNumber: item.sample?.sampleNumber ?? null,
          status: item.status,
          packageId: item.packageId,
          packageName: item.packageName,
          outsource: outsourceDetail(item, userNames),
          results: visibleResults.map((r) => ({
            id: r.id,
            orderItemId: r.orderItemId,
            parameterId: r.parameterId,
            parameterName: r.parameterName,
            value: r.value,
            numericValue: r.numericValue,
            unit: r.unit,
            referenceRange: r.referenceRange,
            flag: r.flag,
            notes: r.notes,
            isCorrected: r.isCorrected,
            correctionReason: r.correctionReason,
            previousValue: r.isCorrected && r.previousResultId ? valueById.get(r.previousResultId) ?? null : null,
            enteredAt: r.enteredAt.toISOString(),
            enteredBy: r.enteredBy ? { id: r.enteredBy, name: userNames.get(r.enteredBy) ?? 'Staff' } : null,
          })),
        };
      }),
    };
  },

  // A package is billed as its own service (one line, one price); its tests become order items
  // marked with the package. A test ordered on its own as well as in a package is done and billed
  // once, as part of the package.
  async createOrder(ctx: AuthedContext, input: CreateLabOrderInput) {
    const patient = await patientsService.brief(ctx, input.patientId);
    if (patient.deceasedAt) throw businessRule('PATIENT_DECEASED', 'This patient has died. Lab tests cannot be ordered.');
    const packageIds = [...new Set(input.packageIds)];
    const packages = await repo.findPackagesByIds(ctx.user.branchId, packageIds);
    if (packages.length !== packageIds.length) throw notFound('One or more selected lab packages');
    if (packages.some((p) => !p.isActive)) {
      throw businessRule('PACKAGE_INACTIVE', 'One of the selected lab packages is no longer offered.');
    }

    const fromPackage = new Map<string, string>();
    for (const pkg of packages) for (const t of pkg.tests) if (!fromPackage.has(t.testId)) fromPackage.set(t.testId, pkg.id);
    const singleTestIds = [...new Set(input.testIds)].filter((id) => !fromPackage.has(id));
    const testIds = [...fromPackage.keys(), ...singleTestIds];

    const tests = await repo.findTestsByIds(ctx.user.branchId, testIds);
    if (tests.length !== testIds.length) {
      throw notFound('One or more selected lab tests');
    }
    if (tests.some((t) => !t.isActive)) {
      throw businessRule('TEST_INACTIVE', 'One of the selected lab tests is no longer offered.');
    }
    const testById = new Map(tests.map((t) => [t.id, t]));

    const services = await settingsService.pricedServices(ctx, [...tests.map((t) => t.serviceId), ...packages.map((p) => p.serviceId)]);
    if (packages.some((p) => !services.get(p.serviceId)?.isActive)) {
      throw businessRule('PACKAGE_INACTIVE', 'The price of one of the selected lab packages is no longer in the service master.');
    }
    const packageById = new Map(packages.map((p) => [p.id, p]));
    const billedServiceIds = [...packages.map((p) => p.serviceId), ...singleTestIds.map((id) => testById.get(id)!.serviceId)];

    // A doctor who orders without picking one is the ordering doctor. Anyone else ordering for an
    // admitted patient orders for the admitting doctor, who then hears of critical results.
    const orderingDoctorId =
      input.orderingDoctorId ??
      ((await staffService.isDoctorLogin(ctx, ctx.user.id)) ? null : await ipdService.admittingDoctorStaffId(ctx, input.patientId)) ??
      (await staffService.staffIdForUser(ctx, ctx.user.id));
    const orderId = await prisma.$transaction(async (tx) => {
      const orderNumber = await settingsService.nextId(ctx, 'lab_order', tx);

      let billId: string | null = null;
      let chargeNote: string | null = null;
      if (input.source === 'IPD') {
        const admissionId = await ipdService.openAdmissionId(ctx, input.patientId, tx);
        if (!admissionId) throw businessRule('NOT_ADMITTED', `${patient.fullName} is not admitted. Order the tests as a walk-in.`);
        ({ billId, chargeNote } = await chargeRunningBill(ctx, input.patientId, admissionId, billedServiceIds, orderNumber, tx));
      } else if (input.source === 'WALK_IN') {
        billId = await billingService.createVisitBill(
          ctx,
          {
            patientId: input.patientId,
            note: `Lab order ${orderNumber}`,
            fee: null,
            serviceIds: billedServiceIds,
          },
          tx,
        );
      }

      const order = await repo.createOrder(
        {
          ...scope(ctx),
          ...stamp(ctx),
          orderNumber,
          patientId: input.patientId,
          source: input.source,
          sourceId: input.sourceId,
          orderingDoctorId,
          status: 'ORDERED',
          billId,
          chargeNote,
        },
        testIds.map((testId) => {
          const t = testById.get(testId)!;
          const pkg = fromPackage.has(testId) ? packageById.get(fromPackage.get(testId)!)! : null;
          return {
            hospitalId: ctx.user.hospitalId,
            branchId: ctx.user.branchId,
            testId: t.id,
            serviceId: t.serviceId,
            testName: services.get(t.serviceId)?.name ?? 'Lab test',
            packageId: pkg?.id ?? null,
            packageName: pkg ? services.get(pkg.serviceId)?.name ?? 'Lab package' : null,
            status: 'ORDERED' as const,
            createdBy: ctx.user.id,
            updatedBy: ctx.user.id,
          };
        }),
        tx,
      );

      const packageNote = packages.length > 0 ? ` with package ${packages.map((p) => services.get(p.serviceId)?.name ?? 'Lab package').join(', ')}` : '';
      await auditService.record(
        ctx,
        { action: 'create', entity: 'lab_order', entityId: order.id, patientId: input.patientId, summary: `Placed lab order ${orderNumber}${packageNote}${chargeNote ? `. Not charged: ${chargeNote}` : input.source === 'IPD' ? '. Charged to the running bill' : ''}` },
        tx,
      );
      return order.id;
    });

    // Read after commit, so the response shows what was saved.
    return labOrdersService.getOrder(ctx, orderId);
  },

  async cancelOrder(ctx: AuthedContext, id: string, input: CancelLabOrderInput) {
    const cancelled = await prisma.$transaction(async (tx) => {
      const order = await orderForUpdate(ctx, id, input.version, tx);
      if (order.status !== 'ORDERED') {
        throw conflict('An order cannot be cancelled once its sample has been collected.');
      }

      await repo.updateOrder(
        id,
        { status: 'CANCELLED', cancelReason: input.reason, cancelledAt: new Date(), cancelledBy: ctx.user.id, updatedBy: ctx.user.id },
        input.version,
        tx,
      );
      await repo.updateOrderItemsStatus(id, 'CANCELLED', tx);
      await auditService.record(
        ctx,
        { action: 'update', entity: 'lab_order', entityId: id, patientId: order.patientId, summary: `Cancelled lab order ${order.orderNumber}: ${input.reason}` },
        tx,
      );
      return order;
    });
    // A walk-in order's own draft bill goes with it, so the patient is not asked to pay for tests
    // never done. A bill already final or paid stays for the billing desk to refund or cancel.
    if (cancelled.source === 'WALK_IN' && cancelled.billId) {
      const bill = await billingService.runningBill(ctx, cancelled.billId);
      if (bill.status === 'DRAFT' && bill.paidMinor === 0) {
        await billingService.cancelBill(ctx, cancelled.billId, { reason: `Lab order ${cancelled.orderNumber} cancelled: ${input.reason}`, version: bill.version });
      }
    }
    return labOrdersService.getOrder(ctx, id);
  },

  // One sample covers only the tests that need that sample type. A panel of blood and urine tests
  // is collected in two steps; the order stays open for collection until every test has its sample.
  async collectSample(ctx: AuthedContext, id: string, input: CollectSampleInput) {
    await prisma.$transaction(async (tx) => {
      const order = await orderForUpdate(ctx, id, input.version, tx);
      const waiting = order.items.filter((i) => i.status === 'ORDERED');
      if ((order.status !== 'ORDERED' && order.status !== 'COLLECTED') || waiting.length === 0) {
        throw conflict('The sample for this order has already been collected, or the order was cancelled.');
      }
      const tests = new Map((await repo.findTestsByIds(ctx.user.branchId, [...new Set(waiting.map((i) => i.testId))], tx)).map((t) => [t.id, t]));
      const covered = waiting.filter((i) => (tests.get(i.testId)?.sampleType ?? input.sampleType) === input.sampleType);
      if (covered.length === 0) {
        const needs = [...new Set(waiting.map((i) => tests.get(i.testId)?.sampleType).filter(Boolean))].join(', ');
        throw businessRule('WRONG_SAMPLE_TYPE', `No test still waiting on this order needs a ${input.sampleType} sample. Still to collect: ${needs}.`);
      }

      const sampleNumber = await settingsService.nextId(ctx, 'lab_sample', tx);
      await repo.createSample(
        { ...scope(ctx), ...stamp(ctx), sampleNumber, sampleType: input.sampleType, collectedBy: ctx.user.id, collectedAt: new Date() },
        covered.map((i) => i.id),
        tx,
      );
      await repo.updateOrder(id, { status: 'COLLECTED', updatedBy: ctx.user.id }, input.version, tx);
      await auditService.record(
        ctx,
        { action: 'update', entity: 'lab_order', entityId: id, patientId: order.patientId, summary: `Collected ${input.sampleType} sample (${sampleNumber}) for lab order ${order.orderNumber}` },
        tx,
      );
    });
    return labOrdersService.getOrder(ctx, id);
  },
};
