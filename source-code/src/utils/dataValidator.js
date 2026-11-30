/** @import { InputData, ModelParameters, ValidationIssue, ValidationReport } from '../types' */
/**
 * Validation engine: checks logical errors, integrity issues and rule conflicts before the
 * optimization runs. Uses the same model helpers as the engine (expected people on site,
 * available seats, floors, department rules) so that both always agree.
 */
import { BUSINESS_FAMILIES, DAYS_OF_WEEK } from '../types.js';
import {
  bookableSeats,
  floorKey,
  isAllocatable,
  isIbZone,
  isMeetingRoom,
  normalizeName,
  normalizeParameters,
  requestedDays,
  resolveModel,
  zoneAllowsUnit,
} from '../engine/model.js';
/** @type {string[]} */ const VALID_DAYS = [...DAYS_OF_WEEK];
/**
 * @param {InputData | null | undefined} data
 * @param {Partial<ModelParameters> | null} [parameters]
 * @returns {ValidationReport}
 */
export function validateOptimizationData(data, parameters) {
  /** @type {ValidationIssue[]} */ const issues = [];
  const emptySummary = {
    totalZones: 0,
    totalTeams: 0,
    totalConstraints: 0,
    totalCapacity: 0,
    totalHeadcount: 0,
    totalEffectiveVolume: 0,
    maxZoneCapacity: 0,
    ibZonesCount: 0,
    ibCapacity: 0,
    highSecurityZonesCount: 0,
    highSecurityCapacity: 0,
  };
  if (!data) {
    issues.push({
      id: 'missing-data',
      severity: 'error',
      category: 'format',
      message: 'No data provided',
      details: 'Please upload an Excel file containing Zones, Departments / Sub-departments and Constraints.',
      suggestedFix: 'Upload a valid Excel workbook (.xlsx).',
    });
    return buildReport(issues, emptySummary);
  }
  const params = normalizeParameters(parameters);
  /** @type {InputData} */ const input = {
    zones: data.zones ?? [],
    teams: data.teams ?? [],
    constraints: data.constraints ?? [],
    departments: data.departments ?? [],
  };
  const model = resolveModel(input, params);
  const { zones, teams, constraints, departments } = model.data;
  const allocatable = zones.filter(isAllocatable);
  const meetingRooms = zones.filter(isMeetingRoom);
  const totalCapacity = allocatable.reduce((s, z) => s + (Number(z.capacity_max) || 0), 0);
  const totalBookable = allocatable.reduce((s, z) => s + bookableSeats(z, params.overbooking), 0);
  const totalHeadcount = teams.reduce((s, t) => s + (Number(t.headcount_theoretical) || 0), 0);
  const totalEffectiveVolume = teams.reduce((s, t) => s + (Number(t.effective_volume) || 0), 0);
  const maxBookable = allocatable.length > 0 ? Math.max(...allocatable.map(z => bookableSeats(z, params.overbooking))) : 0;
  const ibZones = allocatable.filter(isIbZone);
  const ibCapacity = ibZones.reduce((s, z) => s + (Number(z.capacity_max) || 0), 0);
  // ----------------------------------------------------
  // 1. ZONES
  // ----------------------------------------------------
  if (allocatable.length === 0) {
    issues.push({
      id: 'zone-empty',
      severity: 'error',
      category: 'zone',
      message: zones.length === 0 ? 'No zones defined in dataset' : 'No allocatable zone (all zones are meeting rooms or excluded)',
      details: 'The model needs at least one zone with available seats that is not a meeting room and not excluded.',
      suggestedFix: 'Add at least one open-space zone with available seats in the Zones sheet.',
    });
  }
  if (meetingRooms.length > 0) {
    issues.push({
      id: 'zone-meeting-rooms',
      severity: 'info',
      category: 'zone',
      message: `${meetingRooms.length} meeting room(s) are not counted as available seats`,
      details: `Meeting rooms (${meetingRooms.map(z => z.zone_id).join(', ')}) are never allocated to departments.`,
    });
  }
  const seenZoneIds = new Set();
  const duplicateZoneIds = new Set();
  zones.forEach((z, index) => {
    const rowNum = index + 2;
    const id = String(z.zone_id || '').trim();
    if (!id) {
      issues.push({
        id: `zone-empty-id-${index}`,
        severity: 'error',
        category: 'zone',
        field: 'zone_id',
        message: `Zone identifier is missing at row ${rowNum}`,
        details: 'Each zone must have a unique identifier (e.g. "Marnix 3 Nord").',
        suggestedFix: 'Provide a zone ID for every zone row.',
      });
    } else {
      if (seenZoneIds.has(id)) duplicateZoneIds.add(id);
      seenZoneIds.add(id);
    }
    const cap = z.capacity_max;
    if (cap === undefined || cap === null || isNaN(cap)) {
      issues.push({
        id: `zone-nan-cap-${index}`,
        severity: 'error',
        category: 'zone',
        entityId: id || `Row ${rowNum}`,
        field: 'capacity_max',
        message: `Zone "${id || `Row ${rowNum}`}" has an invalid number of available seats`,
        details: `Found non-numeric value: ${cap}`,
        suggestedFix: 'Enter the number of available seats as a whole number.',
      });
    } else if (cap < 0) {
      issues.push({
        id: `zone-neg-cap-${index}`,
        severity: 'error',
        category: 'zone',
        entityId: id,
        field: 'capacity_max',
        message: `Zone "${id}" has a negative number of available seats: ${cap}`,
        details: 'A zone cannot have a negative number of seats.',
        suggestedFix: `Update the available seats of "${id}" (e.g. ${Math.abs(cap)}).`,
      });
    } else if (cap === 0 && isAllocatable(z)) {
      issues.push({
        id: `zone-zero-cap-${index}`,
        severity: 'error',
        category: 'zone',
        entityId: id,
        field: 'capacity_max',
        message: `Zone "${id}" has 0 available seats`,
        details: 'A zone without seats cannot host anyone.',
        suggestedFix: `Enter the available seats of "${id}", or mark it as excluded.`,
      });
    }
    if (
      z.surbooking_factor !== undefined &&
      z.surbooking_factor !== null &&
      !isNaN(z.surbooking_factor) &&
      (z.surbooking_factor < 1.0 || z.surbooking_factor > 2.0)
    ) {
      issues.push({
        id: `zone-surbooking-out-of-range-${index}`,
        severity: 'warning',
        category: 'zone',
        entityId: id || `Row ${rowNum}`,
        field: 'surbooking_factor',
        message: `Zone "${id || `Row ${rowNum}`}" has an unusual overbooking factor: ${z.surbooking_factor}`,
        details: 'Expected between 1.0 (no overbooking) and 2.0.',
        suggestedFix: 'Check the overbooking factor of this zone.',
      });
    }
    for (const allowed of z.ib_allowed_departments ?? []) {
      if (String(allowed).trim() && model.resolveReference(allowed).length === 0) {
        issues.push({
          id: `zone-ib-allow-unknown-${index}-${normalizeName(allowed)}`,
          severity: 'warning',
          category: 'zone',
          entityId: id,
          field: 'ib_allowed_departments',
          message: `Zone "${id}" allows unknown department "${allowed}" (IB inclusion)`,
          details: 'No department or sub-department with this name exists.',
          suggestedFix: 'Check the spelling against the Department column.',
        });
      }
    }
  });
  duplicateZoneIds.forEach(dupId => {
    issues.push({
      id: `zone-duplicate-${dupId}`,
      severity: 'error',
      category: 'zone',
      entityId: dupId,
      field: 'zone_id',
      message: `Duplicate Zone ID "${dupId}" detected`,
      details: 'Each zone must have a distinct ID.',
      suggestedFix: `Rename duplicate entries (e.g. "${dupId}_1", "${dupId}_2").`,
    });
  });
  // ----------------------------------------------------
  // 2. DEPARTMENTS / SUB-DEPARTMENTS
  // ----------------------------------------------------
  if (teams.length === 0) {
    issues.push({
      id: 'team-empty',
      severity: 'error',
      category: 'team',
      message: 'No departments / sub-departments defined',
      details: 'The model needs at least one department or sub-department to allocate.',
      suggestedFix: 'Add rows with a Department, Sub-department and headcount.',
    });
  }
  const seenUnits = new Set();
  const duplicateUnits = new Set();
  teams.forEach((t, index) => {
    const rowNum = index + 2;
    const id = String(t.team_id || '').trim();
    if (!String(t.department || '').trim()) {
      issues.push({
        id: `team-missing-department-${index}`,
        severity: 'error',
        category: 'team',
        entityId: id || `Row ${rowNum}`,
        field: 'department',
        message: `Department name is missing at row ${rowNum}`,
        details: 'Every row must have a Department (and optionally a Sub-department).',
        suggestedFix: 'Fill in the Department column.',
      });
    }
    if (id) {
      if (seenUnits.has(normalizeName(id))) duplicateUnits.add(id);
      seenUnits.add(normalizeName(id));
    }
    const hc = t.headcount_theoretical;
    if (hc === undefined || hc === null || isNaN(hc)) {
      issues.push({
        id: `team-nan-hc-${index}`,
        severity: 'error',
        category: 'team',
        entityId: id || `Row ${rowNum}`,
        field: 'headcount_theoretical',
        message: `"${id || `Row ${rowNum}`}" has an invalid headcount`,
        details: `Found non-numeric value: ${hc}`,
        suggestedFix: 'Enter a positive headcount.',
      });
    } else if (hc < 0) {
      issues.push({
        id: `team-neg-hc-${index}`,
        severity: 'error',
        category: 'team',
        entityId: id,
        field: 'headcount_theoretical',
        message: `"${id}" has a negative headcount: ${hc}`,
        details: 'Headcount cannot be negative.',
        suggestedFix: `Update the headcount of "${id}" (e.g. ${Math.abs(hc)}).`,
      });
    } else if (hc === 0) {
      issues.push({
        id: `team-zero-hc-${index}`,
        severity: 'error',
        category: 'team',
        entityId: id,
        field: 'headcount_theoretical',
        message: `"${id}" has zero headcount`,
        details: 'Sub-departments with zero headcount cannot be allocated.',
        suggestedFix: `Enter the headcount of "${id}" or remove the row.`,
      });
    }
    const ratio = t.presence_ratio_history;
    if (ratio !== undefined && ratio !== null) {
      if (ratio < 0 || ratio > 1) {
        issues.push({
          id: `team-ratio-range-${index}`,
          severity: 'error',
          category: 'team',
          entityId: id,
          field: 'presence_ratio_history',
          message: `"${id}" has an observed presence rate outside 0–100%: ${ratio}`,
          details: 'Use a value between 0 and 1 (or 0% and 100%). Leave it empty to use the global absenteeism.',
          suggestedFix: ratio > 1 && ratio <= 100 ? `Use ${ratio / 100} instead of ${ratio}.` : 'Correct or clear the value.',
        });
      } else if (ratio === 0 && hc > 0) {
        issues.push({
          id: `team-zero-ratio-${index}`,
          severity: 'warning',
          category: 'team',
          entityId: id,
          field: 'presence_ratio_history',
          message: `"${id}" has a 0% observed presence rate`,
          details: 'Nobody from this sub-department is expected on site; it will not need seats.',
        });
      }
    }
    const vol = t.effective_volume;
    if (vol > 0 && maxBookable > 0 && vol > maxBookable) {
      issues.push({
        id: `team-exceeds-max-zone-${index}`,
        severity: 'error',
        category: 'capacity',
        entityId: id,
        message: `"${id}" (${vol} people expected on site) does not fit in the largest zone (${maxBookable} bookable seats)`,
        details: 'A sub-department is always placed in a single zone on a given day.',
        suggestedFix: `Split "${id}" into smaller sub-departments, or increase the seats of a zone to at least ${vol}.`,
      });
    }
    if (t.business_family !== undefined && !BUSINESS_FAMILIES.includes(t.business_family)) {
      issues.push({
        id: `team-invalid-business-family-${index}`,
        severity: 'warning',
        category: 'team',
        entityId: id || `Row ${rowNum}`,
        field: 'business_family',
        message: `"${id || `Row ${rowNum}`}" has an invalid business family: "${t.business_family}"`,
        details: `Must be one of: ${BUSINESS_FAMILIES.join(', ')}. Until corrected, it is treated as "no business family" (move resistance of the "No business family" row).`,
        suggestedFix: 'Correct the business family.',
      });
    }
    if (t.previous_zone_id && !seenZoneIds.has(t.previous_zone_id)) {
      issues.push({
        id: `team-unknown-previous-zone-${index}`,
        severity: 'warning',
        category: 'team',
        entityId: id,
        field: 'previous_zone_id',
        message: `"${id}" sits today in unknown zone "${t.previous_zone_id}"`,
        details: 'The current location is used to minimise changes; it will be ignored.',
        suggestedFix: 'Use a zone ID from the Zones sheet.',
      });
    }
  });
  duplicateUnits.forEach(dup => {
    issues.push({
      id: `team-duplicate-${normalizeName(dup)}`,
      severity: 'error',
      category: 'team',
      entityId: dup,
      field: 'sub_department',
      message: `Duplicate Department / Sub-department "${dup}"`,
      details: 'Each Department / Sub-department combination must appear only once.',
      suggestedFix: 'Merge or rename the duplicate rows.',
    });
  });
  // Department rules
  const knownDepartments = new Set(teams.map(t => normalizeName(t.department)));
  departments.forEach((d, index) => {
    if (!String(d.department || '').trim()) {
      issues.push({
        id: `department-missing-name-${index}`,
        severity: 'error',
        category: 'department',
        field: 'department',
        message: `Department rule at row ${index + 2} has no department name`,
        suggestedFix: 'Fill in the Department column of the Departments sheet.',
      });
    } else if (!knownDepartments.has(normalizeName(d.department))) {
      issues.push({
        id: `department-unknown-${index}`,
        severity: 'warning',
        category: 'department',
        entityId: d.department,
        message: `Department rule for unknown department "${d.department}"`,
        details: 'No sub-department belongs to this department; the rule will not apply.',
        suggestedFix: 'Check the spelling against the Department column.',
      });
    }
    if (d.business_family !== undefined && !BUSINESS_FAMILIES.includes(d.business_family)) {
      issues.push({
        id: `department-invalid-family-${index}`,
        severity: 'warning',
        category: 'department',
        entityId: d.department,
        field: 'business_family',
        message: `Department "${d.department}" has an invalid business family: "${d.business_family}"`,
        details: `Must be one of: ${BUSINESS_FAMILIES.join(', ')}. Until corrected, it is treated as "no business family".`,
      });
    }
  });
  // ----------------------------------------------------
  // 3. MANDATORY ASSIGNMENTS & INFORMATION BARRIERS
  // ----------------------------------------------------
  for (const u of model.units) {
    const id = u.team.team_id;
    if (!u.mandatorySource) continue;
    const where = u.mandatorySource === 'department' ? `(department rule of "${u.department}")` : '(own rule)';
    const mZones = u.mandatoryZoneIds.map(z => model.zoneById.get(z)).filter(Boolean);
    const usable = mZones.filter(isAllocatable);
    if (mZones.length === 0) {
      issues.push({
        id: `mandatory-unknown-${normalizeName(id)}`,
        severity: 'error',
        category: u.mandatorySource === 'department' ? 'department' : 'team',
        entityId: id,
        field: 'mandatory_zones',
        message: `Mandatory assignment of "${id}" points to no existing zone: "${u.mandatoryLabel}" ${where}`,
        details: 'The compulsory zone or floor does not exist in the Zones sheet.',
        suggestedFix: 'Use zone IDs, or a floor written as "Building · Floor" (or just the floor).',
      });
      continue;
    }
    if (usable.length === 0) {
      issues.push({
        id: `mandatory-not-allocatable-${normalizeName(id)}`,
        severity: 'error',
        category: 'zone',
        entityId: id,
        field: 'mandatory_zones',
        message: `Mandatory location of "${id}" is only meeting rooms or excluded zones ${where}`,
        details: `Zones: ${mZones.map(z => z.zone_id).join(', ')}.`,
        suggestedFix: 'Point the mandatory assignment to an open-space zone that is not excluded.',
      });
      continue;
    }
    if (u.requiresIb && !usable.some(isIbZone)) {
      issues.push({
        id: `mandatory-ib-required-${normalizeName(id)}`,
        severity: 'error',
        category: 'constraint',
        entityId: id,
        field: 'mandatory_zones',
        message: `"${id}" requires an IB zone, but its mandatory location has none ${where}`,
        details: `Mandatory zones: ${usable.map(z => z.zone_id).join(', ')}. The permanent allocation must comply with the Information Barrier requirement.`,
        suggestedFix: 'Point the mandatory assignment to an IB zone, or review the IB requirement.',
      });
    }
    if (!usable.some(z => zoneAllowsUnit(z, u))) {
      issues.push({
        id: `mandatory-ib-inclusion-${normalizeName(id)}`,
        severity: 'error',
        category: 'constraint',
        entityId: id,
        field: 'mandatory_zones',
        message: `"${id}" is not allowed in its mandatory location (IB inclusion) ${where}`,
        details: `Every mandatory zone restricts access to other departments (${usable.map(z => `${z.zone_id}: ${(z.ib_allowed_departments ?? []).join(', ')}`).join(' · ')}).`,
        suggestedFix: `Add "${u.department}" to the zone's allowed departments, or change the mandatory assignment.`,
      });
    }
    const fitting = usable.filter(z => bookableSeats(z, params.overbooking) >= u.team.effective_volume);
    if (fitting.length === 0) {
      issues.push({
        id: `mandatory-too-small-${normalizeName(id)}`,
        severity: 'error',
        category: 'capacity',
        entityId: id,
        message: `"${id}" (${u.team.effective_volume} people) does not fit in any of its mandatory zones`,
        details: `Largest mandatory zone: ${Math.max(...usable.map(z => bookableSeats(z, params.overbooking)))} bookable seats.`,
        suggestedFix: 'Enlarge the mandatory location (more zones or a whole floor).',
      });
    }
    // IB exclusions forced together by mandatory assignments
    for (const otherId of u.ibExclusions) {
      if (otherId < id) continue;
      const other = model.unitById.get(otherId);
      if (!other?.mandatorySource) continue;
      const a = new Set(u.mandatoryZoneIds);
      const shared = other.mandatoryZoneIds.filter(z => a.has(z));
      const sharedDays = requestedDays(u.constraint).filter(d => requestedDays(other.constraint).includes(d));
      if (shared.length === 0 || sharedDays.length === 0) continue;
      const forced = u.mandatoryZoneIds.length === 1 && other.mandatoryZoneIds.length === 1;
      issues.push({
        id: `mandatory-ib-exclusion-${normalizeName(id)}-${normalizeName(otherId)}`,
        severity: forced ? 'error' : 'warning',
        category: 'constraint',
        entityId: id,
        field: 'information_barrier_teams',
        message: forced
          ? `"${id}" and "${otherId}" must never share a zone (IB exclusion) but have the same single mandatory zone`
          : `"${id}" and "${otherId}" (IB exclusion) share mandatory zones ${shared.join(', ')}`,
        details: forced
          ? `Both are compulsorily placed in ${shared[0]} on ${sharedDays.join(', ')}.`
          : 'The model will keep them in different zones; on busy days one of them may lose seats.',
        suggestedFix: 'Give them distinct mandatory locations, or review the Information Barrier.',
      });
    }
  }
  // Mandatory locations over capacity on a given day
  for (const day of VALID_DAYS) {
    const load = new Map();
    for (const u of model.units) {
      if (u.mandatoryZoneIds.length !== 1 || !requestedDays(u.constraint).includes(day)) continue;
      load.set(u.mandatoryZoneIds[0], (load.get(u.mandatoryZoneIds[0]) ?? 0) + u.team.effective_volume);
    }
    for (const [zoneId, people] of load) {
      const zone = model.zoneById.get(zoneId);
      if (!zone) continue;
      const seats = bookableSeats(zone, params.overbooking);
      if (people > seats) {
        issues.push({
          id: `mandatory-overload-${normalizeName(zoneId)}-${day}`,
          severity: 'warning',
          category: 'capacity',
          entityId: zoneId,
          message: `Mandatory assignments overload "${zoneId}" on ${day} (${people} people for ${seats} bookable seats)`,
          details: 'Some sub-departments with this mandatory location will lose that day.',
          suggestedFix: 'Enlarge the mandatory location or spread the presence days.',
        });
      }
    }
  }
  // ----------------------------------------------------
  // 4. CONSTRAINTS
  // ----------------------------------------------------
  const unitIds = new Set(teams.map(t => t.team_id));
  const zoneIdSet = new Set(zones.map(z => z.zone_id));
  const constraintIds = new Set(constraints.map(c => c.team_id));
  teams.forEach(t => {
    if (!constraintIds.has(t.team_id)) {
      issues.push({
        id: `constraint-missing-team-${normalizeName(t.team_id)}`,
        severity: 'info',
        category: 'constraint',
        entityId: t.team_id,
        message: `"${t.team_id}" has no presence days or preferences defined`,
        details: 'It will not be placed on any day until presence days are defined.',
      });
    }
  });
  constraints.forEach((c, index) => {
    const id = String(c.team_id || '').trim();
    if (!unitIds.has(id)) {
      issues.push({
        id: `constraint-unknown-team-${index}`,
        severity: 'warning',
        category: 'constraint',
        entityId: id,
        message: `Constraints row for unknown Department / Sub-department "${id}"`,
        details: 'It does not match any row of the departments sheet and will be ignored.',
        suggestedFix: 'Use the same Department and Sub-department names in both sheets.',
      });
      return;
    }
    const unit = model.unitById.get(id);
    if (unit.requiresIb) {
      if (ibZones.length === 0) {
        issues.push({
          id: `constraint-no-ib-zone-${index}`,
          severity: 'error',
          category: 'constraint',
          entityId: id,
          field: 'requires_ib',
          message: `"${id}" requires an Information Barrier (IB) zone, but no IB zone exists`,
          details: 'No allocatable zone has its IB level set to "High".',
          suggestedFix: 'Mark at least one zone as IB (High) in the Zones sheet.',
        });
      } else {
        const compatible = ibZones.filter(z => zoneAllowsUnit(z, unit));
        if (compatible.length === 0) {
          issues.push({
            id: `constraint-ib-no-allowed-zone-${index}`,
            severity: 'error',
            category: 'constraint',
            entityId: id,
            field: 'requires_ib',
            message: `"${id}" requires an IB zone, but every IB zone is restricted to other departments`,
            details: 'IB inclusion lists of the IB zones do not include this department.',
            suggestedFix: `Add "${unit.department}" to the allowed departments of an IB zone.`,
          });
        } else {
          const maxIb = Math.max(...compatible.map(z => bookableSeats(z, params.overbooking)));
          if (unit.team.effective_volume > maxIb) {
            issues.push({
              id: `constraint-ib-cap-insufficient-${index}`,
              severity: 'error',
              category: 'capacity',
              entityId: id,
              field: 'requires_ib',
              message: `"${id}" needs an IB zone for ${unit.team.effective_volume} people, but the largest compatible IB zone has ${maxIb} bookable seats`,
              suggestedFix: `Increase the seats of an IB zone to at least ${unit.team.effective_volume}.`,
            });
          }
        }
      }
    }
    (c.preferred_zones ?? []).forEach(z => {
      if (!zoneIdSet.has(z)) {
        issues.push({
          id: `constraint-unknown-zone-${normalizeName(id)}-${normalizeName(z)}`,
          severity: 'warning',
          category: 'constraint',
          entityId: id,
          field: 'preferred_zones',
          message: `"${id}" prefers unknown zone "${z}"`,
          suggestedFix: 'Use a zone ID from the Zones sheet.',
        });
      }
    });
    const mand = c.mandatory_days ?? [];
    const pref = c.preferred_days ?? [];
    mand.forEach(day => {
      if (!VALID_DAYS.includes(day)) {
        issues.push({
          id: `constraint-invalid-mand-day-${normalizeName(id)}-${normalizeName(day)}`,
          severity: 'warning',
          category: 'constraint',
          entityId: id,
          field: 'mandatory_days',
          message: `"${id}" has an invalid mandatory day: "${day}"`,
          details: `Must be one of: ${VALID_DAYS.join(', ')}.`,
        });
      }
    });
    pref.forEach(day => {
      if (!VALID_DAYS.includes(day)) {
        issues.push({
          id: `constraint-invalid-pref-day-${normalizeName(id)}-${normalizeName(day)}`,
          severity: 'warning',
          category: 'constraint',
          entityId: id,
          field: 'preferred_days',
          message: `"${id}" has an invalid preferred day: "${day}"`,
          details: `Must be one of: ${VALID_DAYS.join(', ')}.`,
        });
      }
      if (mand.includes(day)) {
        issues.push({
          id: `constraint-dup-day-${normalizeName(id)}-${normalizeName(day)}`,
          severity: 'info',
          category: 'constraint',
          entityId: id,
          message: `"${id}" lists "${day}" as both mandatory and preferred`,
          details: 'Mandatory takes precedence.',
        });
      }
    });
    (c.affinity_teams ?? []).forEach(ref => {
      if (normalizeName(ref) === normalizeName(id)) {
        issues.push({
          id: `constraint-self-affinity-${normalizeName(id)}`,
          severity: 'warning',
          category: 'constraint',
          entityId: id,
          field: 'affinity_teams',
          message: `"${id}" lists itself as a co-presence partner`,
          details: 'Ignored.',
        });
      }
    });
    (c.information_barrier_teams ?? []).forEach(ref => {
      if (normalizeName(ref) === normalizeName(id)) {
        issues.push({
          id: `constraint-self-ib-team-${normalizeName(id)}`,
          severity: 'error',
          category: 'constraint',
          entityId: id,
          field: 'information_barrier_teams',
          message: `"${id}" lists itself as an Information Barrier exclusion`,
          suggestedFix: 'Remove it from its own exclusion list.',
        });
      }
    });
    if ((c.preferred_zones ?? []).length > 0) {
      const known = c.preferred_zones.filter(z => zoneIdSet.has(z));
      if (known.length > 0 && known.every(z => !isAllocatable(zones.find(zz => zz.zone_id === z)))) {
        issues.push({
          id: `constraint-excluded-sole-target-${normalizeName(id)}`,
          severity: 'warning',
          category: 'constraint',
          entityId: id,
          field: 'preferred_zones',
          message: `"${id}" only prefers excluded zones or meeting rooms`,
          details: `Preferred zones: ${known.join(', ')}. This preference can never be satisfied.`,
        });
      }
    }
    if (unit.team.is_union) {
      const candidates = unit.mandatoryZoneIds.length > 0 ? unit.mandatoryZoneIds.map(z => model.zoneById.get(z)).filter(Boolean) : allocatable;
      if (candidates.some(z => !floorKey(z))) {
        issues.push({
          id: `team-union-missing-floor-${normalizeName(id)}`,
          severity: 'warning',
          category: 'team',
          entityId: id,
          field: 'is_union',
          message: `Union sub-department "${id}" can be placed in zones without floor data`,
          details: 'Union sub-departments never share a floor; this cannot be enforced for zones without a floor.',
          suggestedFix: 'Fill in the floor of every zone.',
        });
      }
    }
  });
  for (const r of model.unresolvedReferences) {
    const label = r.field === 'affinity_teams' ? 'co-presence partner' : 'Information Barrier exclusion';
    issues.push({
      id: `reference-unknown-${normalizeName(r.from)}-${r.field}-${normalizeName(r.ref)}`,
      severity: 'warning',
      category: r.field === 'information_barrier_departments' ? 'department' : 'constraint',
      entityId: r.from,
      field: r.field,
      message: `"${r.from}" refers to unknown ${label} "${r.ref}"`,
      details: 'References can be a Department, or a "Department / Sub-department".',
      suggestedFix: 'Check the spelling against the Department and Sub-department columns.',
    });
  }
  // ----------------------------------------------------
  // 5. GLOBAL CAPACITY ON MANDATORY DAYS
  // ----------------------------------------------------
  if (totalBookable > 0) {
    for (const day of VALID_DAYS) {
      const demand = model.units.filter(u => u.constraint.mandatory_days.includes(day)).reduce((s, u) => s + Math.max(0, u.team.effective_volume), 0);
      if (demand > totalBookable) {
        issues.push({
          id: `bottleneck-mandatory-overflow-${day}`,
          severity: 'error',
          category: 'capacity',
          message: `Mandatory presence on ${day} (${demand} people) exceeds all bookable seats (${totalBookable})`,
          details: `With ${Math.round(params.absenteeism * 100)}% absenteeism, sub-departments with a mandatory presence on ${day} need ${demand} seats.`,
          suggestedFix: 'Spread the mandatory days, raise absenteeism if realistic, or add seats / overbooking.',
        });
      }
    }
  }
  // IB capacity per day: units requiring IB vs IB seats they may use
  const ibUnits = model.units.filter(u => u.requiresIb);
  if (ibUnits.length > 0 && ibZones.length > 0) {
    const ibSeats = ibZones.filter(z => ibUnits.some(u => zoneAllowsUnit(z, u))).reduce((s, z) => s + bookableSeats(z, params.overbooking), 0);
    for (const day of VALID_DAYS) {
      const requesting = ibUnits.filter(u => requestedDays(u.constraint).includes(day));
      const demand = requesting.reduce((s, u) => s + Math.max(0, u.team.effective_volume), 0);
      if (demand > ibSeats) {
        issues.push({
          id: `ib-capacity-${day}`,
          severity: 'warning',
          category: 'capacity',
          message: `IB seats may be insufficient on ${day}: ${demand} people requiring IB for ${ibSeats} bookable IB seats`,
          details: `Sub-departments requiring IB that day: ${requesting.map(u => `${u.team.team_id}${u.ibSource === 'department' ? ' (department rule)' : ''}`).join(', ')}. Sub-departments that cannot be placed will raise a critical warning in the scenarios.`,
          suggestedFix: 'Add IB seats, spread the presence days of IB sub-departments, or review the IB requirements.',
        });
      }
    }
  }
  return buildReport(issues, {
    totalZones: zones.length,
    totalTeams: teams.length,
    totalConstraints: constraints.length,
    totalCapacity,
    totalHeadcount,
    totalEffectiveVolume,
    maxZoneCapacity: maxBookable,
    ibZonesCount: ibZones.length,
    ibCapacity,
    highSecurityZonesCount: ibZones.length,
    highSecurityCapacity: ibCapacity,
  });
}
/**
 * @param {ValidationIssue[]} issues
 * @param {ValidationReport['summary']} summary
 * @returns {ValidationReport}
 */
function buildReport(issues, summary) {
  const errorCount = issues.filter(i => i.severity === 'error').length;
  const warningCount = issues.filter(i => i.severity === 'warning').length;
  const infoCount = issues.filter(i => i.severity === 'info').length;
  return {
    isValid: errorCount === 0,
    hasWarnings: warningCount > 0,
    errorCount,
    warningCount,
    infoCount,
    issues,
    summary,
  };
}
