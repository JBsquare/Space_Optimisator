/** @import { SpreadsheetWorkbook } from '../utils/spreadsheet' */
/**
 * @param {number} seed
 * @returns {() => number}
 */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/**
 * @param {Cell[][]} rows
 * @returns {string[][]}
 */
const sheet = rows => {
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return rows.map(r => {
    const out = r.map(v => (v === null || v === undefined ? '' : String(v)));
    while (out.length < width) out.push('');
    return out;
  });
};
/**
 * @param {[string, Cell[][]][]} sheets
 * @returns {SpreadsheetWorkbook}
 */
const workbook = sheets => ({
  SheetNames: sheets.map(([n]) => n),
  Sheets: Object.fromEntries(sheets.map(([n, rows]) => [n, sheet(rows)])),
});
/** @type {Dept[]} */ const ORG = [
  {
    line: 'Wholesale Banking',
    dept: 'Financial Markets',
    subs: [
      { name: 'FX & Money Markets', size: 85, teams: ['FX Spot', 'FX Options', 'Money Markets'], permanent: 0.85 },
      { name: 'Rates & Credit Trading', size: 95, teams: ['Rates', 'Credit Trading'], permanent: 0.8 },
      { name: 'Sales Corporates', size: 70, teams: ['Sales Corporates'], permanent: 0.75 },
      { name: 'Markets Middle Office', size: 60 },
    ],
  },
  {
    line: 'Wholesale Banking',
    dept: 'Lending',
    subs: [
      { name: 'Corporate Lending', size: 110 },
      { name: 'Structured Finance', size: 55 },
      { name: 'Trade & Commodity Finance', size: 60 },
    ],
  },
  {
    line: 'Wholesale Banking',
    dept: 'Transaction Services',
    subs: [
      { name: 'Payments & Cash Management', size: 120 },
      { name: 'Trade Services', size: 65 },
    ],
  },
  {
    line: 'Wholesale Banking',
    dept: 'Corporate Finance',
    subs: [
      { name: 'M&A Advisory', size: 45 },
      { name: 'Equity Capital Markets', size: 30 },
    ],
  },
  {
    line: 'Retail Banking',
    dept: 'Customer Loyalty',
    subs: [
      { name: 'Contact Center', size: 130, teams: ['Shift Early', 'Shift Late'], permanent: 0.7 },
      { name: 'Loyalty Programs', size: 45 },
      { name: 'Customer Care', size: 90, permanent: 1 },
    ],
  },
  {
    line: 'Retail Banking',
    dept: 'Daily Banking',
    subs: [
      { name: 'Cards', size: 60 },
      { name: 'Payment Products', size: 70 },
      { name: 'Digital Channels', size: 80 },
    ],
  },
  {
    line: 'Retail Banking',
    dept: 'Private Banking',
    subs: [
      { name: 'Investment Advisory', size: 70 },
      { name: 'Wealth Planning', size: 40 },
    ],
  },
  {
    line: 'Tech',
    dept: 'IT Delivery',
    subs: [
      { name: 'Squad Payments', size: 60 },
      { name: 'Squad Lending', size: 55 },
      { name: 'Squad Markets', size: 65 },
      { name: 'Squad Retail', size: 70 },
      { name: 'Squad Data Platform', size: 50 },
    ],
  },
  {
    line: 'Tech',
    dept: 'Infrastructure',
    subs: [
      { name: 'Cloud Platform', size: 75 },
      { name: 'Network & Security', size: 60 },
      { name: 'Workplace Services', size: 45 },
    ],
  },
  {
    line: 'Tech',
    dept: 'Data & Analytics',
    subs: [
      { name: 'Data Engineering', size: 65 },
      { name: 'Analytics & AI', size: 55 },
    ],
  },
  {
    line: 'Risk',
    dept: 'Credit Risk',
    subs: [
      { name: 'Credit Risk WB', size: 70 },
      { name: 'Credit Risk Retail', size: 60 },
    ],
  },
  { line: 'Risk', dept: 'Market Risk', subs: [{ name: 'Market Risk Management', size: 45 }] },
  {
    line: 'Risk',
    dept: 'Non-Financial Risk',
    subs: [
      { name: 'Operational Risk', size: 50 },
      { name: 'Model Validation', size: 35 },
    ],
  },
  {
    line: 'Finance',
    dept: 'Finance',
    subs: [
      { name: 'Accounting', size: 80 },
      { name: 'Controlling', size: 65 },
      { name: 'Tax', size: 25 },
    ],
  },
  { line: 'Finance', dept: 'Treasury', subs: [{ name: '', size: 40 }] },
  {
    line: 'HR',
    dept: 'Human Resources',
    subs: [
      { name: 'HR Business Partners', size: 40 },
      { name: 'Payroll & Admin', size: 35 },
      { name: 'Learning & Talent', size: 30 },
    ],
  },
  { line: 'Legal & Compliance', dept: 'Legal', subs: [{ name: '', size: 55 }] },
  {
    line: 'Legal & Compliance',
    dept: 'Compliance',
    subs: [
      { name: 'Compliance Advisory', size: 60 },
      { name: 'KYC Operations', size: 120 },
      { name: 'Financial Crime', size: 50 },
    ],
  },
  {
    line: 'Operations',
    dept: 'Operations',
    subs: [
      { name: 'Securities Operations', size: 90 },
      { name: 'Loan Operations', size: 85 },
      { name: 'Payment Operations', size: 110 },
    ],
  },
  // Outside the Marnix perimeter
  {
    line: 'Retail Banking',
    dept: 'Retail Network',
    location: 'Gent',
    subs: [
      { name: 'Branches East', size: 520 },
      { name: 'Branches West', size: 480 },
      { name: 'Branches Brussels', size: 460 },
    ],
  },
  {
    line: 'Retail Banking',
    dept: 'Private Banking Regions',
    location: 'Louvain-la-Neuve',
    subs: [{ name: 'Regional Advisors', size: 260 }],
  },
  {
    line: 'Insurance',
    dept: 'Insurance Partnerships',
    location: 'Louvain-la-Neuve',
    subs: [
      { name: 'Bancassurance', size: 180 },
      { name: 'Claims Support', size: 120 },
    ],
  },
];
const IB_DEPARTMENTS = new Set(['Financial Markets', 'Corporate Finance']);
// ---------------------------------------------------------------------------------------------
/**
 * @param {'valid' | 'errors'} [variant='valid']
 * @returns {SampleFile[]}
 */
