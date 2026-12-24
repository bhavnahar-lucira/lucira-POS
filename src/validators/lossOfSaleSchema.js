import { z } from 'zod';

const text = (max) => z.string().trim().max(max);

/** One "Did the sale happen?" answer from the end-of-visit popup. Store, login and the bill check come from the server. */
export const lossOfSaleEventSchema = z.object({
  customer: z.object({
    party_id: z.coerce.number().int().positive(),
    name:     text(200).min(1),
    mobile:   z.preprocess((v) => (v === '' ? null : v), text(30).nullable().optional()),
  }),
  jc: z.object({
    id:   z.coerce.number().int().positive('Select the Jewelry Consultant'),
    name: text(200).min(1, 'Select the Jewelry Consultant'),
  }),
  saleHappened: z.boolean(),
  warned:       z.boolean().default(false),
  formOpened:   z.boolean().default(false),
});
