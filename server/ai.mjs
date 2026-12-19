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

// ---------- Virtual doctor: blood test reading, health report and chat ----------
// The AI is a health assistant, not a doctor: it explains, flags and suggests what to ask a GP.

const SAFETY = `You are not a doctor and must never claim to be one or give a diagnosis. You can explain results, say what they commonly mean, and suggest sensible lifestyle steps and questions to take to a GP.
Rules:
- Anything that could be an emergency (chest pain, trouble breathing, stroke signs, heavy bleeding, collapse, severe allergic reaction, thoughts of self-harm): tell them to call 999 or go to A&E first, and say little else.
- Results well outside the range, new or worsening symptoms, or anything that needs a prescription, a change to medication or a referral: tell them to book a GP appointment (or call NHS 111 if it is out of hours) and say how soon (today, this week, routine).
- Never tell anyone to start, stop or change a prescribed medicine. Supplements: only "worth discussing with your GP or pharmacist", with the reason, and mention interactions with their listed medicines.
- Use only the data given. If something needed is missing, say what test or detail would help rather than guessing.
- UK context: NHS services, UK units (mmol/L, µmol/L, g/L), British English, plain words a non-medic understands.`;

const LabRead = z.object({
  lab: z.string().describe('Lab or clinic name if printed, otherwise empty'),
  takenOn: z.string().nullable().describe('Date the sample was taken, YYYY-MM-DD, or null if not shown'),
  markers: z.array(z.object({
    name: z.string().describe('Marker name as printed'),
    key: z.string().describe('Short standard name, e.g. haemoglobin, hba1c, ldl-cholesterol, ferritin, vitamin-d, tsh, egfr, alt, crp, testosterone'),
    category: z.enum(['Blood count', 'Heart & cholesterol', 'Metabolism & diabetes', 'Liver', 'Kidney', 'Thyroid', 'Hormones', 'Iron', 'Vitamins & minerals', 'Inflammation', 'Muscle', 'Cancer markers', 'Urine', 'Other']),
    value: z.number().nullable().describe('Numeric result; null if the result is text only'),
    text: z.string().nullable().describe('Text result such as "Negative" or "<0.5" when not a plain number'),
    unit: z.string(),
    low: z.number().nullable().describe('Lower end of the reference range, null if none'),
    high: z.number().nullable().describe('Upper end of the reference range, null if none'),
    refText: z.string().nullable().describe('The reference range exactly as printed'),
    flag: z.enum(['low', 'normal', 'high', 'borderline', 'unknown']),
  })),
  note: z.string().describe('Anything unclear, unreadable or missing'),
});

/** Read a blood test report (PDF pages or photos) into markers with units and reference ranges. */
export async function readLabReport(files) {
  const blocks = files.map((f) => (f.mediaType === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
    : { type: 'image', source: { type: 'base64', media_type: f.mediaType, data: f.data } }));
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: 'low', format: zodOutputFormat(LabRead) },
    system: 'You transcribe UK blood, urine and body test reports into structured data. Copy every result exactly: the number, its unit and the reference range printed beside it. Do not convert units. For "<5" style results set text to "<5" and value to 5. Use the flag the lab printed (H/L, high/low, asterisks); if none, compare to the range. Ignore pages with no results. If it is not a test report, return no markers and say so in the note.',
    messages: [{ role: 'user', content: [...blocks, { type: 'text', text: 'Read every test result in this report.' }] }],
  });
  check(response);
  if (!response.parsed_output) throw new Error('The AI reply could not be read.');
  return response.parsed_output;
}

