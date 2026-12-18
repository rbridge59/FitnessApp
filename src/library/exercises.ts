// Exercise library: how to do each move, the muscles it works, common mistakes and an animated demo.
// Written for this app. The demo is a simple moving figure (see ExerciseDemo); "Watch a video" opens a
// YouTube search so people can pick a coach they like.

export type Pattern = 'squat' | 'hinge' | 'lunge' | 'pushup' | 'bench' | 'press' | 'row' | 'curl' | 'raise' | 'plank' | 'bridge' | 'calf' | 'jacks' | 'deadbug' | 'dip' | 'shrug' | 'stepup';
export type Equipment = 'none' | 'dumbbells' | 'bench' | 'mat';
export type Muscle = 'Quads' | 'Glutes' | 'Hamstrings' | 'Calves' | 'Chest' | 'Back' | 'Shoulders' | 'Biceps' | 'Triceps' | 'Core' | 'Traps' | 'Whole body' | 'Forearms' | 'Lower back' | 'Adductors';

export interface Exercise {
  id: string; name: string; aliases?: string[];
  muscles: Muscle[]; equipment: Equipment[]; pattern: Pattern;
  level: 'Beginner' | 'Intermediate';
  steps: string[]; mistakes: string[]; easier?: string; harder?: string;
}

const E = (x: Exercise) => x;

