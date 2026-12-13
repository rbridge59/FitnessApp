# Darts scoring

Three USB cameras around the board, looking across its face (like Autodarts-style rigs), plugged into the PC that runs Chrome.

1. **Cameras tab**: Find cameras, pick one per slot. On each preview click the line where darts enter the board, and tick "Darts point up" if the darts stick up from that line in the picture. The red mark shows where the app thinks a dart tip is.
2. **Calibrate tab**: with an empty board, push a dart into each highlighted target (11 in all), step away, then pull it out. The app solves where each camera is and reports how many calibration darts it would have scored correctly.
3. **Play tab**: 501/301 (double out), 501 straight out, Cricket, Around the clock. Darts are scored when things stop moving; pulling the darts out ends the turn. Tap the board to add a dart, Undo to remove a wrong one. Optional voice caller.

How it works: each camera only needs the horizontal pixel where the dart meets the board. A calibrated camera turns that pixel into a line across the board; the lines from 2 or 3 cameras cross at the dart (src/darts/camModel.ts). Detection compares each frame with the board before the dart (src/darts/detect.ts, engine.ts).
