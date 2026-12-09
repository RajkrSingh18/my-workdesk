// JSON stored in TEXT columns (portable across MySQL / test DBs)
export const J = {
  s: (v) => (v === undefined || v === null ? null : JSON.stringify(v)),
  p: (s, fallback = null) => { if (s === null || s === undefined || s === '') return fallback; try { return JSON.parse(s); } catch { return fallback; } },
};
