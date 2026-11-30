/**
 * Common domain and validation types for ING Space Optimizer
 * @type {string[]}
 */
export const DAYS_OF_WEEK = /** @type {const} */ (['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
/** @type {BusinessFamily[]} */ export const BUSINESS_FAMILIES = ['Front Office', 'Delivery', 'Client & Customer Loyalty', 'Support Functions'];
/** @typedef {(typeof DAYS_OF_WEEK)[number]} Day */
/** @typedef {'Front Office' | 'Delivery' | 'Client & Customer Loyalty' | 'Support Functions'} BusinessFamily */
/**
 * @typedef {| 'ib_requirement_not_met'
 *   | 'ib_rule_breach'
 *   | 'mandatory_day_denied'
 *   | 'mandatory_assignment_not_met'
 *   | 'capacity_exceeded'
 *   | 'union_floor_shared'
 *   | 'unknown_reference'
 *   | 'input_data_changed'} ScenarioWarningCode
 */
/**
 * 'utopia' or a scenario id.
 * @typedef {string} HeatmapViewMode
 */
/** @typedef {'error' | 'warning' | 'info'} ValidationSeverity */
/** @typedef {'zone' | 'team' | 'constraint' | 'department' | 'capacity' | 'format'} ValidationCategory */
/** @typedef {'zones' | 'teams' | 'constraints' | 'departments'} EntityKey */
/**
 * @typedef {Object} Zone
 * @property {string} zone_id
 * @property {number} capacity_max Available seats: desks that can be allocated. Meeting rooms are never counted as seats.
 * @property {'Standard' | 'High'} ib_level
 * @property {'Standard' | 'High'} [security_level]
 * @property {'OpenSpace' | 'Bulle/Reunion'} type 'Bulle/Reunion' = meeting room: not allocated by the model and not counted as available seats.
 * @property {string} [building]
 * @property {string} [floor]
 * @property {string} [building_part] Part of the building (e.g. "MX1", "MX2", "MX3"). Optional: refines proximity within a floor.
 * @property {string} [side] Side of the building part (e.g. "Egmont", "Trône"). Optional: refines proximity within a part.
 * @property {number} [surbooking_factor] Overbooking factor for this zone; overrides the global overbooking parameter when set.
 * @property {boolean} [is_dedicated]
 * @property {boolean} [is_excluded]
 * @property {'Standard' | 'Silent'} [zone_type]
 * @property {string[]} [adjacent_zone_ids]
 * @property {string} [ib_system]
 * @property {string[]} [ib_allowed_departments] Information Barrier inclusion: when set, only these departments (or "Department / Sub-department"
 * units) may be placed in this zone.
 */
/**
 * One allocation unit = a sub-department (or a department that has no sub-departments).
 * `team_id` is the unit key, derived from Department and Sub-department ("Department / Sub-department").
 * @typedef {Object} Team
 * @property {string} team_id
 * @property {string} department
 * @property {string} [sub_department]
 * @property {number} headcount_theoretical
 * @property {number} [presence_ratio_history] Observed presence rate (0–1). When set, it replaces the global absenteeism for this unit.
 * @property {number} effective_volume Expected people on site on a presence day (computed from headcount and presence).
 * @property {BusinessFamily} [business_family]
 * @property {boolean} [is_union]
 * @property {number} [spatial_mobility_tolerance] Move resistance override (rigidity multiplier). Replaces the business-family value when set.
 * @property {number} [presence_mobility_tolerance]
 * @property {string} [previous_zone_id]
 * @property {string[]} [mandatory_zones] Mandatory assignment (compulsory zones). Overrides the department rule; ["NONE"] opts out of it.
 * @property {string} [mandatory_floor] Mandatory assignment (compulsory floor, "Building · Floor" or "Floor"). Overrides the department rule.
 */
/**
 * @typedef {Object} Constraints
 * @property {string} team_id
 * @property {boolean} requires_ib
 * @property {boolean} [requires_security]
 * @property {string[]} mandatory_days
 * @property {string[]} preferred_days
 * @property {string[]} preferred_zones
 * @property {string[]} affinity_teams Co-presence / related groups: units or whole departments this unit should be on site with and
 * on the same floor as. Order matters: index 0 = strongest preference.
 * @property {string[]} [information_barrier_teams] Information Barrier exclusions: units or departments this unit must never share a zone with.
 * @property {string[]} [preferred_zone_ranking]
 * @property {string[]} [preferred_day_ranking]
 */
/**
 * Department-level rules, inherited by every sub-department of the department (each can override).
 * @typedef {Object} DepartmentRule
 * @property {string} department
 * @property {string[]} [mandatory_zones]
 * @property {string} [mandatory_floor]
 * @property {string[]} [information_barrier_departments] IB exclusions: departments or units never sharing a zone with this department.
 * @property {boolean} [requires_ib] Every sub-department of this department must be placed in an IB zone (cannot be overridden).
 * @property {BusinessFamily} [business_family]
 */
/**
 * @typedef {Object} InputData
 * @property {Zone[]} zones
 * @property {Team[]} teams
 * @property {Constraints[]} constraints
 * @property {DepartmentRule[]} departments
 */
/**
 * Global model parameters (scenarios may override absenteeism and overbooking).
 * @typedef {Object} ModelParameters
 * @property {number} absenteeism Share of headcount not on site on a presence day (0–1). Default 0.25.
 * @property {number} overbooking Default overbooking factor applied to available seats (zones may override). Default 1.0.
 * @property {Record<BusinessFamily | 'None', number>} familyRigidity Move resistance per business family ("None" = units without a family).
 */
/**
 * @typedef {Object} HeatmapData
 */
/**
 * @typedef {Object} Assignment
 * @property {string} team_id
 * @property {string} zone_id
 * @property {string} day
 */
/**
 * @typedef {Object} Concession
 * @property {string} team_id
 * @property {string} reason
 * @property {string} action
 * @property {'no_seat' | 'trade_off' | 'not_in_allocation'} [cause] Why the request was not met: no compatible seat (hard rules / capacity) or the scenario's trade-offs.
 * @property {string} [day]
 */
/**
 * @typedef {Object} ScenarioMetrics
 * @property {number} ibCompliance
 * @property {number} [securityCompliance]
 * @property {number} mandatoryDaysCompliance
 * @property {number} preferredDaysCompliance
 * @property {number} preferredZonesCompliance
 * @property {number} mandatoryAssignmentCompliance Share of mandatory-assignment unit-days placed in their compulsory location.
 * @property {number} coPresenceCompliance Share of required shared days with related groups that were actually shared.
 * @property {number} sameFloorCompliance Share of shared on-site days spent on the same floor as related groups.
 * @property {number} affinityCompliance Kept for compatibility: equals sameFloorCompliance.
 * @property {number} closeProximityCompliance Share of shared on-site days spent close to related groups: same building part and side when both
 * zones define them, otherwise same floor.
 * @property {number} departmentSameFloorCompliance Share of on-site days where sub-departments of the same department are on the same floor.
 * @property {number} stabilityCompliance
 * @property {number} churnVsPreviousCompliance
 * @property {number} totalPenalty
 */
/**
 * @typedef {Object} ScenarioWeightsConfig
 * @property {number} day
 * @property {number} zone
 * @property {number} affinity
 * @property {number} sameZone
 * @property {number} [cohesion] Penalty weight for placing sub-departments of a department far from each other.
 * @property {number} [balance] Penalty weight for uneven building occupancy across the days of the week.
 * @property {number} [spread] Penalty weight for crowding some zones while others stay empty (spread across zones).
 * @property {number} [maxPasses]
 */
/**
 * A scenario = a named set of weights, optionally with its own absenteeism / overbooking.
 * @typedef {Object} ScenarioDefinition
 * @property {string} id
 * @property {string} name
 * @property {string} [description]
 * @property {ScenarioWeightsConfig} weights
 * @property {number} [absenteeism] Overrides the global absenteeism for this scenario (0–1).
 * @property {number} [overbooking] Overrides the global overbooking for this scenario.
 */
/**
 * @typedef {Object} BuildingDayOccupancy
 * @property {string} building
 * @property {string} day
 * @property {number} seats
 * @property {number} occupied
 * @property {number} rate
 */
/**
 * @typedef {Object} CapacityGap
 * @property {string} day
 * @property {string} building
 * @property {number} requested
 * @property {number} bookableSeats
 * @property {number} shortfall
 * @property {string[]} unplacedUnits
 * @property {string[]} unplacedMandatory
 * @property {boolean} insufficient True when seats are really insufficient: shortfall, or a mandatory day could not be placed.
 */
/**
 * @typedef {Object} FloorDayUtilization
 * @property {string} floor
 * @property {string} day
 * @property {number} seats
 * @property {number} occupied
 * @property {number} rate
 * @property {'under' | 'balanced' | 'over'} status
 */
/**
 * @typedef {Object} UnitFloorMoves
 * @property {string} team_id
 * @property {Record<string, string>} floorsByDay
 * @property {number} distinctFloors
 * @property {number} floorChanges
 */
/**
 * @typedef {Object} UnitZoneMoves
 * @property {string} team_id
 * @property {Record<string, string>} zonesByDay
 * @property {number} distinctZones
 */
/**
 * Balance of a building's occupancy across the week.
 * @typedef {Object} BuildingDayBalance
 * @property {string} building
 * @property {string} busiestDay
 * @property {string} quietestDay
 * @property {number} maxRate
 * @property {number} minRate
 * @property {number} spread
 * @property {number} stdDev
 */
/**
 * Related groups on the same floor but in a different building part or side.
 * @typedef {Object} ProximityIssue
 * @property {string} team_id
 * @property {string} partner_id
 * @property {{ day: string; location: string; partnerLocation: string }[]} days
 */
/**
 * Explicit warning raised by a scenario (shown on its card and in the comparison).
 * @typedef {Object} ScenarioWarning
 * @property {'critical' | 'warning'} severity
 * @property {ScenarioWarningCode} code
 * @property {string} message
 * @property {string[]} [units]
 */
/**
 * @typedef {Object} CoPresenceIssue
 * @property {string} team_id
 * @property {string} partner_id
 * @property {string[]} requiredDays
 * @property {string[]} metDays
 * @property {string[]} missingDays
 */
/**
 * @typedef {Object} SameFloorIssue
 * @property {string} team_id
 * @property {string} partner_id
 * @property {string[]} sharedDays
 * @property {{ day: string; floor: string; partnerFloor: string }[]} differentFloorDays
 */
/**
 * @typedef {Object} ScenarioKpis
 * @property {number} peakBuildingOccupancy
 * @property {number} daysWithGap
 * @property {number} totalShortfall
 * @property {number} unitsMovingFloors
 * @property {number} totalFloorChanges
 * @property {number} unitsChangingZones Units whose allocated zone changes during the week.
 * @property {number} maxDailySpread Largest gap, over buildings, between the busiest and the quietest day (occupancy rate).
 * @property {number} ibUnmetDays Unit-days requiring IB that could not be placed in an IB zone.
 * @property {number} proximityIssues Related-group pairs on the same floor but not in the same building part / side.
 * @property {number} criticalWarnings
 * @property {number} coPresenceIssues
 * @property {number} sameFloorIssues
 * @property {number} unitsMovedVsToday
 * @property {number} deniedDays
 * @property {number} overUsedFloorDays
 * @property {number} underUsedFloorDays
 * @property {number} crowdedZoneDays Zone-days filled to 90% of their seats or more.
 * @property {number} overCapacityZoneDays Zone-days with more people expected than seats (possible with overbooking; the utopia shows the demand).
 * @property {number} zoneOccupancyUnevenness Average over the days of the standard deviation of zone occupancy rates (0–1).
 */
/**
 * @typedef {Object} ScenarioAnalytics
 * @property {BuildingDayOccupancy[]} buildingOccupancy
 * @property {CapacityGap[]} capacityGaps
 * @property {FloorDayUtilization[]} floorUtilization
 * @property {UnitFloorMoves[]} floorMoves
 * @property {UnitZoneMoves[]} zoneMoves
 * @property {BuildingDayBalance[]} dayBalance
 * @property {ProximityIssue[]} proximityIssues
 * @property {ScenarioWarning[]} warnings
 * @property {CoPresenceIssue[]} coPresenceIssues
 * @property {SameFloorIssue[]} sameFloorIssues
 * @property {ScenarioKpis} kpis
 */
/**
 * @typedef {Object} ScenarioResult
 * @property {Assignment[]} assignments
 * @property {Concession[]} concessions
 * @property {ScenarioMetrics} metrics
 * @property {ScenarioAnalytics} analytics
 */
/**
 * @typedef {Object} ScenarioRun
 * @property {string} id
 * @property {string} name
 * @property {string} [description]
 * @property {'run' | 'imported' | 'utopia'} [source] 'run' = computed now; 'imported' = allocation uploaded from an earlier export and re-evaluated.
 * @property {string} [sourceFile]
 * @property {ScenarioWeightsConfig} weights
 * @property {Object} parameters Absenteeism and overbooking actually used for this run.
 * @property {number} parameters.absenteeism
 * @property {number} parameters.overbooking
 * @property {Record<string, number>} volumes Expected people on site per unit for this run.
 * @property {ScenarioResult} result
 * @property {HeatmapData} heatmap
 */
/**
 * @typedef {Object} SolveResult
 * @property {HeatmapData} heatmap
 * @property {HeatmapData} utopiaHeatmap
 * @property {ScenarioRun} [utopiaRun] The utopia as a scenario (reference column of the comparison).
 * @property {ScenarioRun[]} scenarios
 * @property {ModelParameters} parameters
 * @property {InputData} inputData
 */
/**
 * @typedef {Object} ValidationIssue
 * @property {string} id
 * @property {ValidationSeverity} severity
 * @property {ValidationCategory} category
 * @property {string} [entityId]
 * @property {string} [field]
 * @property {string} message
 * @property {string} [details]
 * @property {string} [suggestedFix]
 */
/**
 * @typedef {Object} ValidationReport
 * @property {boolean} isValid
 * @property {boolean} hasWarnings
 * @property {number} errorCount
 * @property {number} warningCount
 * @property {number} infoCount
 * @property {ValidationIssue[]} issues
 * @property {Object} summary
 * @property {number} summary.totalZones
 * @property {number} summary.totalTeams
 * @property {number} summary.totalConstraints
 * @property {number} summary.totalCapacity
 * @property {number} summary.totalHeadcount
 * @property {number} summary.totalEffectiveVolume
 * @property {number} summary.maxZoneCapacity
 * @property {number} summary.ibZonesCount
 * @property {number} summary.ibCapacity
 * @property {number} [summary.highSecurityZonesCount]
 * @property {number} [summary.highSecurityCapacity]
 */
/**
 * @typedef {Object} ColumnIdentification
 * @property {string} targetField
 * @property {string} fieldLabel
 * @property {number} columnIndex
 * @property {string} columnLetter
 * @property {string} detectedHeader
 * @property {string} matchedAlias
 * @property {boolean} required
 * @property {any[]} sampleValues
 */
/**
 * @typedef {Object} SheetIdentificationResult
 * @property {EntityKey} entity
 * @property {string} sheetName
 * @property {number} headerRowIndex
 * @property {number} confidence
 * @property {Record<string, ColumnIdentification>} identifiedColumns
 * @property {string[]} missingRequiredFields
 * @property {number} totalRowsFound
 * @property {number} validRecordsExtracted
 */
/**
 * @typedef {Object} WorkbookAnalysisResult
 * @property {boolean} isSuccessful
 * @property {string[]} sheetsAnalyzed
 * @property {Partial<Record<EntityKey, SheetIdentificationResult>>} entities
 * @property {EntityKey[]} missingEntities
 * @property {InputData} data
 * @property {string[]} warnings
 */
