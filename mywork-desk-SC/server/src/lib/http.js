import { z } from 'zod';
export const httpErr = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
export const parse = (schema, data) => schema.parse(data);
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');
export const zMonth = z.string().regex(/^\d{4}-\d{2}$/, 'Month must be YYYY-MM');
export const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:mm');
export const zTimeOpt = z.union([zTime, z.literal(''), z.null()]).optional();
export const zId = z.coerce.number().int().positive();
export const zPage = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(25) });
export const zReason = z.string().trim().min(3, 'Reason is required (min 3 characters)').max(500);
export const ok = (res, data, meta) => res.json(meta ? { data, meta } : data);
export const paginate = ({ page, pageSize }) => ({ skip: (page - 1) * pageSize, take: pageSize });
// strip control chars; React escapes output but stored text is also kept clean (XSS defence in depth)
export const clean = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim() : s);
export const cleanBody = (o) => {
  if (Array.isArray(o)) return o.map(cleanBody);
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, cleanBody(v)]));
  return clean(o);
};
