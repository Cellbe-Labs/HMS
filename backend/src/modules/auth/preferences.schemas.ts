import { z } from 'zod';

// A person's own settings. Unknown keys are dropped; the web app falls back to its defaults for missing ones.
export const preferencesBody = z.object({
  startPage: z.string().regex(/^\/[a-z0-9/_-]*$/i).max(120).nullable().default(null),
  textSize: z.enum(['small', 'normal', 'large']).default('normal'),
  language: z.enum(['en', 'hi']).default('en'),
});
export type Preferences = z.infer<typeof preferencesBody>;
