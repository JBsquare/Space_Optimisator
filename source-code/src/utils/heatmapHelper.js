/** @import { HeatmapData, HeatmapViewMode, ScenarioRun, SolveResult, Zone } from '../types' */
export const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
/**
 * The heatmap of the active view: 'utopia' (wish-list) or a scenario id.
 * @param {HeatmapViewMode} mode
 * @param {SolveResult} resultData
 * @returns {HeatmapData}
 */
export function getHeatmapForView(mode, resultData) {
  if (mode === 'utopia') return resultData.utopiaHeatmap || resultData.heatmap;
  return findRun(resultData, mode)?.heatmap ?? resultData.utopiaHeatmap;
}
/**
 * @param {SolveResult} resultData
 * @param {string} id
 * @returns {ScenarioRun | undefined}
 */
export function findRun(resultData, id) {
  return resultData.scenarios.find(s => s.id === id);
}
/**
 * Zones shown in the heatmap: the allocatable ones (meeting rooms and excluded zones are not allocated).
 * @param {HeatmapData} heatmap
 * @param {Zone[]} zones
 * @returns {Zone[]}
 */
export function heatmapZones(heatmap, zones) {
  const firstDay = heatmap[DAYS_OF_WEEK[0]] ?? {};
  return zones.filter(z => firstDay[z.zone_id] !== undefined);
}
/**
 * High-level statistics for a heatmap (percentages of available seats).
 * @param {HeatmapData} heatmap
 * @param {Zone[]} zones
 * @returns {HeatmapSummary}
 */
export function computeHeatmapSummary(heatmap, zones) {
  let totalDemand = 0;
  let totalCapacity = 0;
  let peakOccupancyRate = 0;
  let hotspotCount = 0;
  let overCapacityCount = 0;
  let totalZoneCells = 0;
  for (const day of DAYS_OF_WEEK) {
    const dayData = heatmap[day] || {};
    for (const zone of zones) {
      const cell = dayData[zone.zone_id];
      if (!cell) continue;
      totalZoneCells++;
      totalCapacity += cell.capacity;
      totalDemand += cell.demand;
      const ratio = cell.capacity > 0 ? cell.demand / cell.capacity : 0;
      if (ratio > peakOccupancyRate) peakOccupancyRate = ratio;
      if (ratio > 0.9) hotspotCount++;
      if (ratio > 1.0) overCapacityCount++;
    }
  }
  const occupancyRate = totalCapacity > 0 ? totalDemand / totalCapacity : 0;
  return {
    totalDemand: Math.round(totalDemand * 10) / 10,
    totalCapacity,
    occupancyRate: Math.round(occupancyRate * 1000) / 10,
    peakOccupancyRate: Math.round(peakOccupancyRate * 1000) / 10,
    hotspotCount,
    overCapacityCount,
    totalZoneCells,
  };
}
/**
 * @typedef {Object} HeatmapSummary
 * @property {number} totalDemand
 * @property {number} totalCapacity
 * @property {number} occupancyRate
 * @property {number} peakOccupancyRate
 * @property {number} hotspotCount
 * @property {number} overCapacityCount
 * @property {number} totalZoneCells
 */
