/**
 * TRUFOCUS STUDIO ERP — PHASE 3A WORK ORDER MAPPER
 * 
 * Deconstructs monolithic legacy work orders into Phase 2A relational entities:
 * 1. work_orders (core table)
 * 2. work_order_events (schedule & service items)
 * 3. work_order_deliverables (checklist milestones)
 * 4. staff_assignments (crew & lead assignments)
 * 
 * Performs foreign key validation and orphan record detection (ETL-05).
 */

import crypto from 'crypto';

function generateDeterministicId(namespace, ...parts) {
  const input = `${namespace}:${parts.join(':')}`;
  const hash = crypto.createHash('sha256').update(input).digest('hex');
  return [
    hash.substring(0, 8),
    hash.substring(8, 12),
    '4' + hash.substring(13, 16),
    '8' + hash.substring(17, 20),
    hash.substring(20, 32)
  ].join('-');
}

/**
 * Normalizes work order status to Phase 2A enum values.
 */
function normalizeWorkOrderStatus(status) {
  if (!status) return 'draft';
  const s = String(status).toLowerCase();
  if (['draft', 'in_draft', 'is_draft'].includes(s)) return 'draft';
  if (['confirmed', 'booked', 'active'].includes(s)) return 'confirmed';
  if (['in_progress', 'progress', 'editing'].includes(s)) return 'in_progress';
  if (['completed', 'delivered', 'closed'].includes(s)) return 'completed';
  if (['cancelled', 'rejected'].includes(s)) return 'cancelled';
  return 'confirmed';
}

/**
 * Normalizes payment status to Phase 2A enum values.
 */
function normalizePaymentStatus(status) {
  if (!status) return 'pending';
  const s = String(status).toLowerCase();
  if (['pending', 'unpaid'].includes(s)) return 'pending';
  if (['advance_received', 'advance'].includes(s)) return 'advance_received';
  if (['partially_paid', 'partial'].includes(s)) return 'partially_paid';
  if (['fully_paid', 'paid', 'completed'].includes(s)) return 'fully_paid';
  return 'pending';
}

/**
 * Maps legacy work orders into relational records.
 */