export const EXERCISES: Exercise[] = [
  // ---------- Legs ----------
  E({ id: 'squat', name: 'Bodyweight squat', aliases: ['Squats', 'Squat', 'Air squat'], muscles: ['Quads', 'Glutes'], equipment: ['none'], pattern: 'squat', level: 'Beginner',
    steps: ['Stand with feet a little wider than your hips, toes turned out slightly.', 'Breathe in, then sit your hips back and down as if onto a low chair.', 'Keep your chest up and knees tracking over your toes.', 'Go as low as you can with a flat back, then push through the whole foot to stand.'],
    mistakes: ['Heels lifting off the floor', 'Knees caving inwards', 'Rounding the lower back at the bottom'],
    easier: 'Squat down to a chair or bench and stand back up.', harder: 'Goblet squat holding a dumbbell.' }),
  E({ id: 'goblet-squat', name: 'Goblet squat', aliases: ['Goblet squats'], muscles: ['Quads', 'Glutes', 'Core'], equipment: ['dumbbells'], pattern: 'squat', level: 'Beginner',
    steps: ['Hold one dumbbell upright against your chest, elbows pointing down.', 'Feet shoulder-width, toes slightly out.', 'Sit down between your heels, elbows brushing the inside of your knees.', 'Drive up through your heels, keeping the weight close to your chest.'],
    mistakes: ['Letting the dumbbell drift away from the chest', 'Leaning far forward', 'Cutting the depth short'],
    easier: 'Bodyweight squat to a bench.', harder: 'Pause for two seconds at the bottom.' }),
  E({ id: 'rdl', name: 'Romanian deadlift (dumbbells)', aliases: ['Romanian deadlifts', 'RDL', 'Dumbbell Romanian deadlift', 'Romanian deadlift'], muscles: ['Hamstrings', 'Glutes', 'Back'], equipment: ['dumbbells'], pattern: 'hinge', level: 'Intermediate',
    steps: ['Stand tall holding dumbbells in front of your thighs, knees soft.', 'Push your hips back and let the weights slide down your legs.', 'Keep your back flat and the weights close; stop when you feel a strong stretch in your hamstrings (usually mid-shin).', 'Squeeze your glutes to bring your hips forward and stand tall.'],
    mistakes: ['Rounding the back to reach lower', 'Bending the knees into a squat', 'Letting the dumbbells swing away from the legs'],
    easier: 'Practise the hip hinge with a broomstick along your back.', harder: 'Single-leg Romanian deadlift.' }),
  E({ id: 'reverse-lunge', name: 'Reverse lunge', aliases: ['Lunges', 'Lunge'], muscles: ['Quads', 'Glutes'], equipment: ['none', 'dumbbells'], pattern: 'lunge', level: 'Beginner',
    steps: ['Stand tall, feet hip-width.', 'Step one foot a long stride back and lower until both knees are bent to about 90°.', 'Keep your front shin fairly upright and your torso tall.', 'Push through the front heel to step back to standing. Swap legs or finish one side.'],
    mistakes: ['Front knee shooting far past the toes', 'Back knee slamming the floor', 'Leaning the torso forward'],
    easier: 'Hold a wall or chair for balance.', harder: 'Hold dumbbells at your sides.' }),
  E({ id: 'walking-lunge', name: 'Walking lunge', muscles: ['Quads', 'Glutes'], equipment: ['none', 'dumbbells'], pattern: 'lunge', level: 'Intermediate',
    steps: ['Step forward into a lunge, lowering the back knee towards the floor.', 'Push through the front foot and bring the back leg through into the next lunge.', 'Keep your hips level and your chest up.', 'Count each leg as one rep unless your plan says otherwise.'],
    mistakes: ['Short steps that push the knee far forward', 'Wobbling side to side', 'Rushing the reps'] }),
  E({ id: 'split-squat', name: 'Split squat', muscles: ['Quads', 'Glutes'], equipment: ['none', 'dumbbells'], pattern: 'lunge', level: 'Beginner',
    steps: ['Stand in a long split stance, back heel raised.', 'Lower straight down until the back knee nearly touches the floor.', 'Keep most of your weight on the front foot.', 'Drive back up without moving your feet.'],
    mistakes: ['Stance too short', 'Pushing off the back foot', 'Torso tipping forward'] }),
  E({ id: 'bulgarian-split-squat', name: 'Bulgarian split squat', aliases: ['Bulgarian split squats', 'Rear-foot elevated split squat'], muscles: ['Quads', 'Glutes'], equipment: ['bench', 'dumbbells'], pattern: 'lunge', level: 'Intermediate',
    steps: ['Stand a stride in front of a bench and rest the top of your back foot on it.', 'Lower straight down until your front thigh is about parallel.', 'Keep your front knee in line with your toes.', 'Drive through the front heel to stand.'],
    mistakes: ['Standing too close to the bench', 'Bouncing off the back foot', 'Front heel lifting'],
    easier: 'Split squat with the back foot on the floor.' }),
  E({ id: 'step-up', name: 'Step-up (bench)', aliases: ['Step-up', 'Step ups'], muscles: ['Quads', 'Glutes'], equipment: ['bench'], pattern: 'stepup', level: 'Beginner',
    steps: ['Place one whole foot on a sturdy bench or step.', 'Lean slightly forward and push through that foot to stand up on the bench.', 'Control the way down; don\'t drop.', 'Keep the work in the top leg rather than pushing off the floor.'],
    mistakes: ['Bouncing off the bottom foot', 'Knee caving in', 'A bench that is too high to control'] }),
  E({ id: 'glute-bridge', name: 'Glute bridge', aliases: ['Bridge'], muscles: ['Glutes', 'Hamstrings'], equipment: ['mat'], pattern: 'bridge', level: 'Beginner',
    steps: ['Lie on your back, knees bent, feet flat and hip-width apart.', 'Brace your stomach and press through your heels.', 'Lift your hips until your body is straight from knees to shoulders.', 'Squeeze your glutes for a second at the top, then lower slowly.'],
    mistakes: ['Arching the lower back at the top', 'Pushing through the toes', 'Rushing the lowering'],
    harder: 'Single-leg bridge or hip thrust off a bench.' }),
  E({ id: 'hip-thrust', name: 'Hip thrust (bench)', aliases: ['Hip thrust'], muscles: ['Glutes', 'Hamstrings'], equipment: ['bench', 'dumbbells'], pattern: 'bridge', level: 'Intermediate',
    steps: ['Sit on the floor with your upper back against the side of a bench, a dumbbell on your hips.', 'Feet flat, shins vertical at the top.', 'Drive your hips up until your body is flat from knees to shoulders, chin tucked.', 'Pause, then lower under control.'],
    mistakes: ['Over-arching the lower back', 'Feet too far forward (hamstrings take over)', 'Head thrown back'] }),
  E({ id: 'calf-raise', name: 'Calf raise', aliases: ['Calf raises'], muscles: ['Calves'], equipment: ['none', 'dumbbells'], pattern: 'calf', level: 'Beginner',
    steps: ['Stand tall, balls of your feet on a step if you have one.', 'Rise as high as you can onto your toes.', 'Pause for a second at the top.', 'Lower slowly until your heels drop below the step.'],
    mistakes: ['Bouncing', 'Rolling onto the outside of the feet', 'Half reps'] }),
  E({ id: 'single-leg-calf-raise', name: 'Single-leg calf raise', muscles: ['Calves'], equipment: ['none', 'dumbbells'], pattern: 'calf', level: 'Intermediate',
    steps: ['Stand on one foot, holding a wall for balance.', 'Rise onto your toes as high as you can.', 'Pause, then lower slowly with control.', 'Do all reps on one side, then swap.'],
    mistakes: ['Bending the knee to help', 'Rushing the lowering'] }),
  // ---------- Push ----------
  E({ id: 'pushup', name: 'Push-up', aliases: ['Push-ups', 'Press-up', 'Press-ups', 'Pushup'], muscles: ['Chest', 'Triceps', 'Shoulders', 'Core'], equipment: ['none'], pattern: 'pushup', level: 'Beginner',
    steps: ['Hands just wider than your shoulders, body straight from head to heels.', 'Brace your stomach and glutes.', 'Lower your chest towards the floor, elbows about 45° from your body.', 'Press the floor away to straighten your arms.'],
    mistakes: ['Hips sagging or piking up', 'Elbows flaring straight out', 'Head dropping before the chest'],
    easier: 'Incline push-up with hands on a bench, or knees down.', harder: 'Feet raised on a bench.' }),
  E({ id: 'incline-pushup', name: 'Incline push-up', muscles: ['Chest', 'Triceps', 'Shoulders'], equipment: ['bench'], pattern: 'pushup', level: 'Beginner',
    steps: ['Hands on the edge of a bench or worktop, body in a straight line.', 'Lower your chest to the edge with elbows at about 45°.', 'Push back up to straight arms.', 'The higher the surface, the easier it is.'],
    mistakes: ['Hips sagging', 'Only moving a few centimetres'] }),
  E({ id: 'db-bench', name: 'Dumbbell bench press', aliases: ['Bench press', 'DB bench press'], muscles: ['Chest', 'Triceps', 'Shoulders'], equipment: ['dumbbells', 'bench'], pattern: 'bench', level: 'Beginner',
    steps: ['Lie on the bench with feet flat, a dumbbell in each hand over your chest.', 'Squeeze your shoulder blades together and down.', 'Lower the dumbbells to the sides of your chest, elbows about 45° from your body.', 'Press up and slightly in until your arms are straight.'],
    mistakes: ['Elbows flared out at 90°', 'Bouncing the weights', 'Feet off the floor or hips lifting'] }),
  E({ id: 'incline-db-press', name: 'Incline dumbbell press', muscles: ['Chest', 'Shoulders', 'Triceps'], equipment: ['dumbbells', 'bench'], pattern: 'bench', level: 'Intermediate',
    steps: ['Set the bench to about 30°.', 'Start with the dumbbells over your upper chest.', 'Lower them to the top of your chest under control.', 'Press back up, keeping your shoulder blades pinned to the bench.'],
    mistakes: ['Bench set too steep (turns into a shoulder press)', 'Arching off the bench'] }),
  E({ id: 'incline-db-fly', name: 'Incline dumbbell fly', aliases: ['Dumbbell fly', 'Chest fly'], muscles: ['Chest'], equipment: ['dumbbells', 'bench'], pattern: 'bench', level: 'Intermediate',
    steps: ['Lie on a bench at about 30° with light dumbbells above your chest, palms facing.', 'With a slight fixed bend in the elbows, open your arms wide in an arc.', 'Stop when you feel a stretch across your chest.', 'Hug the weights back together over your chest.'],
    mistakes: ['Going too heavy and turning it into a press', 'Dropping the elbows too low'] }),
  E({ id: 'shoulder-press', name: 'Dumbbell shoulder press', aliases: ['Shoulder press', 'Seated shoulder press', 'Seated dumbbell shoulder press', 'Overhead press'], muscles: ['Shoulders', 'Triceps'], equipment: ['dumbbells'], pattern: 'press', level: 'Beginner',
    steps: ['Sit or stand tall with dumbbells at shoulder height, palms forward.', 'Brace your stomach so your lower back doesn\'t arch.', 'Press the weights up until your arms are straight over your shoulders.', 'Lower slowly back to shoulder height.'],
    mistakes: ['Leaning back to push the weight up', 'Stopping halfway', 'Shrugging the shoulders to the ears'] }),
  E({ id: 'arnold-press', name: 'Arnold press', muscles: ['Shoulders', 'Triceps'], equipment: ['dumbbells'], pattern: 'press', level: 'Intermediate',
    steps: ['Start with dumbbells in front of your shoulders, palms facing you.', 'As you press up, rotate your palms to face forward.', 'Finish with straight arms overhead.', 'Reverse the rotation on the way down.'],
    mistakes: ['Rushing the turn', 'Arching the lower back'] }),
  E({ id: 'lateral-raise', name: 'Lateral raise', aliases: ['Lateral raises', 'Side raise'], muscles: ['Shoulders'], equipment: ['dumbbells'], pattern: 'raise', level: 'Beginner',
    steps: ['Stand tall with light dumbbells at your sides, elbows slightly bent.', 'Raise your arms out to the side until they are level with your shoulders.', 'Lead with your elbows, not your hands.', 'Lower slowly over two to three seconds.'],
    mistakes: ['Swinging the body to lift', 'Going too heavy', 'Shrugging as you lift'] }),
  E({ id: 'bench-dip', name: 'Bench dip', aliases: ['Dips'], muscles: ['Triceps', 'Chest'], equipment: ['bench'], pattern: 'dip', level: 'Beginner',
    steps: ['Sit on the edge of a bench, hands beside your hips, fingers forward.', 'Slide off the bench with legs out, heels on the floor.', 'Bend your elbows straight back to lower your hips.', 'Push up until your arms are straight.'],
    mistakes: ['Going so deep the shoulders hurt', 'Elbows flaring sideways', 'Hips drifting away from the bench'],
    easier: 'Bend your knees and keep feet closer.' }),
  E({ id: 'triceps-extension', name: 'Overhead triceps extension', aliases: ['Triceps extension'], muscles: ['Triceps'], equipment: ['dumbbells'], pattern: 'press', level: 'Beginner',
    steps: ['Hold one dumbbell overhead with both hands, arms straight.', 'Keep your elbows pointing forward and close to your head.', 'Bend your elbows to lower the weight behind your head.', 'Straighten your arms to lift it back up.'],
    mistakes: ['Elbows flaring out wide', 'Arching the lower back'] }),
  // ---------- Pull ----------
  E({ id: 'one-arm-row', name: 'One-arm dumbbell row', aliases: ['Dumbbell rows', 'Dumbbell row', 'Single-arm row'], muscles: ['Back', 'Biceps'], equipment: ['dumbbells', 'bench'], pattern: 'row', level: 'Beginner',
    steps: ['Put one hand and knee on a bench, back flat and roughly level.', 'Let the dumbbell hang straight down from your shoulder.', 'Pull your elbow up towards your hip, squeezing your shoulder blade back.', 'Lower slowly until the arm is straight.'],
    mistakes: ['Twisting the torso to lift', 'Pulling towards the chest instead of the hip', 'Rounded back'] }),
  E({ id: 'chest-supported-row', name: 'Chest-supported row', muscles: ['Back', 'Biceps'], equipment: ['dumbbells', 'bench'], pattern: 'row', level: 'Beginner',
    steps: ['Set a bench to about 30° and lie face down on it, dumbbells hanging.', 'Pull both elbows back past your body.', 'Squeeze your shoulder blades together at the top.', 'Lower under control.'],
    mistakes: ['Lifting the chest off the bench', 'Shrugging instead of rowing'] }),
  E({ id: 'rear-delt-fly', name: 'Rear-delt fly', aliases: ['Reverse fly'], muscles: ['Shoulders', 'Back'], equipment: ['dumbbells'], pattern: 'row', level: 'Beginner',
    steps: ['Hinge forward with a flat back, light dumbbells hanging, palms facing.', 'With a soft bend in the elbows, raise your arms out to the side.', 'Stop at shoulder height and squeeze between your shoulder blades.', 'Lower slowly.'],
    mistakes: ['Too heavy, so the back swings', 'Bending the elbows into a row'] }),
  E({ id: 'pullover', name: 'Dumbbell pullover', muscles: ['Back', 'Chest'], equipment: ['dumbbells', 'bench'], pattern: 'bench', level: 'Intermediate',
    steps: ['Lie on a bench holding one dumbbell with both hands over your chest.', 'Keep a slight bend in the elbows and lower the weight back over your head.', 'Stop when your arms are in line with your body or you feel a good stretch.', 'Pull it back over your chest.'],
    mistakes: ['Bending the elbows a lot (turns into a triceps move)', 'Arching the lower back'] }),
  E({ id: 'shrug', name: 'Dumbbell shrug', aliases: ['Shrugs'], muscles: ['Traps'], equipment: ['dumbbells'], pattern: 'shrug', level: 'Beginner',
    steps: ['Stand tall with heavy dumbbells at your sides.', 'Lift your shoulders straight up towards your ears.', 'Hold for a second.', 'Lower all the way down.'],
    mistakes: ['Rolling the shoulders', 'Bending the elbows'] }),
  E({ id: 'curl', name: 'Dumbbell curl', aliases: ['Bicep curls', 'Biceps curl', 'Bicep curl'], muscles: ['Biceps'], equipment: ['dumbbells'], pattern: 'curl', level: 'Beginner',
    steps: ['Stand with dumbbells at your sides, palms forward.', 'Keep your elbows by your ribs.', 'Curl the weights up towards your shoulders.', 'Lower slowly to straight arms.'],
    mistakes: ['Swinging with the back', 'Elbows drifting forward', 'Half reps at the bottom'] }),
  E({ id: 'hammer-curl', name: 'Hammer curl', muscles: ['Biceps'], equipment: ['dumbbells'], pattern: 'curl', level: 'Beginner',
    steps: ['Hold dumbbells at your sides with palms facing each other.', 'Keep that grip and curl the weights up.', 'Elbows stay by your sides.', 'Lower slowly.'],
    mistakes: ['Swinging', 'Rotating the wrists'] }),
  // ---------- Core and conditioning ----------
  E({ id: 'plank', name: 'Plank', muscles: ['Core', 'Shoulders'], equipment: ['mat'], pattern: 'plank', level: 'Beginner',
    steps: ['Forearms on the floor, elbows under your shoulders.', 'Step your feet back so your body is straight from head to heels.', 'Squeeze your glutes and brace as if about to be poked in the stomach.', 'Breathe steadily and hold.'],
    mistakes: ['Hips sagging', 'Bottom high in the air', 'Holding your breath'],
    easier: 'Knees down.', harder: 'Lift one foot, or reach one arm forward.' }),
  E({ id: 'side-plank', name: 'Side plank', muscles: ['Core'], equipment: ['mat'], pattern: 'plank', level: 'Intermediate',
    steps: ['Lie on your side with your elbow under your shoulder.', 'Stack your feet, or stagger them for balance.', 'Lift your hips so your body is straight.', 'Hold, then swap sides.'],
    mistakes: ['Hips dropping', 'Rolling forward'], easier: 'Bottom knee down.' }),
  E({ id: 'dead-bug', name: 'Dead bug', muscles: ['Core'], equipment: ['mat'], pattern: 'deadbug', level: 'Beginner',
    steps: ['Lie on your back, arms straight up, knees bent at 90° over your hips.', 'Press your lower back gently into the floor.', 'Slowly lower one arm overhead and the opposite leg towards the floor.', 'Return and swap sides, keeping your back down.'],
    mistakes: ['Lower back arching off the floor', 'Moving too fast'] }),
  E({ id: 'jumping-jacks', name: 'Jumping jacks', aliases: ['Star jumps'], muscles: ['Whole body'], equipment: ['none'], pattern: 'jacks', level: 'Beginner',
    steps: ['Stand tall with feet together, arms by your sides.', 'Jump your feet out wide as your arms swing up overhead.', 'Jump back to the start.', 'Land softly on the balls of your feet.'],
    mistakes: ['Landing heavily on the heels', 'Half arm swings'], easier: 'Step one foot out at a time.' }),
];

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z]+/g, ' ').replace(/\b(s|es)\b/g, '').replace(/s\b/g, '').trim();
const INDEX = new Map<string, Exercise>();
for (const e of EXERCISES) for (const n of [e.name, ...(e.aliases ?? [])]) INDEX.set(norm(n), e);