const Area = z.object({
  area: z.string().describe('e.g. Heart & circulation, Blood sugar, Liver, Kidneys, Iron & energy, Hormones, Vitamins, Inflammation, Sleep & recovery, Fitness, Weight & body'),
  status: z.enum(['good', 'watch', 'act']),
  summary: z.string().describe('One or two sentences on what the numbers show'),
  evidence: z.array(z.string()).describe('The specific results behind it, e.g. "LDL 3.4 mmol/L (target under 3.0)"'),
  actions: z.array(z.string()),
});
const Report = z.object({
  headline: z.string(),
  summary: z.string().describe('3-4 sentences, overall picture'),
  urgent: z.string().nullable().describe('Only if something needs a GP within days or urgent care; otherwise null'),
  areas: z.array(Area),
  plan: z.object({
    exercise: z.array(z.string()), nutrition: z.array(z.string()), sleep: z.array(z.string()),
    supplementsToDiscuss: z.array(z.string()), lifestyle: z.array(z.string()),
  }),
  askYourGp: z.array(z.string()).describe('Questions or follow-ups to raise with a GP'),
  retest: z.array(z.string()).describe('What to re-test and when, e.g. "Vitamin D in 3 months after the winter"'),
  missing: z.array(z.string()).describe('Useful data that is missing, e.g. no blood pressure readings'),
});

/** A full health report from blood tests, wearables, training, food and history (like a doctor's review letter). */
export async function healthReport(context) {
  const stream = getClient().messages.stream({
    model: MODEL,
    max_tokens: 32000,
    output_config: { effort: 'high', format: zodOutputFormat(Report) },
    system: `You write a personal health review for one person from their blood tests, wearable data, training, food log and medical history, in the style of a preventive-health clinic's results letter: clear, warm, specific and practical.\n${SAFETY}\nOrder areas with "act" first, then "watch", then "good". Tie every point to a number from the data. Make the plan concrete (e.g. "2 x 30 min zone 2 rides a week" not "exercise more"), fitting the training they already do. Keep it to what matters: at most 8 areas and 4 items per plan list.`,
    messages: [{ role: 'user', content: `Today is ${new Date().toISOString().slice(0, 10)}. Here is everything I have:\n\n${JSON.stringify(context)}` }],
  });
  const response = await stream.finalMessage();
  check(response);
  const text = response.content.find((b) => b.type === 'text')?.text;
  if (!text) throw new Error('The AI reply could not be read.');
  return Report.parse(JSON.parse(text));
}

/** Chat with the health assistant. history: [{ role: 'user'|'assistant', text }]. Returns the reply text. */
export async function doctorChat({ history, context }) {
  const messages = history.map((m) => ({ role: m.role, content: m.text }));
  const response = await getClient().messages.create({
    model: MODEL,
    max_tokens: 8000,
    output_config: { effort: 'medium' },
    system: [
      { type: 'text', text: `You are the health assistant inside a personal fitness app in the UK. You help one person understand their blood tests, wearable data, symptoms and training, like a knowledgeable friend who works in a GP surgery.\n${SAFETY}\nStyle: answer in a few short paragraphs or a short list, under 250 words unless they ask for detail. Mention their own numbers when they help. When symptoms are mentioned, ask one or two useful follow-up questions (how long, how bad, anything else) before suggesting causes, and always say when to see a GP. End with a one-line reminder to check with a GP only when the topic is medical, not for general fitness questions.` },
      { type: 'text', text: `This person's data (refreshed each conversation):\n${JSON.stringify(context)}`, cache_control: { type: 'ephemeral' } },
    ],
    messages,
  });
  check(response);
  return response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

const RecipeEstimate = z.object({
  items: z.array(z.object({
    name: z.string(), grams: z.number(), kcal: z.number(), protein: z.number(), carbs: z.number(), fat: z.number(),
    fibre: z.number(), sugars: z.number(), satFat: z.number(), salt: z.number(),
  })),
  note: z.string(),
});

/** Nutrition for each ingredient line of a recipe (used when the recipe page doesn't give nutrition). */
export async function recipeEstimate({ name, servings, ingredients }) {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 8000,
    output_config: { effort: 'low', format: zodOutputFormat(RecipeEstimate) },
    system: 'You estimate nutrition for recipe ingredients for a personal UK food log. For each ingredient line give a short food name, its weight in grams (convert cups, spoons and "1 onion" to realistic grams), and kcal, protein, carbs, fat, fibre, sugars, saturated fat and salt in grams for that amount, using standard UK/USDA composition values. Skip water, salt "to taste" and garnishes under 5 kcal. Totals are for the whole recipe, not per serving. Mention any big guesses in the note.',
    messages: [{ role: 'user', content: `Recipe: ${name} (serves ${servings})\nIngredients:\n${ingredients.join('\n')}` }],
  });
  check(response);
  if (!response.parsed_output) throw new Error('The AI reply could not be read.');
  return response.parsed_output;
}

