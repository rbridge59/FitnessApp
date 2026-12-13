# Personal trainer (#/trainer)

A camera coach: body tracking (MediaPipe Pose Landmarker, lite model, runs entirely in the browser; video is never uploaded), rep counting, form cues, a British voice coach and guided workouts.

## Setup
- Any webcam. Put it 2–3 m away so your whole body is in view. Chrome on the PC or Mac.
- Side-on exercises (push-ups, plank, bench press, rows, Romanian deadlifts) need you side-on to the camera; the setup line before each set says how to stand.

## Exercises
Bodyweight: squats, push-ups, lunges, jumping jacks, plank (timed hold).
Dumbbells and bench: goblet squats, dumbbell bench press, rows, Romanian deadlifts, shoulder press, bicep curls, lateral raises, Bulgarian split squats.

## Weights
Each dumbbell exercise remembers its weight (per dumbbell). At the end of a workout the app suggests the next weight: all reps with good form → +2 kg; well short or poor form → −2 kg. Change it any time with the stepper.

## How counting works
`src/trainer/pose.ts`: each exercise tracks one value (a joint angle, or hip drop for squats so they work facing the camera). A rep is going below `down` then back above `up`. Form score = share of frames without a form cue, minus a penalty for shallow reps. Half reps are not counted and the coach says so.

Sessions save to Health → Indoor workouts (reps, form, kg lifted) when the app key is set.
