import { z } from 'zod';

import {
  FEEDBACK_MAX_SCREENSHOTS, FEEDBACK_MODULES, FEEDBACK_PRIORITIES, FEEDBACK_STATUSES, FEEDBACK_TYPES,
} from '@/lib/feedback/constants';

const required = (label, min = 3, max = 2000) => z.string({ error: `${label} is required` })
  .trim()
  .min(min, `${label}: write at least ${min} characters`)
  .max(max, `${label} is too long`);

const oneOf = (values, label) => z.enum(values, { error: `Select the ${label}` });

// Screenshots are uploaded first through /api/ticketing/files; only their ids travel here.
const screenshotSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/, 'Upload the screenshot again'),
  file_name: z.string().trim().max(200).optional().default('screenshot'),
  type: z.enum(['image/jpeg', 'image/png']),
});

/** Every field is required: the store says where, what, why, how it should work and shows it. */
export const feedbackCreateSchema = z.object({
  module: oneOf(FEEDBACK_MODULES, 'module'),
  type: oneOf(Object.keys(FEEDBACK_TYPES), 'type of feedback'),
  priority: oneOf(Object.keys(FEEDBACK_PRIORITIES), 'priority'),
  title: required('Title', 5, 120),
  reference: required('Where it happened (ticket / order / invoice no. or page)', 2, 200),
  current: required('What is happening now', 10),
  expected: required('What should change', 10),
  solution: required('Suggested solution', 10),
  impact: required('Who / how many customers it affects', 3, 500),
  contact: required('Contact person', 2, 120),
  screenshots: z.array(screenshotSchema)
    .min(1, 'Attach at least one screenshot')
    .max(FEEDBACK_MAX_SCREENSHOTS, `Attach at most ${FEEDBACK_MAX_SCREENSHOTS} screenshots`),
});

/** Head office: move the feedback along and reply to the store. */
export const feedbackUpdateSchema = z.object({
  status: oneOf(Object.keys(FEEDBACK_STATUSES), 'status'),
  reply: z.string().trim().max(2000).optional().default(''),
});
