import { z } from 'zod';

const text = (max) => z.string().trim().max(max);

const customer = z.object({
  party_id: z.coerce.number().int().positive(),
  name:     text(200).min(1),
  mobile:   z.preprocess((v) => (v === '' ? null : v), text(30).nullable().optional()),
});

const jc = z.object({
  id:   z.coerce.number().int().positive('Select the Jewelry Consultant'),
  name: text(200).min(1, 'Select the Jewelry Consultant'),
});

/** One "Did the sale happen?" answer from the end-of-visit popup. Store, login and the bill check come from the server. */
export const lossOfSaleEventSchema = z.object({
  customer,
  jc,
  saleHappened: z.boolean(),
  warned:       z.boolean().default(false),
});

const answerValue = z.union([z.string().max(2000), z.number(), z.array(z.string().max(300)).max(50), z.null()]);

/** One loss of sale form. The answers are checked against the current questions on the server (lib/lossOfSale/questions). */
export const lossOfSaleRecordSchema = z.object({
  clientId:  z.string().regex(/^[A-Za-z0-9-]{8,64}$/, 'Invalid request'),
  eventId:   z.string().regex(/^[a-f0-9]{24}$/).nullable().optional(),
  source:    z.enum(['end_visit', 'manual']).default('manual'),
  customer,
  jc,
  answers:   z.record(z.string().regex(/^[a-z0-9_]{1,40}$/), answerValue),
  otherText: z.record(z.string().regex(/^[a-z0-9_]{1,40}$/), z.string().max(300)).default({}),
});
