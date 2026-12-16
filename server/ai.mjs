// Optional AI features (weekly write-up, meal photo estimates) through the Claude API.
// Off unless ANTHROPIC_API_KEY is set in the server's .env.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

const MODEL = 'claude-opus-5-5';
let client = null;
export const aiConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY);
const getClient = () => (client ??= new Anthropic());

function check(response) {
  if (response.stop_reason === 'refusal') throw Object.assign(new Error('The AI declined this request.'), { status: 422 });
}

const Weekly = z.object({
  headline: z.string(),
  summary: z.string(),
  wins: z.array(z.string()),
  watch: z.array(z.string()),
  nextWeek: z.array(z.string()),
});

/** A short, friendly coach's review of the week from the computed numbers (no raw health records are sent). */
export async function weeklyReview(stats) {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low', format: zodOutputFormat(Weekly) },
    system: 'You are a supportive, practical personal trainer and health coach writing a short weekly review for one person in the UK. Use British English and plain words. Base everything only on the numbers given; if something is missing, do not guess it. Keep each item to one sentence. Never diagnose illness: if the numbers suggest strain (raised resting heart rate, poor sleep), suggest rest and, if it persists, speaking to a GP.',
    messages: [{ role: 'user', content: `Here is my week (thisWeek) compared with the week before (lastWeek), plus my goals and readiness. Write the review: a headline, a 2-3 sentence summary, up to 3 wins, up to 3 things to watch, and 3 concrete suggestions for next week.\n\n${JSON.stringify(stats)}` }],
  });
  check(response);
  if (!response.parsed_output) throw new Error('The AI reply could not be read.');
  return response.parsed_output;
}

const Meal = z.object({
  items: z.array(z.object({
    name: z.string(),
    portion: z.string(),
    kcal: z.number(),
    protein: z.number(),
    carbs: z.number(),
    fat: z.number(),
  })),
  confidence: z.enum(['low', 'medium', 'high']),
  note: z.string(),
});

/** Estimate the nutrition of a meal from a photo. */
export async function mealFromPhoto(base64, mediaType, hint = '') {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low', format: zodOutputFormat(Meal) },
    system: 'You estimate the nutrition of food in photos for a personal food log. List each distinct food with a realistic UK portion estimate and its calories (kcal) and protein, carbs and fat in grams. Be honest about uncertainty in the note (for example hidden oil or sauces). If the photo has no food, return no items and say so in the note.',
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
      { type: 'text', text: `Estimate the nutrition of this meal.${hint ? ` Extra detail from me: ${hint}` : ''}` },
    ] }],
  });
  check(response);
  if (!response.parsed_output) throw new Error('The AI reply could not be read.');
  return response.parsed_output;
}

const Label = z.object({
  name: z.string(),
  ingredients: z.string(),
  per100: z.object({
    kcal: z.number().nullable(), fat: z.number().nullable(), satFat: z.number().nullable(), sugars: z.number().nullable(),
    salt: z.number().nullable(), fibre: z.number().nullable(), protein: z.number().nullable(), carbs: z.number().nullable(),
  }),
  note: z.string(),
});

/** Read a food label photo: the ingredients list as written and the per-100 g nutrition table. */
export async function labelFromPhoto(base64, mediaType) {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low', format: zodOutputFormat(Label) },
    system: 'You transcribe UK food packaging. Copy the ingredients list exactly as printed (keep E-numbers and additive names). Read the per 100 g (or 100 ml) column of the nutrition table into numbers in grams (kcal for energy); use null for anything not visible. Name the product if it is visible, otherwise describe it briefly. Put anything unclear in the note.',
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
      { type: 'text', text: 'Read this food label.' },
    ] }],
  });
  check(response);
  if (!response.parsed_output) throw new Error('The AI reply could not be read.');
  return response.parsed_output;
}

const PlanEdit = z.object({
  actions: z.array(z.object({
    op: z.enum(['move', 'skip', 'change', 'add', 'avail']),
    id: z.string().nullable().describe('Session id for move, skip and change'),
    date: z.string().nullable().describe('YYYY-MM-DD: new date for move, date for add'),
    machine: z.enum(['bike', 'run', 'row', 'strength']).nullable(),
    type: z.enum(['recovery', 'endurance', 'long', 'tempo', 'sweetspot', 'threshold', 'vo2', 'sprint', 'test', 'strength']).nullable(),
    minutes: z.number().nullable(),
    weekday: z.number().nullable().describe('For avail: 0 = Monday ... 6 = Sunday'),
  })),
  reply: z.string(),
});

/** Turn a typed request ("busy Thursday, move my long ride") into changes to the training plan. */
export async function planEdit({ text, today, sessions }) {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low', format: zodOutputFormat(PlanEdit) },
    system: `You rearrange one person's training week from what they type. You get today's date and their planned sessions (id, date, weekday, machine, type, minutes, done). Reply with actions:
- move: id + date (YYYY-MM-DD) to put a session on another day. Prefer a day with nothing planned, keep hard sessions (long, threshold, vo2, sprint, sweetspot, test) apart and in the same week if possible.
- skip: id, to drop a session.
- change: id + any of type, minutes, machine.
- add: date, machine, type, minutes for a new session.
- avail: weekday (0 = Monday) + minutes (0 = can no longer train that day), only when they say it is permanent ("every", "from now on", "Thursdays").
Only touch sessions that are not done and dated today or later unless asked. Use only ids from the list. If you can't tell what they want, return no actions and ask in the reply. The reply is one or two plain British English sentences saying what you changed. Set fields you don't use to null.`,
    messages: [{ role: 'user', content: `Today is ${today}.\nSessions:\n${JSON.stringify(sessions)}\n\nMy request: ${text}` }],
  });
  check(response);
  if (!response.parsed_output) throw new Error('The AI reply could not be read.');
  return response.parsed_output;
}