export function mapWorkOrders({
  rawWorkOrders = [],
  customerResolver = null,
  tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001'
} = {}) {
  const mappedOrders = [];
  const mappedEvents = [];
  const mappedDeliverables = [];
  const mappedAssignments = [];
  const anomalies = [];

  const metrics = {
    total_raw_orders: rawWorkOrders.length,
    valid_mapped_orders: 0,
    orphan_orders: 0,
    total_events_extracted: 0,
    total_deliverables_extracted: 0,
    total_staff_assignments_extracted: 0,
    validation_anomalies: 0
  };

  for (const raw of rawWorkOrders) {
    const legacyId = raw.id || `wo_unknown_${Math.random()}`;
    const workOrderId = generateDeterministicId('wo', tenantId, legacyId);

    // 1. Resolve Customer Foreign Key
    let customer = null;
    if (customerResolver && typeof customerResolver.getCustomerForWorkOrder === 'function') {
      customer = customerResolver.getCustomerForWorkOrder(raw.id);
    }
    if (!customer && customerResolver && typeof customerResolver.getCustomerByPhone === 'function' && raw.mobile) {
      customer = customerResolver.getCustomerByPhone(raw.mobile);
    }

    const isOrphan = !customer;
    if (isOrphan) {
      metrics.orphan_orders++;
      anomalies.push({
        work_order_id: legacyId,
        type: 'ORPHAN_WORK_ORDER',
        severity: 'CRITICAL',
        message: `Work Order ${raw.work_order_number || legacyId} has no verifiable customer linkage (Customer: '${raw.customer_name || 'N/A'}', Phone: '${raw.mobile || 'N/A'}')`
      });
    }

    // Parse financial values
    const payment = raw.payment || {};
    const packageAmount = Number(payment.package_amount || 0);
    const discountAmount = Number(payment.discount_amount || 0);
    const gstAmount = Number(payment.gst_amount || 0);
    const netAmount = Number(payment.net_amount || (packageAmount - discountAmount + gstAmount));
    const amountReceived = Number(payment.amount_received || 0);
    const balanceAmount = Number(payment.balance_amount || (netAmount - amountReceived));

    const workOrderRecord = {
      id: workOrderId,
      legacy_id: legacyId,
      tenant_id: tenantId,
      customer_id: customer ? customer.id : null,
      work_order_number: raw.work_order_number || `WO-${legacyId.slice(-6)}`,
      project_name: raw.project_name || `${raw.customer_name || 'Project'}'s Shoot`,
      event_type: raw.event_type || 'Photography',
      status: normalizeWorkOrderStatus(raw.status),
      booking_date: raw.booking_date || (raw.created_at ? raw.created_at.slice(0, 10) : null),
      venue: raw.venue || null,
      city: raw.city || null,
      contract_status: raw.contract_status || (raw.contract_accepted_at ? 'signed' : 'pending'),
      contract_url: raw.contract_url || null,
      contract_accepted_at: raw.contract_accepted_at || null,
      notes: raw.notes || null,
      special_instructions: raw.special_instructions || null,
      package_amount: packageAmount.toFixed(2),
      discount_amount: discountAmount.toFixed(2),
      gst_amount: gstAmount.toFixed(2),
      net_amount: netAmount.toFixed(2),
      advance_paid: amountReceived.toFixed(2),
      balance_due: balanceAmount.toFixed(2),
      payment_status: normalizePaymentStatus(raw.payment_status || payment.payment_status),
      is_orphan: isOrphan,
      created_at: raw.created_at || new Date().toISOString(),
      updated_at: raw.updated_at || raw.created_at || new Date().toISOString()
    };

    mappedOrders.push(workOrderRecord);
    metrics.valid_mapped_orders++;

    // 2. Unbundle Events
    const rawEvents = Array.isArray(raw.events) ? raw.events : [];
    for (let i = 0; i < rawEvents.length; i++) {
      const ev = rawEvents[i];
      const evLegacyId = ev.id || `ev_${i}`;
      const eventId = generateDeterministicId('event', workOrderId, evLegacyId);

      const eventRecord = {
        id: eventId,
        work_order_id: workOrderId,
        tenant_id: tenantId,
        title: ev.title || ev.name || `Event ${i + 1}`,
        event_type: ev.event_type || ev.type || raw.event_type || 'Event',
        event_date: ev.date || ev.event_date || null,
        start_time: ev.start_time || null,
        end_time: ev.end_time || null,
        venue: ev.venue || raw.venue || null,
        services: Array.isArray(ev.services) ? ev.services : (ev.service ? [ev.service] : []),
        crew: Array.isArray(ev.crew) ? ev.crew : [],
        notes: ev.notes || null,
        created_at: workOrderRecord.created_at
      };

      mappedEvents.push(eventRecord);
      metrics.total_events_extracted++;

      // Unbundle Crew / Staff Assignments
      if (Array.isArray(ev.crew)) {
        for (let cIdx = 0; cIdx < ev.crew.length; cIdx++) {
          const crewMember = ev.crew[cIdx];
          const staffName = typeof crewMember === 'string' ? crewMember : (crewMember.name || crewMember.employee_name || 'Staff');
          const staffRole = typeof crewMember === 'object' ? (crewMember.role || crewMember.job_role || 'Photographer') : 'Crew';
          const assignId = generateDeterministicId('assign', eventId, staffName, String(cIdx));

          mappedAssignments.push({
            id: assignId,
            tenant_id: tenantId,
            work_order_id: workOrderId,
            event_id: eventId,
            staff_name: staffName,
            role: staffRole,
            notes: typeof crewMember === 'object' ? crewMember.notes : null
          });
          metrics.total_staff_assignments_extracted++;
        }
      }
    }

    // 3. Unbundle Deliverables
    const rawDeliverables = Array.isArray(raw.deliverables) ? raw.deliverables : [];
    for (let dIdx = 0; dIdx < rawDeliverables.length; dIdx++) {
      const del = rawDeliverables[dIdx];
      const delLegacyId = del.id || `del_${dIdx}`;
      const delId = generateDeterministicId('deliv', workOrderId, delLegacyId);

      const delivRecord = {
        id: delId,
        work_order_id: workOrderId,
        tenant_id: tenantId,
        title: del.title || del.name || del.deliverable_name || `Deliverable ${dIdx + 1}`,
        deliverable_type: del.type || del.category || 'photos',
        status: del.status || (del.is_completed ? 'completed' : 'pending'),
        due_date: del.target_date || del.due_date || raw.final_delivery_date || null,
        completed_at: del.completed_date || del.completed_at || null,
        notes: del.notes || null,
        created_at: workOrderRecord.created_at
      };

      mappedDeliverables.push(delivRecord);
      metrics.total_deliverables_extracted++;
    }
  }

  // Sort all records deterministically by id
  mappedOrders.sort((a, b) => a.id.localeCompare(b.id));
  mappedEvents.sort((a, b) => a.id.localeCompare(b.id));
  mappedDeliverables.sort((a, b) => a.id.localeCompare(b.id));
  mappedAssignments.sort((a, b) => a.id.localeCompare(b.id));

  return {
    metrics,
    workOrders: mappedOrders,
    workOrderEvents: mappedEvents,
    workOrderDeliverables: mappedDeliverables,
    staffAssignments: mappedAssignments,
    anomalies
  };
}