const Translation = z.object({ translations: z.array(z.string()) });

/** Translate short UI strings (keeps numbers, units, emoji and placeholders like {name} as they are). */
export async function translateStrings(language, strings) {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: 'low', format: zodOutputFormat(Translation) },
    system: `You translate the interface of a fitness and health app from British English into ${language}. Translate each string in order and return exactly as many strings. Keep them short and natural for app buttons and labels. Do not translate brand names (Pulse, Garmin, Withings, Strava, KICKR, Zwift, Oura, Fitbit, Polar, Hevy, Apple Health, Home Assistant, Claude), units, numbers, emoji, or anything in {curly braces}. If a string is only a number, symbol or brand, return it unchanged.`,
    messages: [{ role: 'user', content: JSON.stringify(strings) }],
  });
  check(response);
  const out = response.parsed_output?.translations;
  if (!out || out.length !== strings.length) throw new Error('The translation came back incomplete.');
  return out;
}

// ---------- Voice PT: personal lines for the coach in your headphones ----------
const VoiceLines = z.object({
  intro: z.string(),
  exercises: z.array(z.object({ name: z.string(), cues: z.array(z.string()) })),
  outro: z.string(),
});
const STYLE_NOTE = {
  calm: 'calm, warm and reassuring, like a physio-minded PT',
  upbeat: 'upbeat and encouraging, like a friendly PT who is genuinely pleased to see them',
  tough: 'firm and demanding but never rude or insulting, like a no-nonsense strength coach',
};

/** Short spoken lines for one strength session: an opening brief, two form cues per exercise and a sign-off. */
export async function voiceCoachLines({ first, style, planName, dayName, exercises, lastNote }) {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 3000,
    output_config: { effort: 'low', format: zodOutputFormat(VoiceLines) },
    system: `You are a personal trainer speaking through someone's headphones during a gym session in the UK. Your tone is ${STYLE_NOTE[style] ?? STYLE_NOTE.upbeat}. Everything you write is read aloud by a text-to-speech voice, so: British English, plain spoken words, no emoji, no symbols, no lists, no abbreviations like "kg" or "x" (say "kilos", "sets of"), short sentences.
- intro: 2 or 3 sentences, under 45 words. Greet them by first name if given, say what today's session is, and use their history (last time, targets, deloads, records) to set one clear focus for today. Do not list every exercise.
- exercises: for each exercise name exactly as given, two form cues of at most 12 words each. The first is the single most useful setup or technique cue; the second is a cue for mid-set (breathing, tempo, bracing, range). Safe, standard coaching only.
- outro: one sentence under 20 words to finish, mentioning recovery (water, food or sleep).
Base anything about their progress only on the data given. Never mention injuries or medical advice.`,
    messages: [{ role: 'user', content: `First name: ${first || 'not given'}\nPlan: ${planName}\nToday: ${dayName}\n${lastNote ? `Their note after last session: ${lastNote}\n` : ''}Exercises with today's targets and last time:\n${JSON.stringify(exercises)}` }],
  });
  check(response);
  if (!response.parsed_output) throw new Error('The AI reply could not be read.');
  return response.parsed_output;
}
