import { describe, expect, it } from 'vitest';
import { afterSetLine, briefLine, cueFrom, exerciseLine, finishLine, holdCue, holdSeconds, kgWords, repCue, restCue, secsWords, setLine, targetWords, VOICE_COMMANDS, type VExercise } from '../coach/voicePt';
import { matchCommand } from '../voice/commands';

const bench: VExercise = { name: 'Bench press', sets: 3, reps: '8-10', restSec: 90, kg: 62.5, targetReps: 8, loading: '20 kg barbell + 20, 1.25 each side', cues: ['Shoulder blades back and down', 'Watch out for bouncing the bar'] };
const plank: VExercise = { name: 'Plank', sets: 3, reps: '45s', restSec: 45, kg: null, targetReps: null };

describe('voice PT script', () => {
  it('says numbers like a PT', () => {
    expect(kgWords(62.5)).toBe('62 and a half kilos');
    expect(kgWords(60)).toBe('60 kilos');
    expect(secsWords(90)).toBe('a minute and a half');
    expect(secsWords(120)).toBe('2 minutes');
    expect(secsWords(45)).toBe('45 seconds');
  });
  it('reads holds and targets', () => {
    expect(holdSeconds('45s')).toBe(45);
    expect(holdSeconds('1m')).toBe(60);
    expect(holdSeconds('8-10')).toBeNull();
    expect(targetWords(bench)).toBe('8 reps at 62 and a half kilos');
    expect(targetWords(plank)).toBe('a 45 second hold');
  });
  it('briefs, introduces and starts sets', () => {
    const b = briefLine({ first: 'Russell', planName: 'P', dayName: 'Upper A', exercises: [bench, plank], style: 'upbeat', detail: 'full' });
    expect(b).toMatch(/^Hi Russell\. .* Upper A: 2 exercises, 6 sets, about \d+ minutes\. We've got bench press and plank\.$/);
    expect(briefLine({ planName: 'P', dayName: 'D', exercises: [bench], style: 'calm', detail: 'full', ai: { intro: 'Custom intro.' } })).toBe('Custom intro.');
    const e = exerciseLine(bench, { style: 'upbeat', detail: 'full', first: true });
    expect(e).toContain('First up: Bench press. 3 sets of 8 reps at 62 and a half kilos.');
    expect(e).toContain('20 kilos barbell');
    expect(e).toContain('Shoulder blades back and down.');
    expect(exerciseLine(bench, { style: 'upbeat', detail: 'brief', first: false })).not.toContain('Shoulder');
    expect(setLine(bench, 3, { style: 'tough', detail: 'full' })).toMatch(/^Set 3 of 3\. Last set\. Leave nothing behind\. 8 reps/);
    expect(setLine(bench, 2, { style: 'calm', detail: 'full' })).toContain('Watch out for bouncing the bar.');
  });
  it('reacts to sets and calls the rest down', () => {
    expect(afterSetLine({ missed: true, nextKg: 55, restSec: 150, style: 'calm', seed: 0, lastOfExercise: false, finished: false })).toBe("That's fine, it happens. I've dropped the next set to 55 kilos. Take 2 and a half minutes to recover.");
    expect(afterSetLine({ missed: false, record: 'Heaviest yet', restSec: 90, style: 'upbeat', seed: 0, lastOfExercise: false, finished: false })).toBe('New record! Heaviest yet. Rest a minute and a half.');
    expect(afterSetLine({ missed: false, restSec: 90, style: 'upbeat', seed: 1, lastOfExercise: true, finished: true })).not.toContain('Rest');
    expect(restCue(45, 90, 'set 2', 'upbeat')).toBe('45 seconds left.');
    expect(restCue(10, 90, 'Rows', 'upbeat')).toBe('10 seconds. Get ready for Rows.');
    expect(restCue(3, 90, null, 'upbeat')).toBe('3');
    expect(restCue(30, 90, null, 'upbeat')).toBeNull();
  });
  it('counts holds and reps', () => {
    expect(holdCue(45, 45)).toBe('Hold. Go.');
    expect(holdCue(10, 45)).toBe('10 seconds left.');
    expect(holdCue(0, 45)).toBe('And rest. Well held.');
    expect(repCue(8, 8, 'upbeat')).toBe('8. And done.');
    expect(repCue(7, 8, 'upbeat')).toBe('7. One more, push!');
    expect(repCue(4, 8, 'calm')).toBe('4. Halfway.');
    expect(repCue(2, 8, 'calm')).toBe('2');
  });
  it('wraps up', () => {
    expect(finishLine({ sets: 16, missed: 1, volumeKg: 4200, records: 2, minutes: 48, style: 'upbeat' })).toMatch(/^That's the session done\. 16 sets in 48 minutes, 4,200 kilos lifted\. And 2 new records\. One missed set/);
  });
  it('makes short cues from the library', () => {
    expect(cueFrom(['Stand tall with feet hip-width apart.', 'A very long step that goes on and on and on and on and on and on and on and on and on and on and on.'], ['Knees caving inwards'])).toEqual(['Stand tall with feet hip-width apart', 'Watch out for knees caving inwards']);
  });
  it('understands spoken commands', () => {
    expect(matchCommand("I'm done", VOICE_COMMANDS)).toBe('done');
    expect(matchCommand("couldn't do it", VOICE_COMMANDS)).toBe('missed');
    expect(matchCommand("what's next", VOICE_COMMANDS)).toBe('next');
    expect(matchCommand('say that again', VOICE_COMMANDS)).toBe('repeat');
    expect(matchCommand('skip rest', VOICE_COMMANDS)).toBe('skip');
  });
});