/** The library entry for a name used in a plan ("Goblet squat", "Romanian deadlifts", "Seated shoulder press"...). */
export function findExercise(name: string): Exercise | undefined {
  const k = norm(name);
  if (INDEX.has(k)) return INDEX.get(k);
  // "Dumbbell bench press (heavy)", "Barbell squat" etc.: drop the kit word and try again.
  const bare = k.replace(/\b(dumbbell|db|barbell|seated|standing)\b/g, '').replace(/\s+/g, ' ').trim();
  return INDEX.get(bare) ?? EXERCISES.find((e) => norm(e.name) === bare);
}

export const MUSCLES: Muscle[] = ['Quads', 'Glutes', 'Hamstrings', 'Calves', 'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Traps', 'Core', 'Whole body'];
export const EQUIPMENT: { id: Equipment; label: string }[] = [{ id: 'none', label: 'No kit' }, { id: 'dumbbells', label: 'Dumbbells' }, { id: 'bench', label: 'Bench' }, { id: 'mat', label: 'Mat' }];

export function filterExercises(q: string, muscle: Muscle | '', equipment: Equipment | ''): Exercise[] {
  const t = q.trim().toLowerCase();
  return EXERCISES.filter((e) => (!muscle || e.muscles.includes(muscle)) && (!equipment || e.equipment.includes(equipment))
    && (!t || [e.name, ...(e.aliases ?? []), ...e.muscles].some((s) => s.toLowerCase().includes(t))));
}

export const videoSearchUrl = (e: Exercise) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`how to do ${e.name} proper form`)}`;