export function buildSampleSources(variant = 'valid') {
  const rand = rng(variant === 'valid' ? 2608 : 4242);
  const pick = /** @template T @param {T[]} list */ list => list[Math.floor(rand() * list.length)];
  const errors = variant === 'errors';
  /** @type {Dept[]} */ const org = ORG.map(d => ({
    ...d,
    subs: d.subs.map(s => (errors && s.name === 'Customer Care' ? { ...s, size: 160 } : { ...s })),
  }));
  // ---- People lists (UWP, Simplified UWP) ----
  const uwpHeader = [
    'STATUS',
    'Company',
    'Business Line',
    'Department',
    'Subdepartment',
    'Supervisor',
    'People_ID',
    'People Name',
    'Email',
    'Language',
    'Gender',
    'Employee Class',
    'FTE',
    'UWP Building',
    'UWP Month',
    'Work Location',
    'POS ID',
    'Dept ID',
    'Dept Name',
    'VCR',
  ];
  /** @type {Cell[][]} */ const uwp = [uwpHeader];
  /** @type {Cell[][]} */ const simplified = [['Status', 'Company', 'Business Line', 'Department', 'Subdepartment', 'People_ID', 'Deptname', 'VCR']];
  let pid = 100000;
  let deptCode = 4100;
  let missingIds = 0;
  for (const d of org) {
    for (const s of d.subs) {
      deptCode += 7;
      const teams = s.teams ?? [s.name || d.dept];
      const vcr = `VCR-${String(deptCode).slice(-3)}`;
      for (let i = 0; i < s.size; i++) {
        pid += 1 + Math.floor(rand() * 3);
        const id = `P${pid}`;
        const elsewhere = d.location ?? (rand() < 0.06 ? pick(['Cours Saint-Michel', 'Gent', 'Louvain-la-Neuve']) : undefined);
        const location = elsewhere ?? pick(['Marnix 24', 'Marnix 24', 'Marnix 24', 'Marnix 13']);
        const team = teams[i % teams.length];
        const status = rand() < 0.04 ? 'NEW' : rand() < 0.06 ? 'CHANGED' : 'OK';
        const cls = rand() < 0.08 ? 'Contractor' : rand() < 0.03 ? 'Trainee' : 'Employee';
        const fte = rand() < 0.15 ? pick([0.5, 0.6, 0.8, 0.9]) : 1;
        const person = `Employee ${String(pid).slice(-5)}`;
        const noId = errors && missingIds < 25 && d.dept === 'Operations' && rand() < 0.15;
        if (noId) missingIds++;
        /** @type {Cell[]} */ const row = [
          status,
          'ING Belgium',
          d.line,
          d.dept,
          s.name,
          `Manager ${String(deptCode).slice(-3)}`,
          noId ? '' : id,
          person,
          `${person.toLowerCase().replace(' ', '.')}@example.com`,
          pick(['FR', 'NL', 'EN']),
          pick(['F', 'M']),
          cls,
          fte,
          elsewhere ? elsewhere.replace(/ \d+$/, '') : 'Marnix',
          '2026-08-01',
          location,
          `POS${pid}`,
          `D${deptCode}`,
          team,
          vcr,
        ];
        uwp.push(row);
        simplified.push([status, 'ING Belgium', d.line, d.dept, s.name, id, team, vcr]);
        // People who left after July are still in the July snapshot
        if (rand() < 0.03) {
          pid += 1;
          uwp.push([
            'OK',
            'ING Belgium',
            d.line,
            d.dept,
            s.name,
            row[5],
            `P${pid}`,
            `Employee ${String(pid).slice(-5)}`,
            `employee.${String(pid).slice(-5)}@example.com`,
            pick(['FR', 'NL']),
            pick(['F', 'M']),
            'Employee',
            1,
            row[13],
            '2026-07-01',
            location,
            `POS${pid}`,
            `D${deptCode}`,
            team,
            vcr,
          ]);
        }
      }
    }
  }
  // ---- Capacity per cluster (Marnix) ----
  /** @type {Cell[][]} */ const capacity = [
    ['Marnix – headcount capacity per zone (situation 08/2026)'],
    [],
    ['Floor', 'Zone', 'Cluster', 'Headcount', 'Floor Information barrier possibility', 'Cluster IB'],
  ];
  // Seats per cluster, by floor and zone (MX1-Egmond, MX1-Trône, MX2-Egmond, MX2-Trône, MX3)
  const zones = ['MX1-Egmond', 'MX1-Trône', 'MX2-Egmond', 'MX2-Trône', 'MX3'];
  /** @type {Record<number, number[][]>} */ const layout = {
    3: [[96], [48], [56, 40], [64], [120]],
    4: [[64], [96], [48], [56], [40]],
    5: [[72], [48], [96], [56], [48, 40]],
    6: [[80], [80], [56], [48], [40]],
    7: [[96], [56], [64], [48], [40]],
    8: [[48], [56], [40], [64], [48]],
  };
  let clusterNo = 0;
  /** @type {{ floor: number; zone: string; code: string; seats: number }[]} */ const clusterList = [];
  for (const [floorText, perZone] of Object.entries(layout)) {
    const floor = Number(floorText);
    let firstOfFloor = true;
    perZone.forEach((clusters, zi) => {
      clusters.forEach((size, c) => {
        clusterNo++;
        /** @type {Cell} */ let seats = size;
        if (errors && floor === 4 && zi === 1) seats = 0;
        if (errors && floor === 7 && zi === 4) seats = '';
        const ib = floor === 5 && zones[zi] === 'MX3' ? 'Yes' : '';
        clusterList.push({ floor, zone: zones[zi], code: `C${String(clusterNo).padStart(2, '0')}`, seats: size });
        capacity.push([
          firstOfFloor ? floor : null,
          c === 0 ? zones[zi] : null,
          `C${String(clusterNo).padStart(2, '0')}`,
          seats,
          firstOfFloor ? (floor === 6 ? 'Oui' : 'Non') : null,
          ib,
        ]);
        firstOfFloor = false;
      });
    });
  }
  // ---- Current seating plan (where each sub-department sits today) ----
  // Departments are seated floor by floor: Financial Markets on floor 6, Corporate Finance in the IB
  // clusterList of floor 5, Human Resources on floor 8, the others on the floor with the most room left.
  const left = new Map(clusterList.map(c => [c.code, c.seats]));
  /** @type {{ c: (typeof clusterList)[number]; dept: string; sub: string; people: number }[]} */ const seatingRows = [];
  /** @type {Record<string, (c: (typeof clusterList)[number]) => boolean>} */ const fixedFloor = {
    'Financial Markets': c => c.floor === 6,
    'Corporate Finance': c => c.floor === 5 && c.zone === 'MX3',
    'Human Resources': c => c.floor === 8,
  };
  const reserved = /** @param {(typeof clusterList)[number]} c */ c => c.floor === 6 || (c.floor === 5 && c.zone === 'MX3');
  const floorRoom = /** @param {number} f */ f =>
    clusterList.filter(c => c.floor === f && !reserved(c)).reduce((t, c) => t + (left.get(c.code) ?? 0), 0);
  for (const d of org.filter(o => !o.location)) {
    const pool = fixedFloor[d.dept] ? clusterList.filter(fixedFloor[d.dept]) : clusterList.filter(c => !reserved(c));
    const home = fixedFloor[d.dept] ? undefined : [3, 4, 5, 7, 8].sort((a, b) => floorRoom(b) - floorRoom(a))[0];
    for (const sub of [...d.subs].sort((a, b) => b.size - a.size)) {
      const people = Math.round(sub.size * 0.94);
      const need = Math.round(people * (sub.permanent ?? 0.75));
      const rank = /** @param {(typeof clusterList)[number]} c */ c => (left.get(c.code) ?? 0) - need + (c.floor === home ? 40 : 0);
      const target = [...pool].sort((a, b) => rank(b) - rank(a))[0];
      const fits = (left.get(target.code) ?? 0) >= need;
      if (!fits && people > 100) {
        // A large sub-department spread over two clusterList today
        const second = [...pool].filter(c => c !== target).sort((a, b) => rank(b) - rank(a))[0];
        const main = Math.round(people * 0.7);
        seatingRows.push({ c: target, dept: d.dept, sub: sub.name, people: main }, { c: second, dept: d.dept, sub: sub.name, people: people - main });
        left.set(target.code, (left.get(target.code) ?? 0) - Math.round(need * 0.7));
        left.set(second.code, (left.get(second.code) ?? 0) - (need - Math.round(need * 0.7)));
      } else {
        seatingRows.push({ c: target, dept: d.dept, sub: sub.name, people });
        left.set(target.code, (left.get(target.code) ?? 0) - need);
      }
    }
  }
  seatingRows.sort((a, b) => a.c.code.localeCompare(b.c.code) || a.dept.localeCompare(b.dept));
  /** @type {Cell[][]} */ const seating = [
    ['Marnix – seating plan per sub-department (08/2026)'],
    ['Floor', 'Zone', 'Cluster', 'Department', 'Subdepartment', 'People seated'],
  ];
  let lastFloor = 0;
  let lastZone = '';
  for (const r of seatingRows) {
    seating.push([
      r.c.floor !== lastFloor ? r.c.floor : null,
      r.c.floor !== lastFloor || r.c.zone !== lastZone ? r.c.zone : null,
      r.c.code,
      r.dept,
      r.sub || null,
      r.people,
    ]);
    lastFloor = r.c.floor;
    lastZone = r.c.zone;
  }
  if (errors) seating.push([9, 'MX4-Egmond', 'C99', 'Lending', 'Corporate Lending', 4]);
  // ---- Information barriers per team ----
  /** @type {Cell[][]} */ const ib = [['Business Line', 'Department', 'Subdepartment', 'DEPTname', 'Information barrier', 'Comment']];
  for (const d of org.filter(o => !o.location)) {
    d.subs.forEach((s, i) => {
      const comment =
        s.name === 'M&A Advisory'
          ? 'Private side: never next to Financial Markets'
          : s.name === 'Market Risk Management'
            ? 'Public side, no IB needed'
            : null;
      ib.push([i === 0 ? d.line : null, i === 0 ? d.dept : null, s.name, s.name || d.dept, IB_DEPARTMENTS.has(d.dept) ? 'Oui' : 'Non', comment]);
    });
  }
  if (errors) {
    ib.push([
      'Wholesale Banking',
      'Financial Markets',
      'Rates & Credit Trading',
      'Rates & Credit Trading',
      'Non',
      'Second answer from another survey',
    ]);
    ib.push(['Wholesale Banking', 'Financial Markets', 'Sales Corporate', 'Sales Corporate', 'Oui', null]);
  }
  ib.push(['Retail Banking', 'Retail Network', 'Branches East', 'Branches East', 'Non', 'Not in Marnix']);
  // ---- Overall co-presence & permanent overview ----
  /** @type {Cell[][]} */ const permanent = [['Département', 'Sous-département', 'Equipe', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi']];
  for (const d of org) {
    let firstDept = true;
    for (const s of d.subs) {
      if (s.permanent === undefined) continue;
      const teams = s.teams ?? [];
      if (!teams.length) {
        permanent.push([firstDept ? d.dept : null, s.name, s.name, null, null, null, null, null]);
        firstDept = false;
        continue;
      }
      teams.forEach((t, ti) => {
        const base = (s.size / teams.length) * s.permanent;
        const day = /** @param {number} f */ f => Math.round(base * f * (0.95 + rand() * 0.1));
        permanent.push([firstDept ? d.dept : null, ti === 0 ? s.name : null, t, day(1), day(1.03), day(1.05), day(1.02), day(0.85)]);
        firstDept = false;
      });
    }
  }
  /** @type {Cell[][]} */ const copresence = [
    ['Sous-département', 'Co-présence avec', 'Motif'],
    ['FX & Money Markets', 'Sales Corporates; Markets Middle Office', 'Desk coordination'],
    ['Rates & Credit Trading', 'Markets Middle Office', 'Trade capture'],
    ['Corporate Lending', 'Credit Risk WB; Loan Operations', 'Credit approval'],
    ['Payments & Cash Management', 'Payment Operations; Squad Payments', 'Product team'],
    ['Squad Lending', 'Corporate Lending', 'Product team'],
    ['Squad Retail', 'Digital Channels', 'Product team'],
    ['Data Engineering', 'Analytics & AI', 'Same platform'],
    ['KYC Operations', 'Compliance Advisory; Financial Crime', 'Escalations'],
    ['Accounting', 'Controlling', 'Monthly closing'],
    ['Contact Center', 'Customer Care', 'Second line support'],
    ['Investment Advisory', 'Wealth Planning', 'Client meetings'],
  ];
  if (errors) copresence.push(['Squad Mobile', 'Digital Channels', 'Team renamed?']);
  /** @type {Cell[][]} */ const ibMatrix = [
    ['', 'Financial Markets', 'Lending', 'Corporate Finance', 'Credit Risk'],
    ['Financial Markets', '', 'X', 'X', ''],
    ['Lending', 'X', '', '', ''],
    ['Corporate Finance', 'X', '', '', ''],
    ['Credit Risk', '', '', '', ''],
  ];
  /** @type {Cell[][]} */ const scenarios = [
    ['Scenario', 'Target occupancy', 'Comment'],
    ['Base', '80%', 'Current presence policy'],
    ['Peak Tuesday', '95%', 'All team days on Tuesday'],
    ['Flex', '70%', 'Two days on site'],
  ];
  // ---- Filled by hand: presence days (D-08) and department rules ----
  /** @type {Record<string, [string, string]>} */ const days = {
    'Financial Markets': ['Monday, Tuesday, Wednesday, Thursday, Friday', ''],
    Lending: ['Tuesday', 'Thursday'],
    'Transaction Services': ['Thursday', 'Monday'],
    'Corporate Finance': ['Tuesday', 'Wednesday'],
    'Customer Loyalty': ['Wednesday', 'Tuesday'],
    'Daily Banking': ['Thursday', 'Tuesday'],
    'Private Banking': ['Monday', 'Thursday'],
    'IT Delivery': ['Tuesday', 'Thursday'],
    Infrastructure: ['Wednesday', 'Monday'],
    'Data & Analytics': ['Tuesday', 'Friday'],
    'Credit Risk': ['Thursday', 'Tuesday'],
    'Market Risk': ['Wednesday', 'Monday'],
    'Non-Financial Risk': ['Monday', 'Wednesday'],
    Finance: ['Tuesday', 'Wednesday'],
    Treasury: ['Wednesday', 'Thursday'],
    'Human Resources': ['Thursday', 'Monday'],
    Legal: ['Monday', 'Thursday'],
    Compliance: ['Wednesday', 'Tuesday'],
    Operations: ['Tuesday', 'Thursday'],
  };
  /** @type {Record<string, string>} */ const preferredZones = {
    'Data & Analytics': 'C09, C10',
    'Private Banking': 'MX1-Egmond · 7',
    Legal: 'C31',
  };
  /** @type {Cell[][]} */ const prefs = [['Department', 'Sub-department', 'Mandatory days', 'Preferred days', 'Preferred zones']];
  for (const [dept, [m, p]] of Object.entries(days)) prefs.push([dept, null, m, p, preferredZones[dept] ?? null]);
  prefs.push(['Customer Loyalty', 'Contact Center', 'Monday, Tuesday, Wednesday, Thursday, Friday', '']);
  prefs.push(['Customer Loyalty', 'Customer Care', 'Monday, Tuesday, Wednesday, Thursday, Friday', '']);
  prefs.push(['IT Delivery', 'Squad Data Platform', 'Wednesday', 'Friday']);
  prefs.push(['Operations', 'Payment Operations', 'Monday, Wednesday', 'Friday']);
  /** @type {Cell[][]} */ const rules = [
    ['Department', 'Mandatory floor', 'Mandatory zones', 'Comment'],
    ['Financial Markets', 'Marnix · 6', null, 'Trading floor (requirements v0.2)'],
    ['Human Resources', 'Marnix · 8', null, 'Confidential files'],
  ];
  return [
    { name: 'UWP_2608.xlsx', workbook: workbook([['UWP', uwp]]) },
    { name: 'Simplified UWP.xlsx', workbook: workbook([['Simplified UWP', simplified]]) },
    { name: 'Marnix list headcount capacity per zone.xlsx', workbook: workbook([['Capacity', capacity]]) },
    { name: 'Information Barriers - teams.xlsx', workbook: workbook([['IB teams', ib]]) },
    { name: 'Marnix seating plan 2608.xlsx', workbook: workbook([['Seating', seating]]) },
    {
      name: 'Overall_CoPresence-Permanent.xlsx',
      workbook: workbook([
        ['Permanent_Overview', permanent],
        ['Co-presence rules', copresence],
        ['IB relationships', ibMatrix],
        ['Occupancy scenarios', scenarios],
      ]),
    },
    {
      name: 'Presence days and rules (filled in by hand).xlsx',
      workbook: workbook([
        ['Presence & preferences', prefs],
        ['Department rules', rules],
      ]),
    },
  ];
}
/** @typedef {string | number | null | undefined} Cell */
/**
 * @typedef {Object} SampleFile
 * @property {string} name
 * @property {SpreadsheetWorkbook} workbook
 */
/**
 * @typedef {Object} Sub
 * @property {string} name
 * @property {number} size
 * @property {string[]} [teams]
 * @property {number} [permanent] Observed share of people present every day (permanent presence teams).
 */
/**
 * @typedef {Object} Dept
 * @property {string} line
 * @property {string} dept
 * @property {Sub[]} subs
 * @property {string} [location] Whole department located elsewhere (not in the Marnix perimeter).
 */
